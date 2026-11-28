import { useEffect, useRef } from "react";
import { walkingTempoLevels } from "~/lib/workout-tempo";

interface MetronomeProps {
  bpm: number;
  isRunning: boolean;
  onBpmChange: (nextBpm: number) => void;
  hasTurnCue?: boolean;
}

function playClick(
  context: AudioContext,
  hasTurnCue: boolean,
  isTurnBeat: boolean,
) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const start = context.currentTime;
  const duration = isTurnBeat ? 1.43 : hasTurnCue ? 0.03 : 0.08;

  oscillator.type = hasTurnCue ? "sine" : "square";
  oscillator.frequency.setValueAtTime(
    isTurnBeat ? 1000 : hasTurnCue ? 800 : 880,
    start,
  );

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.15, start + 0.01);
  if (isTurnBeat) gain.gain.setValueAtTime(0.15, start + 1.41);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration - 0.01);

  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + duration);
  return oscillator;
}

export function Metronome({
  bpm,
  isRunning,
  onBpmChange,
  hasTurnCue = false,
}: MetronomeProps) {
  const bpmRef = useRef(bpm);

  useEffect(() => {
    bpmRef.current = bpm;
  }, [bpm]);

  useEffect(() => {
    if (!isRunning) return;

    const context = new AudioContext();
    void context.resume();
    let timeoutId: number;
    let oscillator: OscillatorNode;
    let beat = 0;

    const tick = () => {
      const isTurnBeat = hasTurnCue && ++beat === 5;
      oscillator = playClick(context, hasTurnCue, isTurnBeat);
      if (isTurnBeat) beat = 0;
      timeoutId = window.setTimeout(
        tick,
        isTurnBeat ? 4000 : 60000 / bpmRef.current,
      );
    };

    tick();
    return () => {
      window.clearTimeout(timeoutId);
      oscillator.disconnect();
      void context.close();
    };
  }, [hasTurnCue, isRunning]);

  return (
    <section className="mt-8">
      <p className="text-center text-xl font-semibold text-gray-900">
        מהירות מטרונום: {bpm} פעימות לדקה
      </p>

      {hasTurnCue ? (
        <div
          role="group"
          aria-label="מהירות מטרונום"
          className="mt-4 flex justify-center gap-3"
        >
          {walkingTempoLevels.map((level, index) => (
            <button
              key={level}
              type="button"
              aria-pressed={level === bpm}
              onClick={() => onBpmChange(level)}
              className="rounded-lg border border-blue-500 px-4 py-2 font-semibold text-blue-700 aria-pressed:bg-blue-600 aria-pressed:text-white"
            >
              רמה {index + 1} · {level}
            </button>
          ))}
        </div>
      ) : (
        <input
          type="range"
          aria-label="מהירות מטרונום"
          min={30}
          max={240}
          value={bpm}
          onChange={(event) => onBpmChange(Number(event.target.value))}
          className="mt-4 h-2 w-full cursor-pointer accent-blue-500"
        />
      )}
    </section>
  );
}
