"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/ui";
import type { ActionResult } from "../types";

/**
 * מריץ פעולת שרת מטופס: מצב המתנה, הודעת הצלחה, והודעת שגיאה ליד הטופס.
 * `run` מחזיר true כשהפעולה הצליחה, כדי שהטופס ידע להתנקות או להיסגר.
 */
export function useAction(successTitle: string) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(action: () => Promise<ActionResult>, onDone?: () => void) {
    setError(null);
    startTransition(async () => {
      let result: ActionResult;
      try {
        result = await action();
      } catch {
        result = { ok: false, message: "הפעולה נכשלה. בדקו את החיבור ונסו שוב." };
      }
      if (result.ok) {
        toast({ title: successTitle, tone: "positive" });
        onDone?.();
        router.refresh();
      } else {
        setError(result.message);
      }
    });
  }

  return { run, pending, error, clearError: () => setError(null) };
}
