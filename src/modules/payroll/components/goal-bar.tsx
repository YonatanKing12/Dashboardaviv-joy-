import { cx } from "@/lib/cx";
import type { BonusComponent } from "../domain/payroll";
import { formatMetric } from "./display";

/**
 * סולם המדרגות של יעד אחד: פס שמתמלא עד המדרגה האחרונה, עם סימון לכל מדרגה.
 * העובד רואה במבט אחד איפה הוא עומד, אילו מדרגות כבר מאחוריו ומה הבאה.
 * הפס מתמלא מצד תחילת השורה (ימין בעברית).
 */
export function TierLadder({ component, size = "md" }: { component: BonusComponent; size?: "md" | "lg" }) {
  const top = component.tiers[component.tiers.length - 1]?.threshold ?? 0;
  if (top <= 0) return null;
  const value = component.value ?? 0;
  // מעט מקום אחרי המדרגה האחרונה, כדי שגם היא תיראה כנקודה על הפס ולא כקצה שלו.
  const scale = top * 1.06;
  const position = (n: number) => `${Math.min(100, Math.max(0, (n / scale) * 100))}%`;
  const forecast = component.forecastValue;

  return (
    <div
      role="img"
      aria-label={`${component.label}: ${formatMetric(component.value, component.unit)} מתוך ${formatMetric(top, component.unit)}`}
      className={cx("relative", size === "lg" ? "pt-1 pb-7" : "pb-1")}
    >
      <div className={cx("relative overflow-hidden rounded-full bg-sunken", size === "lg" ? "h-3.5" : "h-2")}>
        {forecast !== null && forecast > value ? (
          <div className="absolute inset-y-0 start-0 rounded-full bg-accent-soft" style={{ width: position(forecast) }} />
        ) : null}
        <div
          className="absolute inset-y-0 start-0 rounded-full bg-accent motion-safe:transition-[width] motion-safe:duration-(--duration-base)"
          style={{ width: position(value) }}
        />
      </div>
      {component.tiers.map((tier) => {
        const reached = value >= tier.threshold;
        return (
          <div
            key={tier.threshold}
            className="absolute top-0 -translate-x-1/2 rtl:translate-x-1/2"
            style={{ insetInlineStart: position(tier.threshold) }}
          >
            <span
              className={cx(
                "block rounded-full border-2 border-bg",
                size === "lg" ? "mt-0.5 size-4" : "-mt-0.5 size-3",
                reached ? "bg-accent-ink" : "bg-line-strong",
              )}
            />
            {size === "lg" ? (
              <span
                className={cx(
                  "num absolute top-6 start-1/2 -translate-x-1/2 whitespace-nowrap text-xs rtl:translate-x-1/2",
                  reached ? "font-medium text-accent-ink" : "text-ink-muted",
                )}
              >
                <bdi>{shortValue(tier.threshold, component.unit)}</bdi>
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** סף מקוצר לתווית צרה מתחת לפס: 200,000 ₪ → ‎200K. */
function shortValue(value: number, unit: BonusComponent["unit"]): string {
  if (unit !== "nis") return formatMetric(value, unit);
  if (value >= 1_000_000) return `${Math.round(value / 100_000) / 10}M`;
  if (value >= 1000) return `${Math.round(value / 100) / 10}K`;
  return String(value);
}
