import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import webPush from "web-push";
import { db } from "./db/index.js";
import { getReminderWindow } from "./reminder-timing.js";
import {
  pushSubscriptions,
  sessionTimes,
  treatmentPlans,
  users,
} from "./db/schema.js";

type StoredSubscription = {
  id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
};

type ReminderPlan = {
  id: number;
  userId: string;
  sessionsPerDay: number;
  effectiveDate: string;
  effectiveSessionIndex: number;
  createdAt: Date;
};

function getRequiredEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing ${name}`);
  }
  return value;
}

function configureWebPush() {
  webPush.setVapidDetails(
    process.env.VAPID_SUBJECT?.trim() ?? "mailto:admin@vestibulon.app",
    getRequiredEnv("VAPID_PUBLIC_KEY"),
    getRequiredEnv("VAPID_PRIVATE_KEY"),
  );
}

function toWebPushSubscription(subscription: StoredSubscription) {
  return {
    endpoint: subscription.endpoint,
    keys: {
      p256dh: subscription.p256dh,
      auth: subscription.auth,
    },
  };
}

function isExpiredSubscriptionError(error: unknown) {
  if (!error || typeof error !== "object" || !("statusCode" in error)) {
    return false;
  }
  return error.statusCode === 404 || error.statusCode === 410;
}

async function sendNotification(
  subscription: StoredSubscription,
  payload: object,
) {
  configureWebPush();
  try {
    await webPush.sendNotification(
      toWebPushSubscription(subscription),
      JSON.stringify(payload),
    );
    return true;
  } catch (error) {
    if (isExpiredSubscriptionError(error)) {
      await db
        .delete(pushSubscriptions)
        .where(eq(pushSubscriptions.id, subscription.id));
      return false;
    }
    throw error;
  }
}

export function getVapidPublicKey() {
  return getRequiredEnv("VAPID_PUBLIC_KEY");
}

export async function savePushSubscription(
  userId: string,
  subscription: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  },
) {
  await db
    .insert(pushSubscriptions)
    .values({
      userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: {
        userId,
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
        updatedAt: new Date(),
      },
    });
}

export async function sendTestPushNotifications(userId: string) {
  const subscriptions = await db
    .select({
      id: pushSubscriptions.id,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
    })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));

  await Promise.all(
    subscriptions.map((subscription) =>
      sendNotification(subscription, {
        title: "בדיקת התראה",
        body: "ההתראות של Vestibulon פועלות בהצלחה",
        tag: "notification-test",
        url: "/schedule",
      }),
    ),
  );

  return subscriptions.length;
}

async function sendUserPushNotifications(
  userId: string,
  payload: object,
  recordAcceptance?: (sentAt: Date) => Promise<void>,
) {
  const subscriptions = await db
    .select({
      id: pushSubscriptions.id,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
    })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));

  let acceptance: Promise<void> | undefined;
  const results = await Promise.allSettled(
    subscriptions.map(async (subscription) => {
      const sent = await sendNotification(subscription, payload);
      if (sent && recordAcceptance) {
        acceptance ??= recordAcceptance(new Date());
        await acceptance;
      }
      return sent;
    }),
  );
  const sent = results.filter(
    (result) => result.status === "fulfilled" && result.value,
  ).length;
  if (sent === 0) {
    const failure = results.find((result) => result.status === "rejected");
    if (failure?.status === "rejected") throw failure.reason;
  }
  return sent;
}

export function sendChatPushNotifications(
  userId: string,
  recordAcceptance?: (sentAt: Date) => Promise<void>,
) {
  return sendUserPushNotifications(
    userId,
    {
      title: "הודעה חדשה",
      body: "מחכה לך הודעה חדשה ב-Vestibulon",
      tag: "chat-message",
      url: "/messages",
    },
    recordAcceptance,
  );
}

export function sendPracticeReviewPushNotification(
  patientUserId: string,
  recordAcceptance: (sentAt: Date) => Promise<void>,
) {
  return sendUserPushNotifications(
    patientUserId,
    {
      title: "נתוני התרגול שלך נבדקו",
      body: "הקלינאי/ת שלך צפה/תה בנתוני התרגול שלך. אפשר לצפות בנתונים באפליקציה.",
      tag: "practice-review",
      url: "/exercise-statistics",
    },
    recordAcceptance,
  );
}

function readReminderClaims(key: string | null) {
  const claims = new Map<string, number>();
  if (!key) return claims;

  // Before quarter-hour checks, the key stored one date and session index.
  if (!key.startsWith("v2:")) {
    const [date, sessionIndex] = key.split(":");
    if (date && sessionIndex) claims.set(date, 1 << (Number(sessionIndex) - 1));
    return claims;
  }

  for (const entry of key.slice(3).split(",")) {
    const [date, mask] = entry.split(":");
    if (date && mask) claims.set(date, Number(mask));
  }
  return claims;
}

function isSessionActiveForDate(
  plans: ReminderPlan[],
  localDate: string,
  sessionIndex: number,
) {
  const plan =
    plans
      .filter(
        (candidate) =>
          candidate.effectiveDate < localDate ||
          (candidate.effectiveDate === localDate &&
            candidate.effectiveSessionIndex <= sessionIndex),
      )
      .at(-1) ?? null;
  return plan !== null && sessionIndex <= plan.sessionsPerDay;
}

export async function sendDuePracticeReminders(now = new Date()) {
  const rows = await db
    .select({
      id: pushSubscriptions.id,
      userId: pushSubscriptions.userId,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
      lastNotificationKey: pushSubscriptions.lastNotificationKey,
      timeZone: users.timeZone,
      sessionIndex: sessionTimes.sessionIndex,
      localTime: sessionTimes.localTime,
    })
    .from(pushSubscriptions)
    .innerJoin(users, eq(users.workosUserId, pushSubscriptions.userId))
    .innerJoin(sessionTimes, eq(sessionTimes.userId, pushSubscriptions.userId));

  if (rows.length === 0) {
    return 0;
  }

  const windows = new Map<string, ReturnType<typeof getReminderWindow>>();
  const dueBySubscription = new Map<
    number,
    Array<{
      row: (typeof rows)[number];
      localDate: string;
    }>
  >();
  const userIds = new Set<string>();
  for (const row of rows) {
    let window = windows.get(row.timeZone);
    if (!window) {
      window = getReminderWindow(now, row.timeZone);
      windows.set(row.timeZone, window);
    }
    const localDate = window.get(row.localTime.slice(0, 5));
    if (!localDate) continue;

    const due = dueBySubscription.get(row.id) ?? [];
    due.push({ row, localDate });
    dueBySubscription.set(row.id, due);
    userIds.add(row.userId);
  }
  if (userIds.size === 0) return 0;
  const planRows = await db
    .select({
      id: treatmentPlans.id,
      userId: treatmentPlans.patientUserId,
      sessionsPerDay: treatmentPlans.sessionsPerDay,
      effectiveDate: treatmentPlans.effectiveDate,
      effectiveSessionIndex: treatmentPlans.effectiveSessionIndex,
      createdAt: treatmentPlans.createdAt,
    })
    .from(treatmentPlans)
    .where(inArray(treatmentPlans.patientUserId, [...userIds]))
    .orderBy(
      asc(treatmentPlans.patientUserId),
      asc(treatmentPlans.effectiveDate),
      asc(treatmentPlans.effectiveSessionIndex),
      asc(treatmentPlans.createdAt),
      asc(treatmentPlans.id),
    );
  const plansByUser = new Map<string, ReminderPlan[]>();
  for (const plan of planRows) {
    const userPlans = plansByUser.get(plan.userId) ?? [];
    userPlans.push(plan);
    plansByUser.set(plan.userId, userPlans);
  }

  let sent = 0;
  const deliveryErrors: unknown[] = [];
  for (const due of dueBySubscription.values()) {
    const subscription = due[0]?.row;
    if (!subscription) continue;

    const previousKey = subscription.lastNotificationKey;
    const claims = readReminderClaims(previousKey);
    const unclaimed = due.filter(({ row, localDate }) => {
      const sessionBit = 1 << (row.sessionIndex - 1);
      const mask = claims.get(localDate) ?? 0;
      return (
        !(mask & sessionBit) &&
        isSessionActiveForDate(
          plansByUser.get(row.userId) ?? [],
          localDate,
          row.sessionIndex,
        )
      );
    });
    if (unclaimed.length === 0) continue;

    for (const { row, localDate } of unclaimed) {
      const sessionBit = 1 << (row.sessionIndex - 1);
      claims.set(localDate, (claims.get(localDate) ?? 0) | sessionBit);
    }
    // A midnight window can contain reminders from both local dates.
    const recentClaims = [...claims]
      .sort(([left], [right]) => left.localeCompare(right))
      .slice(-2);
    const notificationKey =
      "v2:" + recentClaims.map(([date, mask]) => date + ":" + mask).join(",");
    const claimed = await db
      .update(pushSubscriptions)
      .set({ lastNotificationKey: notificationKey, updatedAt: new Date() })
      .where(
        and(
          eq(pushSubscriptions.id, subscription.id),
          previousKey === null
            ? isNull(pushSubscriptions.lastNotificationKey)
            : eq(pushSubscriptions.lastNotificationKey, previousKey),
        ),
      )
      .returning();
    if (claimed.length === 0) continue;

    for (const { row, localDate } of unclaimed) {
      try {
        const didSend = await sendNotification(row, {
          title: "הגיע הזמן לתרגל!",
          body: `יש להשלים את התרגול של השעה ${row.localTime.slice(0, 5)}`,
          tag: `${localDate}:${row.sessionIndex}`,
          url: "/select-exercise",
        });
        if (didSend) sent += 1;
      } catch (error) {
        deliveryErrors.push(error);
      }
    }
  }

  if (deliveryErrors.length > 0) {
    throw new AggregateError(deliveryErrors, "Practice reminder delivery failed");
  }
  return sent;
}
