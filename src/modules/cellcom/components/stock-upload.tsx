"use client";

import { useRef, useState, useTransition } from "react";
import { formatDate, formatNumber } from "@/lib/format";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/upload";
import { Button, useToast } from "@/ui";
import { uploadStock } from "../actions";

/** העלאת קובץ המלאי: הדוח כפי שיורד מקומקס, קובץ אקסל (xlsx) או CSV. */
export function StockUpload() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setError(null);
    const file = formData.get("file");
    if (file instanceof File && file.size > MAX_UPLOAD_BYTES) {
      setError(`הקובץ גדול מדי לדוח מלאי של סלקום (עד ${MAX_UPLOAD_LABEL}). האם נבחר הקובץ הנכון?`);
      return;
    }
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof uploadStock>>;
      try {
        result = await uploadStock(formData);
      } catch {
        result = { ok: false, message: "ההעלאה נכשלה. כדאי לבדוק את החיבור ולנסות שוב" };
      }
      if (!result.ok) {
        setError(result.message);
        return;
      }
      if (inputRef.current) inputRef.current.value = "";
      setFileName(null);
      const notes = [
        result.unmatched > 0 ? `${formatNumber(result.unmatched)} שורות בלי דגם מזוהה` : null,
        result.skipped > 0 ? `${formatNumber(result.skipped)} שורות לא נקלטו` : null,
      ].filter(Boolean);
      toast({
        title: `המלאי עודכן לפי הדוח מ-${formatDate(result.snapshotDate)}`,
        description: `נקלטו ${formatNumber(result.items)} שורות${notes.length ? `. ${notes.join(", ")}` : ""}`,
        tone: "positive",
      });
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <label className="flex min-h-touch min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md border border-dashed border-line-strong px-4 py-2 text-sm text-ink-muted hover:border-ink-faint has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40">
          <input
            ref={inputRef}
            type="file"
            name="file"
            accept=".xls,.xlsx,.csv,.htm,.html,.txt"
            required
            className="sr-only"
            onChange={(e) => {
              setFileName(e.target.files?.[0]?.name ?? null);
              setError(null);
            }}
          />
          <span className="min-w-0 truncate">{fileName ?? "בחירת קובץ: דוח שווי מלאי מקומקס, אקסל או CSV"}</span>
        </label>
        <Button type="submit" variant="primary" loading={pending} disabled={!fileName}>
          העלאת הקובץ
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}
