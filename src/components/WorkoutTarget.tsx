import { useEffect, useRef, useState } from "react";

interface WorkoutTargetProps {
  bpm: number;
  isMoving: boolean;
  isRunning: boolean;
}

export function WorkoutTarget({ bpm, isMoving, isRunning }: WorkoutTargetProps) {
  const [imageNumber] = useState(() => Math.floor(Math.random() * 30));
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    if (!isMoving || !isRunning || bpm <= 0 || !imageRef.current) return;

    // At full size the target travels 100 px either side of center.
    const animation = imageRef.current.animate(
      [
        { transform: "translateX(33.3333%)" },
        { transform: "translateX(-33.3333%)" },
      ],
      { duration: 60_000 / bpm, direction: "alternate", iterations: Infinity },
    );

    return () => animation.cancel();
  }, [bpm, isMoving, isRunning]);

  return (
    <div className="mx-auto mt-12 flex w-full max-w-[500px] justify-center">
      <img
        ref={imageRef}
        src={`/assets/random_images/Untitled${imageNumber}.png`}
        alt="איור למיקוד המבט"
        className={`aspect-square max-w-[300px] object-contain ${isMoving ? "w-3/5" : "w-full"}`}
      />
    </div>
  );
}
