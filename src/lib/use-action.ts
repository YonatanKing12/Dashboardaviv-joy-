"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/ui/toast";

/** מה שכל פעולת שרת מחזירה: הצליחה, או נכשלה עם הודעה בעברית. */
export type ActionOutcome = { ok: true; message?: string } | { ok: false; message: string };

const NO_ANSWER = "אין תשובה מהשרת. בדוק את החיבור ונסה שוב.";

/**
 * מריץ פעולת שרת מרכיב לקוח: מצב המתנה, הודעת הצלחה (Toast), והודעת שגיאה בעברית
 * שהטופס מציג לידו. אחרי הצלחה המסך מתרענן, כך שהרשימות והסכומים מתעדכנים.
 *
 *   const { run, pending, error } = useAction("ההגדרה נשמרה");
 *   run(() => saveThing(input), { onDone: () => setOpen(false) });
 *
 * טקסט ההצלחה ניתן פעם אחת ל-hook, או לכל הרצה ב-`done` כשאותו טופס מריץ כמה פעולות.
 */
export function useAction(defaultDone = "נשמר") {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(action: () => Promise<ActionOutcome>, options: { done?: string; onDone?: () => void } = {}) {
    setError(null);
    startTransition(async () => {
      let result: ActionOutcome;
      try {
        result = await action();
      } catch {
        result = { ok: false, message: NO_ANSWER };
      }
      if (!result.ok) {
        setError(result.message);
        return;
      }
      // פעולה שמחזירה הודעה משלה (למשל "נשמרו 12 שיקים") גוברת על הטקסט הקבוע.
      toast({ title: result.message ?? options.done ?? defaultDone, tone: "positive" });
      options.onDone?.();
      router.refresh();
    });
  }

  return { run, pending, error, clearError: () => setError(null) };
}
