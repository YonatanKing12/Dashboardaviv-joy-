"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { AlertIcon, CheckIcon, CloseIcon, InfoIcon } from "./icons";

export type ToastTone = "neutral" | "positive" | "danger";

type ToastInput = {
  /** מה קרה, במילים של הפעולה: כפתור "שמירה" מוביל להודעה "נשמר". */
  title: string;
  description?: string;
  tone?: ToastTone;
};

type ToastItem = ToastInput & { id: number };

type ToastApi = { toast: (input: ToastInput) => void };

const ToastContext = createContext<ToastApi | null>(null);

const VISIBLE_MS = 5000;
const ERROR_VISIBLE_MS = 9000;

const ICONS: Record<ToastTone, ReactNode> = {
  neutral: <InfoIcon className="size-5 text-ink-muted" />,
  positive: <CheckIcon className="size-5 text-accent" />,
  danger: <AlertIcon className="size-5 text-danger" />,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      // עד שלוש הודעות בו-זמנית; הישנה ביותר יוצאת.
      setItems((current) => [...current.slice(-2), { ...input, id }]);
      window.setTimeout(() => dismiss(id), input.tone === "danger" ? ERROR_VISIBLE_MS : VISIBLE_MS);
    },
    [dismiss],
  );

  const api = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {/* האזור קיים תמיד, כדי שקורא מסך יכריז על הודעה חדשה */}
      <div
        role="region"
        aria-label="הודעות"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--spacing-bottom-nav)+env(safe-area-inset-bottom,0px)+0.75rem)] z-50 flex flex-col items-center gap-2 px-4 md:bottom-6 md:items-start md:ps-[calc(var(--spacing-rail)+1.5rem)]"
      >
        {items.map((item) => (
          <div
            key={item.id}
            role={item.tone === "danger" ? "alert" : "status"}
            className="ui-toast pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-md border border-line bg-surface py-2 ps-4 pe-1 shadow-float"
          >
            <span className="mt-2.5 shrink-0">{ICONS[item.tone ?? "neutral"]}</span>
            <div className="min-w-0 flex-1 py-2">
              <p className="text-sm font-medium text-ink">{item.title}</p>
              {item.description ? <p className="mt-0.5 text-sm text-ink-muted">{item.description}</p> : null}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="סגירת ההודעה"
              className={cx("grid size-11 shrink-0 place-items-center rounded-full text-ink-faint hover:text-ink")}
            >
              <CloseIcon className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/** `const { toast } = useToast(); toast({ title: "נשמר", tone: "positive" })` */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error("useToast חייב לרוץ בתוך ToastProvider (מוגדר ב-app/layout.tsx)");
  return api;
}
