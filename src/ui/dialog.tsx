"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { CloseIcon } from "./icons";

type DialogProps = {
  open: boolean;
  /** נקרא בכל סגירה: כפתור הסגירה, Esc או לחיצה על הרקע. */
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  /** כפתורי הפעולה. נשארים צמודים לתחתית גם כשהתוכן נגלל. */
  footer?: ReactNode;
  className?: string;
};

/**
 * חלון מודאלי: גיליון שעולה מלמטה בטלפון, חלון ממורכז במחשב.
 * בנוי על <dialog> של הדפדפן, שנותן בלי קוד נוסף: לכידת פוקוס, סגירה ב-Esc,
 * החזרת הפוקוס לכפתור שפתח, והסתרת שאר הדף מקורא מסך.
 */
export function Dialog({ open, onClose, title, description, children, footer, className }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={cx("ui-dialog", className)}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={onClose}
      onClick={(event) => {
        // לחיצה על הרקע פוגעת באלמנט ה-dialog עצמו, לא בתוכן שבתוכו.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-start justify-between gap-4 ps-5 pe-2 pt-3">
          <div className="min-w-0 pt-2">
            <h2 id={titleId} className="text-lg font-bold text-ink">
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="mt-1 text-sm text-ink-muted">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="סגירה"
            className="grid size-11 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-sunken hover:text-ink"
          >
            <CloseIcon className="size-5" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {footer ? (
          <footer className="flex flex-col-reverse gap-2 border-t border-line px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:flex-row md:justify-end">
            {footer}
          </footer>
        ) : (
          <div className="pb-safe" />
        )}
      </div>
    </dialog>
  );
}

/** שם נוסף לאותו רכיב, לשימוש כשהכוונה היא גיליון תחתון (תפריט "עוד", סינון). */
export const Sheet = Dialog;
