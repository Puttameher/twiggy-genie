import type { VegType } from "@/lib/types";

export function VegMark({ type, jain }: { type: VegType; jain?: boolean }) {
  const color =
    type === "veg"
      ? "var(--chutney)"
      : type === "egg"
        ? "var(--marigold)"
        : "var(--chilli)";
  const label = jain
    ? "Jain-friendly vegetarian"
    : type === "veg"
      ? "Vegetarian"
      : type === "egg"
        ? "Contains egg"
        : "Non-vegetarian";

  return (
    <span
      className="inline-flex items-center gap-1.5"
      title={label}
      aria-label={label}
    >
      <span
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px]"
        style={{ borderColor: color }}
      >
        <span
          className="h-2 w-2 rounded-full"
          style={{ backgroundColor: color }}
        />
      </span>
      {jain && (
        <span
          className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
          style={{
            backgroundColor: "color-mix(in srgb, var(--chutney) 14%, transparent)",
            color: "var(--chutney)"
          }}
        >
          Jain
        </span>
      )}
    </span>
  );
}

export function SpiceMeter({ level }: { level: number }) {
  const safe = Math.max(0, Math.min(5, Math.round(level)));
  return (
    <span
      className="inline-flex items-center gap-0.5"
      title={`Spice level ${safe} of 5`}
      aria-label={`Spice level ${safe} of 5`}
    >
      {[1, 2, 3, 4, 5].map((idx) => (
        <span
          key={idx}
          className="h-1.5 w-2.5 rounded-full"
          style={{
            backgroundColor:
              idx <= safe ? "var(--chilli)" : "var(--border)"
          }}
        />
      ))}
    </span>
  );
}
