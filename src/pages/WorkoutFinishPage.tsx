import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { WorkoutStopwatch } from "~/components/WorkoutStopwatch";
import { apiFetch } from "~/lib/api";
import {
  getZodErrorMessage,
  updatePerformedRepResponseSchema,
  workoutFinishRouteParamsSchema,
  workoutLocationStateSchema,
} from "~/lib/validation";

interface SliderQuestionProps {
  label: string;
  value: number | null;
  onChange: (nextValue: number) => void;
}

function SliderQuestion({ label, value, onChange }: SliderQuestionProps) {
  const [isInteracting, setIsInteracting] = useState(false);
  const displayedValue = value ?? 0;
  const bubblePositionPercent = ((10 - displayedValue) / 10  - ((5 - displayedValue) / 300)) * 100;

  return (
    <section className="mt-8">
      <p className="text-right text-3xl font-semibold text-gray-900">{label}</p>

      <div className="mt-3 flex items-center gap-4" dir="ltr">
        <span className="shrink-0 text-4xl font-semibold text-gray-900">10</span>

        <div className="relative flex h-10 flex-1 items-center">
          {isInteracting && (
            <div
              className="pointer-events-none absolute bottom-full -translate-x-1/2 rounded-full bg-blue-500 px-3 py-1 text-lg font-bold text-white shadow-md"
              style={{ left: `${bubblePositionPercent}%` }}
            >
              {displayedValue}
            </div>
          )}

          <input
            type="range"
            min={0}
            max={10}
            step={1}
            value={displayedValue}
            onChange={(event) => {
              onChange(Number(event.target.value));
            }}
            onPointerDown={(event) => {
              onChange(Number(event.currentTarget.value));
              setIsInteracting(true);
            }}
            onPointerUp={() => {
              setIsInteracting(false);
            }}
            onPointerCancel={() => {
              setIsInteracting(false);
            }}
            onFocus={() => {
              setIsInteracting(true);
            }}
            onBlur={() => {
              setIsInteracting(false);
            }}
            className="h-2 w-full cursor-pointer accent-blue-500"
            style={{ direction: "rtl" }}
          />
        </div>

        <span className="shrink-0 text-4xl font-semibold text-gray-900">0</span>
      </div>
    </section>
  );
}

export function WorkoutFinishPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { prescribedExerciseId, performedRepId } = useParams<{
    prescribedExerciseId: string;
    performedRepId: string;
  }>();
  const location = useLocation();
  const fallbackEndTimestampRef = useRef<number>(Date.now());
  const [dizziness, setDizziness] = useState<number | null>(null);
  const [nausea, setNausea] = useState<number | null>(null);
  const [generalDifficulty, setGeneralDifficulty] = useState<number | null>(
    null,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [symptomWarningThreshold, setSymptomWarningThreshold] = useState<number | null>(null);
  const warningDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (symptomWarningThreshold !== null && !warningDialogRef.current?.open) {
      warningDialogRef.current?.showModal();
    }
  }, [symptomWarningThreshold]);

  const locationStateResult = workoutLocationStateSchema.safeParse(
    location.state,
  );
  const locationState = locationStateResult.success
    ? locationStateResult.data
    : null;
  const workoutEndTimestampMs =
    locationState?.workoutEndTimestampMs ??
    locationState?.workoutStartTimestampMs ??
    fallbackEndTimestampRef.current;

  const routeParamsResult = useMemo(
    () =>
      workoutFinishRouteParamsSchema.safeParse({
        prescribedExerciseId,
        performedRepId,
      }),
    [performedRepId, prescribedExerciseId],
  );
  const parsedPrescribedExerciseId = routeParamsResult.success
    ? routeParamsResult.data.prescribedExerciseId
    : null;
  const parsedPerformedRepId = routeParamsResult.success
    ? routeParamsResult.data.performedRepId
    : null;
  const requestedPracticeTimeKey = searchParams.get("practiceTimeKey");

  const canContinue = useMemo(
    () =>
      dizziness !== null &&
      nausea !== null &&
      generalDifficulty !== null &&
      !isSubmitting &&
      symptomWarningThreshold === null,
    [dizziness, generalDifficulty, isSubmitting, nausea, symptomWarningThreshold],
  );

  function goToRest() {
    if (parsedPrescribedExerciseId === null || parsedPerformedRepId === null) return;
    const path = `/workout-rest/${parsedPrescribedExerciseId}/${parsedPerformedRepId}`;
    const nextUrl =
      requestedPracticeTimeKey === null
        ? path
        : `${path}?practiceTimeKey=${encodeURIComponent(requestedPracticeTimeKey)}`;
    return navigate(nextUrl, { state: { workoutEndTimestampMs } });
  }

  async function handleContinue() {
    if (!canContinue) return;

    if (parsedPrescribedExerciseId === null || parsedPerformedRepId === null) {
      const errorMessage = routeParamsResult.success
        ? "נתוני האימון אינם תקינים."
        : getZodErrorMessage(
            routeParamsResult.error,
            "נתוני האימון אינם תקינים.",
          );
      setError(errorMessage);
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      const response = await apiFetch("/api/performed-reps", {
        method: "PATCH",
        body: JSON.stringify({
          performedRepId: parsedPerformedRepId,
          dizziness,
          nausea,
          general_difficulty: generalDifficulty,
        }),
      });

      if (!response.ok) {
        throw new Error("Failed to update performed rep record");
      }

      const result = updatePerformedRepResponseSchema.parse(await response.json());
      if (result.symptomWarningThreshold != null) {
        setSymptomWarningThreshold(result.symptomWarningThreshold);
      } else {
        await goToRest();
      }
    } catch (submitError) {
      console.error("Error updating finish questionnaire:", submitError);
      setError("שמירת התשובות נכשלה. נא לנסות שוב.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main
      dir="rtl"
      className="mx-auto min-h-[calc(100vh-4rem)] w-full max-w-4xl bg-white px-4 py-8 sm:px-5"
    >
      <WorkoutStopwatch
        startTimestampMs={workoutEndTimestampMs}
        prefixText="הזמן שחלף מרגע סיום התרגול:"
      />

      <h1 className="mt-6 text-center text-5xl font-extrabold text-gray-900">
        כל הכבוד! תרגול נהדר! זכית ב 10 נקודות!
      </h1>

      <p className="mt-6 text-center text-2xl font-semibold text-gray-900">
        אשמח לדעת איך הרגשת עכשיו כדי להתאים עבורך את התרגול הבא.
      </p>

      <p className="mt-2 text-center text-2xl font-semibold text-gray-900">
        דרגו מ-0 עד 10 (0-לא קשה בכלל, 10- הכי קשה):
      </p>

      <SliderQuestion
        label="תחושת סחרחורת"
        value={dizziness}
        onChange={setDizziness}
      />

      <SliderQuestion label="תחושת בחילה" value={nausea} onChange={setNausea} />

      <SliderQuestion
        label="קושי כללי בתרגול"
        value={generalDifficulty}
        onChange={setGeneralDifficulty}
      />

      {error && (
        <p className="mt-6 rounded-md bg-red-50 p-3 text-center text-sm text-red-700">
          {error}
        </p>
      )}

      <p className="mt-10 text-center text-xl font-semibold text-gray-700">
        ניתן לבחור 0 בנגיעה בסרגל.
      </p>

      <div className="mt-4 flex justify-center">
        <button
          type="button"
          onClick={() => {
            void handleContinue();
          }}
          disabled={!canContinue}
          className="rounded-lg bg-emerald-300 px-14 py-4 text-4xl font-bold text-white transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          המשך
        </button>
      </div>
      {symptomWarningThreshold !== null && (
        <dialog
          ref={warningDialogRef}
          role="alertdialog"
          aria-labelledby="symptom-warning-title"
          aria-describedby="symptom-warning-message"
          onClose={() => void goToRest()}
          className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl bg-white p-6 text-right shadow-xl backdrop:bg-black/50"
        >
          <h2 id="symptom-warning-title" className="text-2xl font-bold">שימו לב</h2>
          <p id="symptom-warning-message" className="mt-3 text-lg">
            עוצמת הסימפטומים או קושי בתרגול חרגו מהרצוי ({symptomWarningThreshold} מתוך 10), ניתן להפחית את מהירות המטרונום בחזרה הבאה.
          </p>
          <form method="dialog" className="mt-5">
            <button type="submit" className="rounded-lg bg-blue-600 px-5 py-2 font-bold text-white">
              אישור
            </button>
          </form>
        </dialog>
      )}
    </main>
  );
}
