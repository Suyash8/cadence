/**
 * Pip, Cadence's mascot: a small metronome with a face. The pendulum keeps time while idle
 * and swings wide when something goes right. Colours come from the theme.
 */
export type Mood = "idle" | "happy" | "cheer" | "sad" | "think";

export function Mascot({ mood = "idle", size = 96 }: { mood?: Mood; size?: number }) {
  const smile = {
    idle: "M42 76 Q50 82 58 76",
    happy: "M39 73 Q50 87 61 73 Z",
    cheer: "M38 72 Q50 92 62 72 Z",
    sad: "M42 81 Q50 74 58 81",
    think: "M44 78 L56 78",
  }[mood];
  const open = mood === "happy" || mood === "cheer";
  return (
    <svg
      className={`pip pip--${mood}`}
      width={size}
      height={size}
      viewBox="0 0 100 108"
      aria-hidden="true"
    >
      <ellipse className="pip__shadow" cx="50" cy="103" rx="30" ry="4" />
      <g className="pip__body">
        <g className="pip__arm">
          <path className="pip__rod" d="M50 34 L50 6" />
          <circle className="pip__weight" cx="50" cy="10" r="7" />
        </g>
        <path
          className="pip__shell"
          d="M34 24 Q50 16 66 24 L81 90 Q83 100 72 100 L28 100 Q17 100 19 90 Z"
        />
        <path className="pip__shine" d="M35 31 L27 74" />
        {mood === "cheer" ? (
          <path className="pip__line" d="M32 57 Q38 49 44 57 M56 57 Q62 49 68 57" />
        ) : (
          <g className="pip__eyes">
            <circle className="pip__white" cx="39" cy="56" r="9" />
            <circle className="pip__white" cx="61" cy="56" r="9" />
            <circle
              className="pip__pupil"
              cx={mood === "think" ? 42 : 40}
              cy={mood === "think" ? 53 : 57}
              r="4.5"
            />
            <circle
              className="pip__pupil"
              cx={mood === "think" ? 64 : 60}
              cy={mood === "think" ? 53 : 57}
              r="4.5"
            />
          </g>
        )}
        <path className={open ? "pip__mouth" : "pip__line"} d={smile} />
        <circle className="pip__cheek" cx="30" cy="70" r="4" />
        <circle className="pip__cheek" cx="70" cy="70" r="4" />
      </g>
    </svg>
  );
}
