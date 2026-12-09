"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/ui";
import type { ActionResult } from "../types";

/**
 * מריץ פעולת שרת מרכיב לקוח: מצב המתנה, הודעת הצלחה, והודעת שגיאה בעברית.
 * אחרי הצלחה המסך מתרענן, כך שהיתרה והרשימות מתעדכנות בלי טעינה מחדש.
 */
export function useAction() {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(action: () => Promise<ActionResult>, options: { done: string; onDone?: () => void }) {
    setError(null);
    startTransition(async () => {
      let result: ActionResult;
      try {
        result = await action();
      } catch {
        result = { ok: false, message: "אין חיבור לשרת. בדוק את הרשת ונסה שוב." };
      }
      if (result.ok) {
        toast({ title: result.message ?? options.done, tone: "positive" });
        options.onDone?.();
        router.refresh();
      } else {
        setError(result.message);
      }
    });
  }

  return { run, pending, error, clearError: () => setError(null) };
}
