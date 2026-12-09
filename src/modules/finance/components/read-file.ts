"use client";

const MAX_BYTES = 2_000_000;

export type FileText = { ok: true; text: string } | { ok: false; message: string };

/**
 * קורא קובץ שהמשתמש בחר כטקסט. קומקס מייצא לעיתים בקידוד עברית ישן (windows-1255),
 * ולכן מנסים UTF-8 ואם הוא לא תקין עוברים לקידוד הישן.
 * קובץ אקסל בינארי או PDF מזוהים לפי הבתים הראשונים ונדחים עם הסבר.
 */
export async function readFileAsText(file: File): Promise<FileText> {
  if (file.size === 0) return { ok: false, message: "הקובץ ריק." };
  if (file.size > MAX_BYTES) return { ok: false, message: "הקובץ גדול מדי. הגודל המרבי הוא 2MB." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const magic = Array.from(bytes.slice(0, 4), (b) => b.toString(16).padStart(2, "0")).join("");
  if (magic === "25504446") return { ok: false, message: "קובץ PDF לא נתמך. צריך קובץ CSV." };
  if (magic === "504b0304" || magic === "d0cf11e0") {
    return {
      ok: false,
      message: "זה קובץ אקסל, והמערכת עדיין לא קוראת אקסל. פותחים את הקובץ, בוחרים \"שמירה בשם\" בסוג CSV, ומעלים את הקובץ החדש.",
    };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { ok: true, text: new TextDecoder("utf-16le").decode(bytes) };
  try {
    return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { ok: true, text: new TextDecoder("windows-1255").decode(bytes) };
  }
}
