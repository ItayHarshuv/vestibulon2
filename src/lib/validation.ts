import { z } from "zod";
import {
  allBackgrounds,
  allExPositions,
  exerciseTemplateNames,
  walkingPosition,
} from "../data/content.js";
import { walkingDirectionExercise, walkingTempoLevels } from "./workout-tempo.js";

function coerceObject(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }

  return input;
}

function requiredTrimmedString(message: string) {
  return z
    .string({
      required_error: message,
      invalid_type_error: message,
    })
    .trim()
    .min(1, message);
}

function integerField(message: string) {
  return z
    .number({
      required_error: message,
      invalid_type_error: message,
    })
    .int(message);
}

function integerScoreField(fieldName: string) {
  const message = `${fieldName} must be an integer between 0 and 10`;
  return integerField(message).min(0, message).max(10, message);
}

function integerRouteParam(message: string) {
  return z
    .string({
      required_error: message,
      invalid_type_error: message,
    })
    .regex(/^-?\d+$/, message)
    .transform((value) => Number(value));
}

function optionalUserIdField(message: string) {
  return z.preprocess(
    (value) => (Array.isArray(value) ? value[0] : value),
    z
      .string({
        invalid_type_error: message,
      })
      .trim()
      .min(1, message)
      .optional(),
  );
}

export function getZodErrorMessage(
  error: z.ZodError,
  fallback = "Invalid request",
) {
  return error.issues[0]?.message ?? fallback;
}

export const genderSchema = z.enum(["male", "female"]);
export const userRoleSchema = z.enum(["clinician", "patient"]);

export const signInFormSchema = z.object({
  username: requiredTrimmedString("יש להזין שם משתמש"),
  password: requiredTrimmedString("יש להזין סיסמה"),
});

export const signUpFormSchema = z.object({
  username: requiredTrimmedString("יש להזין שם משתמש"),
  email: z
    .string({
      required_error: "יש להזין כתובת אימייל",
      invalid_type_error: "יש להזין כתובת אימייל",
    })
    .trim()
    .email("יש להזין כתובת אימייל תקינה")
    .transform((value) => value.toLowerCase()),
  password: requiredTrimmedString("יש להזין סיסמה"),
});

export const clinicManagedPatientSchema = signUpFormSchema.pick({ username: true }).extend({
  clinicManaged: z.literal(true),
});

export const patientSetupSchema = signInFormSchema.extend({
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{24}$/),
});

export const authUserSchema = z.object({
  id: requiredTrimmedString("Missing id"),
  username: requiredTrimmedString("Missing username"),
  email: z.string().email("Missing email"),
  role: userRoleSchema,
  clinicianUserId: z.string().min(1, "Missing clinicianUserId").nullable(),
  gender: genderSchema.nullable(),
  points: z.number().int().nonnegative(),
});

export const authSessionResponseSchema = z.object({
  user: authUserSchema.nullable(),
});

export const clinicianPatientSchema = z.object({
  clinicManaged: z.boolean().optional(),
  id: requiredTrimmedString("Missing id"),
  username: requiredTrimmedString("Missing username"),
  email: z.string().email("Missing email"),
});

export const clinicianPatientsResponseSchema = z.object({
  patients: z.array(clinicianPatientSchema),
  clinicManagedAvailable: z.boolean().optional(),
});

export const chatContactSchema = z.object({
  userId: requiredTrimmedString("Missing userId"),
  username: requiredTrimmedString("Missing username"),
  conversationId: z.number().int().positive().nullable(),
});

export const chatContactsResponseSchema = z.object({
  contacts: z.array(chatContactSchema),
});

export const chatMessagesQuerySchema = z.preprocess(
  coerceObject,
  z.object({
    userId: z.preprocess(
      (value) => (Array.isArray(value) ? value[0] : value),
      requiredTrimmedString("userId is required"),
    ),
    before: z.preprocess(
      (value) => {
        const rawValue: unknown = Array.isArray(value)
          ? (value as unknown[])[0]
          : value;
        return rawValue === undefined ? undefined : Number(rawValue);
      },
      z.number().int().positive().optional(),
    ),
  }),
);

export const sendChatMessageBodySchema = z.preprocess(
  coerceObject,
  z.object({
    userId: requiredTrimmedString("userId is required"),
    body: requiredTrimmedString("יש להזין הודעה").max(
      4000,
      "ההודעה ארוכה מדי",
    ),
    clientMessageId: z.string().uuid("clientMessageId must be a UUID"),
  }),
);

export const markChatReadBodySchema = z.preprocess(
  coerceObject,
  z.object({
    userId: requiredTrimmedString("userId is required"),
  }),
);

export const chatMessageSchema = z.object({
  id: z.number().int().positive(),
  conversationId: z.number().int().positive(),
  senderUserId: requiredTrimmedString("Missing senderUserId"),
  body: z.string(),
  createdAt: z.string(),
});

export const chatMessagesResponseSchema = z.object({
  conversationId: z.number().int().positive().nullable(),
  messages: z.array(chatMessageSchema),
  hasMore: z.boolean(),
});

export const signInRequestSchema = signInFormSchema;
export const signUpRequestSchema = signUpFormSchema;

export const passwordResetRequestSchema = z.preprocess(
  coerceObject,
  z.object({
    identifier: requiredTrimmedString("יש להזין שם משתמש או אימייל"),
  })
);

export const updateProfileSchema = z.preprocess(
  coerceObject,
  z.object({
    userId: optionalUserIdField("userId must be a string"),
    gender: genderSchema.optional(),
  }).superRefine((value, context) => {
      if (value.gender === undefined) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "At least one updatable field is required",
        });
      }
    }),
);

export const prescribedExerciseRouteParamsSchema = z.object({
  prescribedExerciseId: integerRouteParam("prescribedExerciseId must be an integer"),
});

export const workoutFinishRouteParamsSchema = z.object({
  prescribedExerciseId: integerRouteParam("prescribedExerciseId must be an integer"),
  performedRepId: integerRouteParam("performedRepId must be an integer"),
});

export const workoutLocationStateSchema = z.object({
  workoutEndTimestampMs: z.number().finite().optional(),
  workoutStartTimestampMs: z.number().finite().optional(),
});

export const profileQuerySchema = z.preprocess(
  coerceObject,
  z.object({
    userId: optionalUserIdField("userId must be a string"),
  }),
);

export const prescribedExercisesQuerySchema = z.preprocess(
  coerceObject,
  z.object({
    userId: optionalUserIdField("userId must be a string"),
  }),
);

export const todayRepsQuerySchema = z.preprocess(
  coerceObject,
  z.object({
    timeZone: z.preprocess(
      (value) => (Array.isArray(value) ? value[0] : value),
      requiredTrimmedString("timeZone is required"),
    ),
  }),
);

export const exerciseStatisticsQuerySchema = z.preprocess(
  coerceObject,
  z.object({
    timeZone: z.preprocess(
      (value) => (Array.isArray(value) ? value[0] : value),
      requiredTrimmedString("timeZone is required"),
    ),
    userId: optionalUserIdField("userId must be a string"),
  }),
);

export const exerciseStatisticsDaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  plannedReps: z.number().int().nonnegative(),
  completedReps: z.number().int().nonnegative(),
  completionPercentage: z.number().int().min(0).max(100),
});

export const exerciseStatisticsSeriesSchema = z.object({
  exerciseName: z.string(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  days: z.array(exerciseStatisticsDaySchema),
});

export const exerciseStatisticsResponseSchema = z.object({
  exercises: z.array(exerciseStatisticsSeriesSchema),
});

export const updatePrescribedExerciseBodySchema = z.preprocess(
  coerceObject,
  z.object({
    prescribedExerciseId: integerField("prescribedExerciseId must be an integer"),
    metronomeBpmTemp: integerField("metronomeBpmTemp must be an integer"),
  }),
);

export const apiPrescribedExerciseSchema = z.object({
  id: z.number().int(),
  treatmentPlanExerciseId: z.number().int(),
  exerciseName: z.string(),
  numberOfSeconds: z.number().int(),
  numberOfRepetions: z.number().int(),
  metronomeBpm: z.number().int(),
  metronomeBpmTemp: z.number().int().nullable(),
  position: z.string(),
  background: z.string(),
  recomendedVAS: z.number().int(),
});

export const prescribedExercisesResponseSchema = z.array(apiPrescribedExerciseSchema);

export const treatmentPlanQuerySchema = z.preprocess(
  coerceObject,
  z.object({
    userId: z.preprocess(
      (value) => (Array.isArray(value) ? value[0] : value),
      requiredTrimmedString("userId is required"),
    ),
  }),
);

export const treatmentPlanExerciseInputSchema = z.object({
  exerciseName: z.enum(exerciseTemplateNames, {
    errorMap: () => ({ message: "exerciseName must be a valid exercise" }),
  }),
  numberOfSeconds: integerField("numberOfSeconds must be an integer")
    .min(1, "numberOfSeconds must be at least 1")
    .max(600, "numberOfSeconds must be at most 600"),
  numberOfRepetions: integerField("numberOfRepetions must be an integer")
    .min(1, "numberOfRepetions must be at least 1")
    .max(50, "numberOfRepetions must be at most 50"),
  metronomeBpm: integerField("metronomeBpm must be an integer")
    .min(30, "metronomeBpm must be at least 30")
    .max(240, "metronomeBpm must be at most 240"),
  position: z.enum(allExPositions, {
    errorMap: () => ({ message: "position must be a valid position" }),
  }),
  background: z.enum(allBackgrounds, {
    errorMap: () => ({ message: "background must be a valid background" }),
  }),
  recomendedVAS: integerField("recomendedVAS must be an integer")
    .min(0, "recomendedVAS must be between 0 and 10")
    .max(10, "recomendedVAS must be between 0 and 10"),
});

export const saveTreatmentPlanBodySchema = z.preprocess(
  coerceObject,
  z.object({
    userId: requiredTrimmedString("userId is required"),
    timeZone: requiredTrimmedString("timeZone is required"),
    numberOfSessions: integerField("numberOfSessions must be an integer")
      .min(1, "numberOfSessions must be at least 1")
      .max(10, "numberOfSessions must be at most 10"),
    exercises: z
      .array(treatmentPlanExerciseInputSchema, {
        required_error: "exercises is required",
        invalid_type_error: "exercises must be an array",
      })
      .min(1, "At least one exercise is required")
      .superRefine((exercises, context) => {
        exercises.forEach(({ exerciseName, metronomeBpm, position }, index) => {
          if (exerciseName !== walkingDirectionExercise) return;

          if (!walkingTempoLevels.some((level) => level === metronomeBpm)) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              path: [index, "metronomeBpm"],
              message: "Walking direction changes require 55, 70, or 90 BPM",
            });
          }
          if (position !== walkingPosition) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              path: [index, "position"],
              message: "Walking direction changes require the walking position",
            });
          }
        });
        const names = exercises.map((exercise) => exercise.exerciseName);
        if (new Set(names).size !== names.length) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            message: "exercises must not contain duplicates",
          });
        }
      }),
  }),
);

export const treatmentPlanExerciseSchema = treatmentPlanExerciseInputSchema.extend({
  id: z.number().int().optional(),
  prescribedExerciseId: z.number().int().optional(),
});

export const treatmentPlanResponseSchema = z.object({
  plan: z
    .object({
      id: z.number().int(),
      numberOfSessions: z.number().int(),
      effectiveFrom: z.string(),
      createdAt: z.string(),
    })
    .nullable(),
  numberOfSessions: z.number().int(),
  exercises: z.array(treatmentPlanExerciseSchema),
});

export const saveTreatmentPlanResponseSchema = z.object({
  planId: z.number().int(),
  numberOfSessions: z.number().int(),
  exercises: z.array(apiPrescribedExerciseSchema),
});

const practiceTimeKeySchema = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}$/,
    "practiceTimeKey must match YYYY-MM-DD-HH-mm",
  );

export const createPerformedRepBodySchema = z.preprocess(
  coerceObject,
  z
    .object({
      treatmentPlanExerciseId: integerField(
        "treatmentPlanExerciseId is required",
      ).optional(),
      prescribedExerciseId: integerField(
        "prescribedExerciseId must be an integer",
      ).optional(),
      clientRequestId: z.string().uuid().optional(),
      timeZone: requiredTrimmedString("timeZone is required"),
      practiceTimeKey: practiceTimeKeySchema.optional(),
    })
    .superRefine((value, context) => {
      if (
        value.treatmentPlanExerciseId === undefined &&
        value.prescribedExerciseId === undefined
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "treatmentPlanExerciseId is required",
        });
      }
    })
    .transform(({ prescribedExerciseId, treatmentPlanExerciseId, ...value }) => ({
      ...value,
      treatmentPlanExerciseId:
        treatmentPlanExerciseId ?? prescribedExerciseId!,
    })),
);

export const getPerformedRepsQuerySchema = z.preprocess(
  coerceObject,
  z.object({
    userId: optionalUserIdField("userId must be a string"),
    ids: z.preprocess(
      (value) => {
        const rawValue =
          typeof value === "string"
            ? value
            : Array.isArray(value) && typeof value[0] === "string"
              ? value[0]
              : null;

        if (rawValue === null) {
          return [];
        }

        return rawValue
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => Number(part));
      },
      z.array(integerField("performed rep id must be an integer")).min(1, "ids is required"),
    ),
  }),
);

export const syncTodayRepsBodySchema = z.preprocess(
  coerceObject,
  z.object({
    timeZone: requiredTrimmedString("timeZone is required"),
  }),
);

const sessionTimeSchema = z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, {
  message: "sessionTimes must contain valid HH:MM values",
});

export const quarterHourTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):(00|15|30|45)$/, {
    message: "Session times must be on the hour or at :15, :30, or :45",
  });

export const updateTodayRepsScheduleBodySchema = z.preprocess(
  coerceObject,
  z.object({
    timeZone: requiredTrimmedString("timeZone is required"),
    sessionTimes: z
      .array(quarterHourTimeSchema, {
        required_error: "sessionTimes is required",
        invalid_type_error: "sessionTimes must be an array",
      })
      .min(1, "sessionTimes must include at least one value")
      .superRefine((sessionTimes, context) => {
        if (new Set(sessionTimes).size !== sessionTimes.length) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            message: "sessionTimes must contain unique values",
          });
        }
      }),
  }),
);

export const sessionTimesQuerySchema = todayRepsQuerySchema;
export const updateSessionTimesBodySchema = updateTodayRepsScheduleBodySchema;
export const sessionTimeRowSchema = z.object({
  sessionIndex: z.number().int().min(1).max(10),
  localTime: sessionTimeSchema,
});
export const sessionTimesResponseSchema = z.array(sessionTimeRowSchema);

export const pushSubscriptionBodySchema = z.preprocess(
  coerceObject,
  z.object({
    subscription: z.object({
      endpoint: z.string().url("subscription endpoint must be a valid URL"),
      keys: z.object({
        p256dh: requiredTrimmedString("subscription p256dh key is required"),
        auth: requiredTrimmedString("subscription auth key is required"),
      }),
    }),
  }),
);

const updatePerformedRepBodyBaseSchema = z
  .object({
    performedRepId: integerField("performedRepId is required"),
    numberOfSeconds: integerField(
      "numberOfSeconds must be a non-negative integer",
    )
      .min(0, "numberOfSeconds must be a non-negative integer")
      .optional(),
    countdownEndedAt: z.string().datetime().optional(),
    bpmEndOfRep: integerField("bpmEndOfRep must be an integer").optional(),
    flagPaused: z
      .boolean({
        invalid_type_error: "flagPaused must be a boolean",
      })
      .optional(),
    finalizeRest: z
      .boolean({
        invalid_type_error: "finalizeRest must be a boolean",
      })
      .optional(),
    dizziness: integerScoreField("dizziness").optional(),
    nausea: integerScoreField("nausea").optional(),
    generalDifficulty: integerScoreField("general_difficulty").optional(),
    general_difficulty: integerScoreField("general_difficulty").optional(),
  })
  .superRefine((value, context) => {
    if (
      value.numberOfSeconds === undefined &&
      value.countdownEndedAt === undefined &&
      value.bpmEndOfRep === undefined &&
      value.flagPaused === undefined &&
      value.finalizeRest === undefined &&
      value.dizziness === undefined &&
      value.nausea === undefined &&
      value.generalDifficulty === undefined &&
      value.general_difficulty === undefined
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "At least one updatable field is required",
      });
    }
  })
  .transform(({ general_difficulty, generalDifficulty, ...rest }) => ({
    ...rest,
    generalDifficulty: generalDifficulty ?? general_difficulty,
  }));

export const updatePerformedRepBodySchema = z.preprocess(
  coerceObject,
  updatePerformedRepBodyBaseSchema,
);

export const createPerformedRepResponseSchema = z.object({
  id: z.number().int(),
  repIndex: z.number().int().positive().nullish(),
  startTime: z.string(),
});

export const updatePerformedRepResponseSchema = z.object({
  id: z.number().int(),
  endTime: z.date().or(z.string()).nullish(),
  bpmEndOfRep: z.number().int().nullish(),
  flagPaused: z.boolean().nullish(),
  restTime: z.number().int().nonnegative().nullable().optional(),
  dizziness: z.number().int().min(0).max(10).nullish(),
  nausea: z.number().int().min(0).max(10).nullish(),
  generalDifficulty: z.number().int().min(0).max(10).nullish(),
  symptomWarningThreshold: z.number().int().min(0).max(10).nullish(),
  pointsAwarded: z.number().int().nonnegative().optional(),
  totalPoints: z.number().int().nonnegative().nullable().optional(),
});

export const apiPerformedRepSummarySchema = z.object({
  id: z.number().int(),
  startTime: z.string(),
  endTime: z.string().nullable(),
  restTime: z.number().int().nonnegative().nullable(),
});

export const todayRepRowSchema = z.object({
  id: z.number().int(),
  practiceTime: z.string(),
  exerciseName: z.string(),
  performedRepId: z.number().int().nullable(),
  treatmentPlanExerciseId: z.number().int().optional(),
  sessionIndex: z.number().int().optional(),
  repIndex: z.number().int().optional(),
  isSuperseded: z.boolean().default(false),
});

export const todayRepsResponseSchema = z.array(todayRepRowSchema);
export const performedRepsResponseSchema = z.array(apiPerformedRepSummarySchema);

export type ApiPrescribedExercise = z.infer<typeof apiPrescribedExerciseSchema>;
export type AuthUser = z.infer<typeof authUserSchema>;
export type ClinicianPatient = z.infer<typeof clinicianPatientSchema>;
export type ChatContact = z.infer<typeof chatContactSchema>;
export type ChatMessage = z.infer<typeof chatMessageSchema>;
export type SignInForm = z.infer<typeof signInFormSchema>;
export type SignUpForm = z.infer<typeof signUpFormSchema>;
export type UpdatePrescribedExerciseBody = z.infer<typeof updatePrescribedExerciseBodySchema>;
export type CreatePerformedRepBody = z.infer<typeof createPerformedRepBodySchema>;
export type UpdatePerformedRepBody = z.infer<typeof updatePerformedRepBodySchema>;
export type UpdatePerformedRepResponse = z.infer<typeof updatePerformedRepResponseSchema>;
export type ApiPerformedRepSummary = z.infer<typeof apiPerformedRepSummarySchema>;
export type ExerciseStatisticsSeries = z.infer<typeof exerciseStatisticsSeriesSchema>;
export type ExerciseStatisticsResponse = z.infer<typeof exerciseStatisticsResponseSchema>;

export const practiceReviewViewRequestSchema = z.object({
  userId: z.string().trim().min(1),
  viewId: z.string().uuid(),
});

export const practiceReviewNotificationRequestSchema = z.object({
  userId: z.string().trim().min(1),
  requestId: z.string().uuid(),
});

export const practiceReviewNotificationResponseSchema = z.object({
  sent: z.number().int().nonnegative(),
});
