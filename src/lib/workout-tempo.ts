export const walkingDirectionExercise = "שינויי כיוון בהליכה";
export const walkingTempoLevels = [55, 70, 90] as const;

function nearestWalkingTempo(bpm: number) {
  return walkingTempoLevels.reduce((closest, level) =>
    Math.abs(level - bpm) < Math.abs(closest - bpm) ? level : closest,
  );
}

export function normalizeWorkoutTempo(exerciseName: string, bpm: number) {
  return exerciseName === walkingDirectionExercise
    ? nearestWalkingTempo(bpm)
    : bpm;
}

export function reduceWorkoutTempo(exerciseName: string, bpm: number) {
  if (exerciseName !== walkingDirectionExercise) return Math.max(30, bpm - 20);

  const level = walkingTempoLevels.indexOf(nearestWalkingTempo(bpm));
  return walkingTempoLevels[Math.max(0, level - 1)]!;
}

export function exceedsRecommendedSymptoms(
  recommendedVAS: number,
  ...ratings: (number | null | undefined)[]
) {
  return ratings.some((rating) => rating != null && rating > recommendedVAS);
}
