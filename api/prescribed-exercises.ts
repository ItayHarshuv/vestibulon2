import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import {
  getAccessibleUserProfile,
  getAuthenticatedUser,
  handleOptions,
  setApiHeaders,
} from "../server/auth.js";
import { db } from "../server/db/index.js";
import {
  performedReps,
  treatmentPlanExercises,
  users,
} from "../server/db/schema.js";
import {
  getDailyScheduleForUser,
  selectCurrentSessionIndex,
} from "../server/daily-schedule-service.js";
import { getDateKeyInTimeZone } from "../server/timezone-utils.js";
import {
  exceedsRecommendedSymptoms,
  normalizeWorkoutTempo,
  reduceWorkoutTempo,
} from "../src/lib/workout-tempo.js";
import {
  getZodErrorMessage,
  prescribedExercisesQuerySchema,
} from "../src/lib/validation.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (handleOptions(req, res, "GET,OPTIONS")) {
    return;
  }

  setApiHeaders(req, res, "GET,OPTIONS");

  try {
    const authenticatedUser = await getAuthenticatedUser(req, res);
    if (!authenticatedUser) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    if (req.method !== "GET") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    const queryResult = prescribedExercisesQuerySchema.safeParse(req.query);
    if (!queryResult.success) {
      res.status(400).json({ error: getZodErrorMessage(queryResult.error) });
      return;
    }

    const targetUserId = queryResult.data.userId ?? authenticatedUser.id;
    const accessibleProfile = await getAccessibleUserProfile(
      authenticatedUser,
      targetUserId,
    );
    if (!accessibleProfile) {
      res.status(targetUserId === authenticatedUser.id ? 404 : 403).json({
        error:
          targetUserId === authenticatedUser.id
            ? "User profile not found"
            : "Forbidden",
      });
      return;
    }

    const profileRows = await db
      .select({ timeZone: users.timeZone })
      .from(users)
      .where(eq(users.workosUserId, targetUserId))
      .limit(1);
    const requestedTimeZone =
      typeof req.query.timeZone === "string"
        ? req.query.timeZone
        : (profileRows[0]?.timeZone ?? "UTC");
    const practiceTimeKey =
      typeof req.query.practiceTimeKey === "string"
        ? req.query.practiceTimeKey
        : undefined;
    const schedule = await getDailyScheduleForUser(
      targetUserId,
      requestedTimeZone,
    );
    const sessionIndex = selectCurrentSessionIndex(
      schedule,
      requestedTimeZone,
      practiceTimeKey,
    );
    const exerciseIds = [
      ...new Set(
        schedule
          .filter((row) => row.sessionIndex === sessionIndex)
          .map((row) => row.treatmentPlanExerciseId),
      ),
    ];
    if (exerciseIds.length === 0) {
      res.status(200).json([]);
      return;
    }

    const [exerciseRows, bpmRows] = await Promise.all([
      db
        .select()
        .from(treatmentPlanExercises)
        .where(inArray(treatmentPlanExercises.id, exerciseIds))
        .orderBy(asc(treatmentPlanExercises.id)),
      db
        .select({
          exerciseId: performedReps.treatmentPlanExerciseId,
          bpm: performedReps.bpmEndOfRep,
          localDate: performedReps.scheduledDate,
          endTime: performedReps.endTime,
          dizziness: performedReps.dizziness,
          nausea: performedReps.nausea,
          generalDifficulty: performedReps.generalDifficulty,
        })
        .from(performedReps)
        .where(
          and(
            eq(performedReps.patientUserId, targetUserId),
            inArray(performedReps.treatmentPlanExerciseId, exerciseIds),
            isNotNull(performedReps.endTime),
            isNotNull(performedReps.bpmEndOfRep),
          ),
        )
        .orderBy(asc(performedReps.endTime), asc(performedReps.id)),
    ]);
    const today = getDateKeyInTimeZone(new Date(), requestedTimeZone);
    res.status(200).json(
      exerciseRows.map((exercise) => {
        const name = exercise.exerciseCode;
        const prescribedBpm = normalizeWorkoutTempo(name, exercise.targetBpm);
        let bpm = prescribedBpm;
        let bpmToRestore = prescribedBpm;
        let practiceDate = "";

        for (const rep of bpmRows) {
          if (
            rep.exerciseId !== exercise.id ||
            rep.bpm === null ||
            !rep.endTime
          )
            continue;
          const date =
            rep.localDate ??
            getDateKeyInTimeZone(rep.endTime, requestedTimeZone);
          if (date !== practiceDate) {
            bpm = bpmToRestore;
            practiceDate = date;
          }

          // A tempo that differs from the expected one was selected by the patient.
          const performedBpm = normalizeWorkoutTempo(name, rep.bpm);
          if (performedBpm !== bpm) bpmToRestore = performedBpm;
          bpm = performedBpm;

          if (
            exceedsRecommendedSymptoms(
              exercise.recommendedVAS,
              rep.dizziness,
              rep.nausea,
              rep.generalDifficulty,
            )
          ) {
            bpmToRestore = bpm;
            bpm = reduceWorkoutTempo(name, bpm);
          }
        }

        return {
          id: exercise.id,
          treatmentPlanExerciseId: exercise.id,
          exerciseName: name,
          numberOfSeconds: exercise.secondsPerRep,
          numberOfRepetions: exercise.repsPerSession,
          metronomeBpm: prescribedBpm,
          metronomeBpmTemp:
            practiceDate === today ? bpm : practiceDate ? bpmToRestore : null,
          position: exercise.position,
          background: exercise.background,
          recomendedVAS: exercise.recommendedVAS,
        };
      }),
    );
  } catch (error) {
    console.error("Error fetching prescribed exercises:", error);
    res.status(500).json({ error: "Failed to fetch prescribed exercises" });
  }
}
