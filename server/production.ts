import patientSetupHandler from "./routes/auth/patient-setup";
import express from "express";
import path from "node:path";
import { callVercelApiHandler } from "./devAdapter";
import { sendDuePracticeReminders } from "./web-push-service";
import { REMINDER_INTERVAL_MS } from "./reminder-timing";
import clinicianPatientsHandler from "./routes/clinician/patients";
import patientExportHandler from "./routes/clinician/patient-export";
import clinicianTreatmentPlanHandler from "./routes/clinician/treatment-plan";
import sessionHandler from "./routes/auth/session";
import signInHandler from "./routes/auth/sign-in";
import signOutHandler from "./routes/auth/sign-out";
import signUpHandler from "./routes/auth/sign-up";
import passwordResetHandler from "./routes/auth/password-reset";
import meHandler from "../api/me";
import performedRepsHandler from "../api/performed-reps";
import prescribedExercisesHandler from "../api/prescribed-exercises";
import todayRepsHandler from "../api/today-reps";
import exerciseStatisticsHandler from "../api/exercise-statistics";
import appUsageHandler from "../api/app-usage";
import sessionTimesHandler from "../api/session-times";
import pushSubscriptionsHandler from "./routes/push/subscriptions";
import pushTestHandler from "./routes/push/test";
import pushRemindersHandler from "../api/cron/push-reminders";
import chatConversationsHandler from "./routes/chat/conversations";
import chatMessagesHandler from "./routes/chat/messages";
const app = express();
const apiRoutes = {
  "/clinician/patients": clinicianPatientsHandler,
  "/clinician/patient-export": patientExportHandler,
  "/clinician/treatment-plan": clinicianTreatmentPlanHandler,
  "/auth/session": sessionHandler,
  "/auth/sign-in": signInHandler,
  "/auth/sign-out": signOutHandler,
  "/auth/sign-up": signUpHandler,
  "/auth/password-reset": passwordResetHandler,
  "/auth/patient-setup": patientSetupHandler,
  "/me": meHandler,
  "/performed-reps": performedRepsHandler,
  "/prescribed-exercises": prescribedExercisesHandler,
  "/today-reps": todayRepsHandler,
  "/exercise-statistics": exerciseStatisticsHandler,
  "/app-usage": appUsageHandler,
  "/session-times": sessionTimesHandler,
  "/push-subscriptions": pushSubscriptionsHandler,
  "/push-test": pushTestHandler,
  "/cron/push-reminders": pushRemindersHandler,
  "/chat/conversations": chatConversationsHandler,
  "/chat/messages": chatMessagesHandler,
};
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});
app.use("/api", (req, res) => {
  const handler = apiRoutes[req.path as keyof typeof apiRoutes];
  if (!handler) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  void callVercelApiHandler(req, res, handler).catch((error) => {
    console.error("API request failed", error);
    if (!res.headersSent)
      res.status(500).json({ error: "Internal server error" });
  });
});
app.use(express.static(path.resolve("dist")));
app.use((req, res) => {
  if (req.method !== "GET") {
    res.sendStatus(404);
    return;
  }
  res.sendFile(path.resolve("dist/index.html"));
});
const server = app.listen(Number(process.env.PORT ?? 3000), "0.0.0.0", () =>
  console.log("Server listening"),
);
let running = false;
async function tick() {
  if (running || process.env.ENABLE_PUSH_SCHEDULER !== "true") return;
  running = true;
  try {
    await sendDuePracticeReminders();
  } catch (error) {
    console.error("Reminder check failed", error);
  } finally {
    running = false;
  }
}
let timer: ReturnType<typeof setTimeout> | undefined;
function scheduleNextReminderCheck() {
  const untilNextQuarter =
    REMINDER_INTERVAL_MS - (Date.now() % REMINDER_INTERVAL_MS);
  timer = setTimeout(() => {
    scheduleNextReminderCheck();
    void tick();
  }, untilNextQuarter);
}
if (process.env.ENABLE_PUSH_SCHEDULER === "true") scheduleNextReminderCheck();
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.on(signal, () => {
    clearTimeout(timer);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10000).unref();
  });
