"use client";

import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { cx } from "@/lib/cx";
import { formatNumber, formatShekel } from "@/lib/format";
import type { TrendDay } from "../domain/compass";
import { weekdayLabel } from "../domain/dates";

type DailyTrendProps = {
  days: TrendDay[];
  /** ממוצע ליום לוח עד עכשיו; מצויר כקו. */
  average: number | null;
  /** איך קוראים ליום בלי שורה: לרשת "אין נתונים", לסניף "אין מכירות רשומות". */
  missingLabel: string;
};

const AXIS_DAYS = [1, 8, 15, 22, 29];

/**
 * המגמה היומית של החודש: עמודה ליום, בלי ספריית גרפים.
 * ציר הזמן מימין לשמאל: היום הראשון בחודש מימין (הסדר בא מכיוון העמוד).
 * נגיעה או גרירה על הגרף בוחרת יום ומציגה את הסכום שלו; במקלדת, החצים.
 */
export function DailyTrend({ days, average, missingLabel }: DailyTrendProps) {
  const past = days.filter((d) => d.when === "past");
  const lastPast = past.at(-1)?.day ?? 1;
  const [selectedDay, setSelectedDay] = useState(lastPast);
  const selected = days.find((d) => d.day === Math.min(selectedDay, lastPast)) ?? days[0];

  const max = Math.max(1, average ?? 0, ...past.map((d) => d.revenue ?? 0));
  const count = days.length;

  function pick(day: number) {
    setSelectedDay(Math.min(Math.max(day, 1), lastPast));
  }

  function onPointer(event: PointerEvent<HTMLDivElement>) {
    if (event.type === "pointermove" && event.pointerType === "mouse" && event.buttons === 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const offset = rtl ? box.right - event.clientX : event.clientX - box.left;
    pick(Math.floor((offset / box.width) * count) + 1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    let next = selected?.day ?? 1;
    if (event.key === "ArrowLeft") next += rtl ? 1 : -1;
    else if (event.key === "ArrowRight") next += rtl ? -1 : 1;
    else if (event.key === "Home") next = 1;
    else if (event.key === "End") next = lastPast;
    else return;
    event.preventDefault();
    pick(next);
  }

  if (!selected) return null;
  const columns = { gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` };
  const selectedValue =
    selected.revenue === null ? missingLabel : formatShekel(selected.revenue);

  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="flex items-baseline justify-between gap-4" aria-live="polite">
        <span className="text-sm text-ink-muted">
          {weekdayLabel(selected.date)}, ה-{formatNumber(selected.day)} בחודש
        </span>
        <bdi className={cx("font-medium", selected.revenue === null ? "text-sm text-warning" : "num text-lg text-ink")}>
          {selectedValue}
        </bdi>
      </figcaption>

      <div
        role="slider"
        tabIndex={0}
        aria-label="יום בחודש"
        aria-valuemin={1}
        aria-valuemax={lastPast}
        aria-valuenow={selected.day}
        aria-valuetext={`${formatNumber(selected.day)} בחודש: ${selectedValue}`}
        onPointerDown={onPointer}
        onPointerMove={onPointer}
        onKeyDown={onKeyDown}
        className="relative grid h-36 cursor-pointer touch-pan-y items-end gap-x-px border-b border-line-strong select-none"
        style={columns}
      >
        {average !== null && average > 0 ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink-faint"
            style={{ bottom: `${(average / max) * 100}%` }}
          />
        ) : null}
        {days.map((d) => {
          const isSelected = d.day === selected.day;
          if (d.when === "future") return <span key={d.day} aria-hidden="true" />;
          if (d.revenue === null) {
            return (
              <span key={d.day} aria-hidden="true" className="flex h-full items-end justify-center pb-1">
                <span className={cx("size-1.5 rounded-full border border-warning", isSelected && "bg-warning")} />
              </span>
            );
          }
          const negative = d.revenue < 0;
          return (
            <span key={d.day} aria-hidden="true" className="flex h-full items-end">
              <span
                className={cx(
                  "w-full rounded-t-sm transition-colors duration-(--duration-fast)",
                  negative ? "bg-danger" : isSelected ? "bg-accent" : "bg-ink-faint/50",
                )}
                style={{ height: negative ? "3px" : `max(2px, ${(d.revenue / max) * 100}%)` }}
              />
            </span>
          );
        })}
      </div>

      <div className="grid text-xs text-ink-muted" style={columns} aria-hidden="true">
        {AXIS_DAYS.filter((day) => day <= count).map((day) => (
          <span key={day} className="flex justify-center" style={{ gridColumn: `${day} / span 1` }}>
            <bdi className="num whitespace-nowrap">{formatNumber(day)}</bdi>
          </span>
        ))}
      </div>

      {average !== null && average > 0 ? (
        <p className="flex items-center gap-2 text-xs text-ink-muted">
          <span aria-hidden="true" className="inline-block w-5 border-t border-dashed border-ink-faint" />
          <span>
            הקו המקווקו: יום ממוצע, <bdi className="num">{formatShekel(average)}</bdi>
          </span>
        </p>
      ) : null}
    </figure>
  );
}
