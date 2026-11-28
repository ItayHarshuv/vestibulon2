import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "~/auth/AuthProvider";
import { Metronome } from "~/components/Metronome";
import { WorkoutTarget } from "~/components/WorkoutTarget";
import { getExerciseTemplateByName } from "~/data/content";
import { apiFetch } from "~/lib/api";
import {
  type ApiPrescribedExercise,
  createPerformedRepResponseSchema,
  getZodErrorMessage,
  prescribedExerciseRouteParamsSchema,
  prescribedExercisesResponseSchema,
  updatePerformedRepResponseSchema,
} from "~/lib/validation";
import { normalizeWorkoutTempo, walkingDirectionExercise } from "~/lib/workout-tempo";

function isPracticeTimeKey(value: string | null): value is string {
  return value !== null && /^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}$/.test(value);
}

export function WorkoutPage() {
  const { isLoading, setUserPoints, user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { prescribedExerciseId } = useParams<{ prescribedExerciseId: string }>();
  const [prescribedExercise, setPrescribedExercise] = useState<ApiPrescribedExercise | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [currentBpm, setCurrentBpm] = useState(120);
  const [currentRepNumber, setCurrentRepNumber] = useState(1);
  const [activePerformedRepId, setActivePerformedRepId] = useState<number | null>(null);
  const [startError, setStartError] = useState(false);
  const [completionError, setCompletionError] = useState(false);
  const hasLoggedCountdownEndRef = useRef(false);
  const hasCreatedPerformedRepRef = useRef(false);
  const hasPausedInPerformedRepRef = useRef(false);
  const countdownEndedAtRef = useRef<string | null>(null);
  const initializedPrescribedExerciseIdRef = useRef<number | null>(null);
  const clientRequestIdRef = useRef<string>(crypto.randomUUID());
  const isMountedRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const routeParamsResult = useMemo(
    () => prescribedExerciseRouteParamsSchema.safeParse({ prescribedExerciseId }),
    [prescribedExerciseId],
  );
  const parsedPrescribedExerciseId = routeParamsResult.success
    ? routeParamsResult.data.prescribedExerciseId
    : null;
  const requestedPracticeTimeKey = useMemo(() => {
    const practiceTimeKey = searchParams.get("practiceTimeKey");
    return isPracticeTimeKey(practiceTimeKey) ? practiceTimeKey : null;
  }, [searchParams]);

  useEffect(() => {
    if (isLoading) return;
    if (!user || parsedPrescribedExerciseId === null) {
      setPrescribedExercise(null);
      setLoading(false);
      return;
    }

    async function fetchPrescribedExercise() {
      try {
        setLoading(true);
        setError(null);

        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const params = new URLSearchParams({ timeZone });
        if (requestedPracticeTimeKey) {
          params.set("practiceTimeKey", requestedPracticeTimeKey);
        }
        const response = await apiFetch(
          `/api/prescribed-exercises?${params.toString()}`,
        );

        if (!response.ok) {
          throw new Error("Failed to fetch prescribed exercises");
        }

        const dataResult = prescribedExercisesResponseSchema.safeParse(
          await response.json(),
        );
        if (!dataResult.success) {
          throw new Error(
            getZodErrorMessage(dataResult.error, "Invalid prescribed exercises response"),
          );
        }

        const selectedPrescribedExercise =
          dataResult.data.find((item) => item.id === parsedPrescribedExerciseId) ?? null;
        setPrescribedExercise(selectedPrescribedExercise);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unknown error");
      } finally {
        setLoading(false);
      }
    }

    void fetchPrescribedExercise();
  }, [isLoading, parsedPrescribedExerciseId, requestedPracticeTimeKey, user]);

  useEffect(() => {
    if (!prescribedExercise) {
      initializedPrescribedExerciseIdRef.current = null;
      return;
    }
    if (initializedPrescribedExerciseIdRef.current === prescribedExercise.id) return;

    initializedPrescribedExerciseIdRef.current = prescribedExercise.id;

    setRemainingSeconds(prescribedExercise.numberOfSeconds);
    setCurrentBpm(
      normalizeWorkoutTempo(
        prescribedExercise.exerciseName,
        prescribedExercise.metronomeBpmTemp ?? prescribedExercise.metronomeBpm,
      ),
    );
    setIsPaused(false);
    hasLoggedCountdownEndRef.current = false;
    hasCreatedPerformedRepRef.current = false;
    hasPausedInPerformedRepRef.current = false;
    countdownEndedAtRef.current = null;
    setActivePerformedRepId(null);
    setCurrentRepNumber(1);
    clientRequestIdRef.current = crypto.randomUUID();
  }, [prescribedExercise]);

  useEffect(() => {
    if (activePerformedRepId === null || isPaused || remainingSeconds <= 0) return;

    const timerId = window.setTimeout(() => {
      if (remainingSeconds === 1) {
        countdownEndedAtRef.current = new Date().toISOString();
      }
      setRemainingSeconds(remainingSeconds - 1);
    }, 1000);

    return () => window.clearTimeout(timerId);
  }, [activePerformedRepId, isPaused, remainingSeconds]);

  useEffect(() => {
    if (!prescribedExercise || isLoading || !user || startError || hasCreatedPerformedRepRef.current) {
      return;
    }

    hasCreatedPerformedRepRef.current = true;

    void (async () => {
      try {
        const response = await apiFetch("/api/performed-reps", {
          method: "POST",
          body: JSON.stringify({
            treatmentPlanExerciseId:
              prescribedExercise.treatmentPlanExerciseId,
            clientRequestId: clientRequestIdRef.current,
            practiceTimeKey: requestedPracticeTimeKey ?? undefined,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }),
        });

        if (!response.ok) {
          throw new Error("Failed to create performed rep record");
        }

        const dataResult = createPerformedRepResponseSchema.safeParse(
          await response.json(),
        );
        if (!dataResult.success) {
          throw new Error(
            getZodErrorMessage(dataResult.error, "Invalid performed rep response"),
          );
        }

        if (!isMountedRef.current) return;
        setCurrentRepNumber(dataResult.data.repIndex ?? 1);
        setActivePerformedRepId(dataResult.data.id);
      } catch (err) {
        hasCreatedPerformedRepRef.current = false;
        if (isMountedRef.current) setStartError(true);
        console.error("Error creating performed rep record:", err);
      }
    })();
  }, [isLoading, prescribedExercise, requestedPracticeTimeKey, startError, user]);

  useEffect(() => {
    if (
      !prescribedExercise ||
      remainingSeconds !== 0 ||
      completionError ||
      hasLoggedCountdownEndRef.current ||
      activePerformedRepId === null
    ) {
      return;
    }

    hasLoggedCountdownEndRef.current = true;

    const completedBpm = currentBpm;
    countdownEndedAtRef.current ??= new Date().toISOString();
    const countdownEndedAt = countdownEndedAtRef.current;
    const flagPaused = hasPausedInPerformedRepRef.current;

    void (async () => {
      try {
        const response = await apiFetch("/api/performed-reps", {
          method: "PATCH",
          body: JSON.stringify({
            performedRepId: activePerformedRepId,
            countdownEndedAt,
            bpmEndOfRep: completedBpm,
            flagPaused,
          }),
        });

        if (!response.ok) {
          throw new Error("Failed to update performed rep record");
        }

        const updateResult = updatePerformedRepResponseSchema.safeParse(await response.json());
        if (!updateResult.success) {
          throw new Error(
            getZodErrorMessage(updateResult.error, "Invalid performed rep update response"),
          );
        }

        const { endTime, totalPoints } = updateResult.data;
        const completedAt = endTime instanceof Date ? endTime.getTime() : Date.parse(endTime ?? "");
        if (!Number.isFinite(completedAt)) {
          throw new Error("The workout completion was not confirmed");
        }

        if (!isMountedRef.current) return;
        if (totalPoints != null) setUserPoints(totalPoints);

        const nextUrl =
          requestedPracticeTimeKey === null
            ? `/workout-finish/${prescribedExercise.id}/${activePerformedRepId}`
            : `/workout-finish/${prescribedExercise.id}/${activePerformedRepId}?practiceTimeKey=${encodeURIComponent(requestedPracticeTimeKey)}`;
        void navigate(nextUrl, {
          replace: true,
          state: { workoutEndTimestampMs: completedAt },
        });
      } catch (err) {
        hasLoggedCountdownEndRef.current = false;
        if (isMountedRef.current) setCompletionError(true);
        console.error("Error updating performed rep record:", err);
      }
    })();
  }, [
    activePerformedRepId,
    completionError,
    currentBpm,
    navigate,
    prescribedExercise,
    requestedPracticeTimeKey,
    remainingSeconds,
    setUserPoints,
  ]);

  const exerciseTemplate = useMemo(() => {
    if (!prescribedExercise) return null;
    return getExerciseTemplateByName(prescribedExercise.exerciseName);
  }, [prescribedExercise]);

  if (loading) {
    return (
      <main
        dir="rtl"
        className="mx-auto min-h-[calc(100vh-4rem)] w-full max-w-4xl bg-white px-4 py-8 sm:px-5"
      >
        <p className="text-center text-lg text-gray-700">טוען תרגיל...</p>
      </main>
    );
  }

  if (error) {
    return (
      <main
        dir="rtl"
        className="mx-auto min-h-[calc(100vh-4rem)] w-full max-w-4xl bg-white px-4 py-8 sm:px-5"
      >
        <p className="rounded-md bg-red-50 p-3 text-center text-sm text-red-700">
          אירעה שגיאה בטעינת התרגיל: {error}
        </p>
      </main>
    );
  }

  if (!prescribedExercise || !exerciseTemplate) {
    return (
      <main
        dir="rtl"
        className="mx-auto min-h-[calc(100vh-4rem)] w-full max-w-4xl bg-white px-4 py-8 sm:px-5"
      >
        <p className="text-center text-lg text-gray-700">
          לא נמצאו פרטי תרגיל להצגה.
        </p>
      </main>
    );
  }

  const isCountdownRunning = activePerformedRepId !== null && !isPaused && remainingSeconds > 0;
  const illustration =
    prescribedExercise.position === "תוך כדי הליכה"
      ? exerciseTemplate.walkingImage ?? exerciseTemplate.exImage
      : exerciseTemplate.exImage;

  return (
    <main
      dir="rtl"
      className="mx-auto min-h-[calc(100vh-4rem)] w-full max-w-4xl bg-white px-4 py-8 sm:px-5"
    >
      <h1 className="text-center text-3xl font-bold text-gray-900">
        {prescribedExercise.exerciseName}
      </h1>

      <p className="mt-6 text-center text-xl font-semibold text-gray-900">
        תרגול {currentRepNumber} מתוך {prescribedExercise.numberOfRepetions}
      </p>

      <p className="mt-6 text-center text-4xl font-bold text-gray-900">
        {remainingSeconds}
      </p>

      <Metronome
        bpm={currentBpm}
        isRunning={isCountdownRunning}
        onBpmChange={remainingSeconds > 0 ? setCurrentBpm : () => undefined}
        hasTurnCue={prescribedExercise.exerciseName === walkingDirectionExercise}
      />

      <div className="mt-12 flex justify-center">
        <button
          type="button"
          onClick={() =>
            setIsPaused((previousState) => {
              const nextState = !previousState;
              if (nextState) {
                hasPausedInPerformedRepRef.current = true;
              }
              return nextState;
            })
          }
          disabled={activePerformedRepId === null || remainingSeconds === 0}
          className={`rounded-lg px-10 py-4 text-3xl font-bold text-white transition disabled:cursor-not-allowed disabled:opacity-60 ${
            isPaused
              ? "bg-green-500 hover:bg-green-600"
              : "bg-red-500 hover:bg-red-600"
          }`}
        >
          {isPaused ? "המשך תרגול" : "השהייה"}
        </button>
      </div>

      {(startError || completionError) && (
        <div role="alert" className="mt-6 text-center text-red-700">
          <p>{startError ? "לא ניתן להתחיל את התרגול." : "שמירת התרגול נכשלה."}</p>
          <button
            type="button"
            className="mt-2 rounded-md border border-current px-3 py-2"
            onClick={() => {
              if (startError) {
                setStartError(false);
              } else {
                setCompletionError(false);
              }
            }}
          >
            ניסיון חוזר
          </button>
        </div>
      )}

      {exerciseTemplate.displayCircle ? (
        remainingSeconds > 0 && (
          <WorkoutTarget
            key={`${location.key}:${prescribedExercise.id}`}
            bpm={currentBpm}
            isMoving={exerciseTemplate.exName === "VORx2"}
            isRunning={isCountdownRunning}
          />
        )
      ) : (
        <img
          src={illustration}
          alt={`איור עבור ${prescribedExercise.exerciseName}`}
          className="mx-auto mt-12 w-full max-w-md object-contain"
        />
      )}
    </main>
  );
}
