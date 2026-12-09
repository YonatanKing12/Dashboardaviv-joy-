import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

type StatProps = {
  label: string;
  /** הערך כבר מפורמט (formatShekel, formatPercent...). Stat לא מפרמט בעצמו. */
  value: string;
  /** שורת הקשר קצרה מתחת למספר: מול מה משווים, או ממתי. */
  hint?: ReactNode;
  /**
   * lead: התשובה האחת שבראש המסך. אחת למסך.
   * support: עד שלושה מספרים תומכים לצידה.
   */
  size?: "lead" | "support";
  tone?: "default" | "positive" | "warning" | "danger";
  className?: string;
};

const TONES = {
  default: "text-ink",
  positive: "text-accent",
  warning: "text-warning",
  danger: "text-danger",
} as const;

/** מספר מרכזי עם תווית. בלי מסגרת ובלי כרטיס: ההיררכיה באה מהגודל. */
export function Stat({ label, value, hint, size = "support", tone = "default", className }: StatProps) {
  return (
    <div className={cx("flex min-w-0 flex-col", className)}>
      <dt className={cx("text-ink-muted", size === "lead" ? "text-base" : "text-sm")}>{label}</dt>
      <dd
        className={cx(
          "num mt-1 font-medium tracking-tight",
          size === "lead" ? "text-stat" : "text-xl",
          TONES[tone],
        )}
      >
        {/* bdi שומר על סדר הסכום והסימן בתוך טקסט מימין לשמאל */}
        <bdi>{value}</bdi>
      </dd>
      {hint ? <dd className="mt-1 text-xs text-ink-muted">{hint}</dd> : null}
    </div>
  );
}

/** עוטף כמה Stat ברשימת הגדרות אחת (dl), לנגישות. */
export function StatGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cx("grid gap-x-8 gap-y-6", className)}>{children}</dl>;
}
