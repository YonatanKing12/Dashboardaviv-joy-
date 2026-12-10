"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "@/lib/cx";

export type TabItem = {
  id: string;
  label: string;
  content: ReactNode;
};

type TabsProps = {
  /** שם קבוצת הלשוניות לקורא מסך. */
  label: string;
  tabs: TabItem[];
  defaultTab?: string;
  /** לשליטה מבחוץ (למשל סנכרון עם הכתובת). בלי זה הרכיב מנהל את עצמו. */
  value?: string;
  onChange?: (id: string) => void;
  className?: string;
};

/**
 * לשוניות נגישות: חצים עוברים בין לשוניות (לפי כיוון הקריאה), Home ו-End לקצוות,
 * ו-Tab נכנס לתוכן. אם יש יותר לשוניות מרוחב המסך, השורה נגללת בתוך עצמה.
 */
export function Tabs({ label, tabs, defaultTab, value, onChange, className }: TabsProps) {
  const baseId = useId();
  const [internal, setInternal] = useState(defaultTab ?? tabs[0]?.id);
  const activeId = value ?? internal;
  const refs = useRef(new Map<string, HTMLButtonElement>());

  function select(id: string) {
    setInternal(id);
    onChange?.(id);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((tab) => tab.id === activeId);
    if (index === -1) return;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    let next = index;
    if (event.key === "ArrowLeft") next = index + (rtl ? 1 : -1);
    else if (event.key === "ArrowRight") next = index + (rtl ? -1 : 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;

    event.preventDefault();
    const target = tabs[(next + tabs.length) % tabs.length];
    if (!target) return;
    select(target.id);
    refs.current.get(target.id)?.focus();
  }

  return (
    <div className={className}>
      <div
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="flex gap-0.5 overflow-x-auto border-b border-line [scrollbar-width:none] md:gap-1"
      >
        {tabs.map((tab) => {
          const selected = tab.id === activeId;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                if (node) refs.current.set(tab.id, node);
                else refs.current.delete(tab.id);
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => select(tab.id)}
              className={cx(
                "relative -mb-px min-h-touch shrink-0 whitespace-nowrap border-b-2 px-2.5 text-sm transition-colors duration-(--duration-fast) md:px-3",
                "focus-visible:-outline-offset-2",
                selected
                  ? "border-ink font-bold text-ink"
                  : "border-transparent font-medium text-ink-muted hover:text-ink",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${baseId}-panel-${tab.id}`}
          aria-labelledby={`${baseId}-tab-${tab.id}`}
          hidden={tab.id !== activeId}
          tabIndex={0}
          className="pt-5"
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}
