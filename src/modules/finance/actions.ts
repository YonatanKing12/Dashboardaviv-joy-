"use server";

/**
 * פעולות השרת של מודול כספים. בעלים בלבד (מפת ההרשאות: finance → owner).
 *
 * כל פעולה: שומר, אימות קלט, כתיבה, רישום ביומן, רענון. שגיאה חוזרת כהודעה בעברית.
 * ייבוא שיקים כותב רק דרך app.replace_imported_checks: מחיקה והכנסה בטרנזקציה אחת.
 * הפונקציה במסד רושמת את הייבוא ביומן בעצמה, ולכן הוא לא נרשם כאן פעם שנייה.
 * ההגנה על שיק שהוקלד או שונה ידנית נאכפת במסד (הגירה 0022). אותו כלל משוחזר
 * ב-domain/check-import-plan.ts רק כדי להראות בתצוגה המקדימה מה ידולג.
 */
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { requireModule } from "@/lib/auth";
import { xlsxUploadToTableText } from "@/lib/excel";
import type { FileText } from "@/lib/upload";
import { createServerSupabase } from "@/lib/supabase/server";
import { MAX_CHECK_AMOUNT, parseChecksFile } from "./domain/checks-file";
import { importSummary, planCheckImport, type CheckImportPlan, type ExistingCheck, type LinkedCheckRow } from "./domain/check-import-plan";
import { isIsoDate, todayInIsrael } from "./domain/dates";
import { parseFileAmount, sumAmounts } from "./domain/money";
import { reconcile } from "./domain/reconcile";
import { parseStatementFile } from "./domain/statement-file";
import { buildSupplierIndex, linkSupplier } from "./domain/supplier-match";
import { getCheckImportContext, getOurSideForReconciliation } from "./queries";
import type { ActionResult, CheckImportPreview, ImportPreviewResult, ImportPreviewRow, ReconciliationResult } from "./types";

const GENERIC = "הפעולה לא הצליחה. נסה שוב, ואם זה חוזר פנה למי שמתחזק את המערכת.";
const MAX_FILE_CHARS = 3_000_000;

const id = z.string().regex(/^\d{1,18}$/);
const supplierId = z.number().int().positive();
const isoDate = z.string().refine(isIsoDate, "תאריך לא תקין");
const amount = z
  .string()
  .transform((text) => parseFileAmount(text))
  .refine((n): n is number => n !== null && n > 0, "צריך סכום גדול מאפס")
  .refine((n) => n <= MAX_CHECK_AMOUNT, "הסכום גבוה מדי. התקרה היא 10 מיליון ₪");
const shortText = z.string().trim().max(200);
const fileInput = z.object({
  fileName: z.string().trim().min(1).max(200),
  text: z.string().min(1, "הקובץ ריק").max(MAX_FILE_CHARS, "הקובץ גדול מדי"),
});

function invalid(error: z.ZodError): ActionResult & { ok: false } {
  return { ok: false, message: error.issues[0]?.message ?? "הפרטים שהוזנו לא תקינים" };
}

function failure(context: string, error: unknown): { ok: false; message: string } {
  console.error(`[finance] ${context}`, error);
  return { ok: false, message: GENERIC };
}

function refresh(): void {
  revalidatePath("/finance", "layout");
}

// ───────────────────────── תנועות ידניות בכרטסת ─────────────────────────

/**
 * סוגי התנועה שהמשתמש בוחר. כל אחד נשמר כ-entry_type בשמו (הגירה 0022).
 * "כרטיס אשראי" ו"זיכוי" תמיד בצד הזכות, כלומר מקטינים את החוב; המסד דוחה אותם בצד
 * החובה. רק יתרת פתיחה יכולה להגדיל את החוב. התיאור חובה בטבלה, ולכן כשאין הערה
 * הוא שם הסוג.
 */
const ENTRY_LABELS = {
  bank_transfer: "העברה בנקאית",
  cash: "מזומן",
  credit_card: "כרטיס אשראי",
  credit_note: "זיכוי",
  opening_balance: "יתרת פתיחה",
} as const;

const ledgerEntrySchema = z.object({
  supplierId,
  kind: z.enum(["bank_transfer", "cash", "credit_card", "credit_note", "opening_balance"]),
  /** רק ביתרת פתיחה: מי חייב למי. בשאר הסוגים התנועה תמיד מקטינה את החוב. */
  weOwe: z.boolean(),
  amount,
  date: isoDate,
  note: shortText,
  ref: shortText,
});

export async function addLedgerEntry(input: unknown): Promise<ActionResult> {
  await requireModule("finance");
  const parsed = ledgerEntrySchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const data = parsed.data;
  const label = ENTRY_LABELS[data.kind];
  const increasesDebt = data.kind === "opening_balance" && data.weOwe;

  try {
    const supabase = await createServerSupabase();
    const { data: row, error } = await supabase
      .schema("app")
      .from("supplier_ledger_entries")
      .insert({
        supplier_id: data.supplierId,
        entry_date: data.date,
        entry_type: data.kind,
        debit: increasesDebt ? data.amount : 0,
        credit: increasesDebt ? 0 : data.amount,
        description: data.note ? `${label}: ${data.note}` : label,
        document_ref: data.ref || null,
      })
      .select("id")
      .single();
    // 23514: אילוץ בטבלה, למשל זיכוי או כרטיס אשראי שנשלחו בצד החובה.
    if (error?.code === "23514") return { ok: false, message: "התנועה לא נשמרה: הסוג והסכום לא מתאימים זה לזה. בדוק את הפרטים ונסה שוב." };
    if (error) return failure("addLedgerEntry", error);
    await writeAudit(supabase, {
      action: "ledger_entry.create",
      entity: "app.supplier_ledger_entries",
      entityId: String(row.id),
      summary: `תנועה ידנית בכרטסת ספק: ${label}`,
      meta: { supplier_id: data.supplierId, entry_type: data.kind, amount: data.amount, side: increasesDebt ? "debit" : "credit" },
    });
    refresh();
    return { ok: true };
  } catch (error) {
    return failure("addLedgerEntry", error);
  }
}

export async function deleteLedgerEntry(input: unknown): Promise<ActionResult> {
  await requireModule("finance");
  const parsed = z.object({ id, supplierId }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  try {
    const supabase = await createServerSupabase();
    const { data: rows, error } = await supabase
      .schema("app")
      .from("supplier_ledger_entries")
      .delete()
      .eq("id", parsed.data.id)
      .eq("supplier_id", parsed.data.supplierId)
      .select("id, debit, credit");
    if (error) return failure("deleteLedgerEntry", error);
    const row = rows?.[0];
    if (!row) return { ok: false, message: "התנועה כבר לא קיימת." };
    await writeAudit(supabase, {
      action: "ledger_entry.delete",
      entity: "app.supplier_ledger_entries",
      entityId: parsed.data.id,
      summary: "תנועה ידנית נמחקה מכרטסת ספק",
      meta: { supplier_id: parsed.data.supplierId, debit: Number(row.debit), credit: Number(row.credit) },
    });
    refresh();
    return { ok: true };
  } catch (error) {
    return failure("deleteLedgerEntry", error);
  }
}

// ───────────────────────── שיקים ─────────────────────────

const manualCheckSchema = z.object({
  supplierId: supplierId.nullable(),
  partyName: shortText,
  amount,
  dueDate: isoDate,
  checkNumber: z.string().trim().min(1, "צריך מספר שיק").max(40),
  bankName: shortText,
  notes: shortText,
});

export async function addManualCheck(input: unknown): Promise<ActionResult> {
  await requireModule("finance");
  const parsed = manualCheckSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const data = parsed.data;
  if (data.supplierId === null && data.partyName === "") return { ok: false, message: "צריך לבחור ספק או לכתוב למי השיק." };

  try {
    const supabase = await createServerSupabase();
    // אותו מספר שיק לאותו ספק כבר קיים: כמעט תמיד הקלדה כפולה.
    let duplicate = supabase.schema("app").from("checks").select("id", { count: "exact", head: true }).eq("check_number", data.checkNumber).eq("direction", "outgoing").neq("status", "canceled");
    duplicate = data.supplierId === null ? duplicate.is("supplier_id", null).eq("party_name", data.partyName) : duplicate.eq("supplier_id", data.supplierId);
    const existing = await duplicate;
    if (existing.error) return failure("addManualCheck", existing.error);
    if ((existing.count ?? 0) > 0) return { ok: false, message: `שיק מספר ${data.checkNumber} כבר רשום לספק הזה.` };

    const { data: row, error } = await supabase
      .schema("app")
      .from("checks")
      .insert({
        source: "manual",
        direction: "outgoing",
        supplier_id: data.supplierId,
        party_name: data.supplierId === null ? data.partyName : null,
        amount: data.amount,
        due_date: data.dueDate,
        check_number: data.checkNumber,
        bank_name: data.bankName || null,
        notes: data.notes || null,
        status: "pending",
      })
      .select("id")
      .single();
    if (error) return failure("addManualCheck", error);
    await writeAudit(supabase, {
      action: "check.create",
      entity: "app.checks",
      entityId: String(row.id),
      summary: `שיק ידני נוסף, מספר ${data.checkNumber}`,
      meta: { supplier_id: data.supplierId, amount: data.amount, due_date: data.dueDate },
    });
    refresh();
    return { ok: true };
  } catch (error) {
    return failure("addManualCheck", error);
  }
}

type CheckChange = {
  action: string;
  summary: string;
  /** הסטטוסים שמהם מותר לבצע את השינוי. */
  from: string[];
  patch: Record<string, string | null>;
  meta?: Record<string, string | number | boolean | null>;
  gone: string;
};

/** שינוי בשיק אחד. השינוי מסומן במסד כעריכה ידנית (טריגר), ולכן הייבוא הבא לא ידרוס אותו. */
async function changeCheck(checkId: string, change: CheckChange): Promise<ActionResult> {
  try {
    const supabase = await createServerSupabase();
    const { data: rows, error } = await supabase.schema("app").from("checks").update(change.patch).eq("id", checkId).in("status", change.from).select("id");
    if (error) return failure(change.action, error);
    if (!rows || rows.length === 0) return { ok: false, message: change.gone };
    await writeAudit(supabase, { action: change.action, entity: "app.checks", entityId: checkId, summary: change.summary, meta: change.meta });
    refresh();
    return { ok: true };
  } catch (error) {
    return failure(change.action, error);
  }
}

export async function markCheckCleared(input: unknown): Promise<ActionResult> {
  await requireModule("finance");
  const parsed = z.object({ id }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return changeCheck(parsed.data.id, {
    action: "check.clear",
    summary: "שיק סומן כנפרע",
    from: ["pending"],
    patch: { status: "cleared", cleared_on: todayInIsrael(new Date()) },
    gone: "השיק כבר לא ממתין. רענן את המסך.",
  });
}

export async function deferCheck(input: unknown): Promise<ActionResult> {
  await requireModule("finance");
  const parsed = z.object({ id, dueDate: isoDate }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (parsed.data.dueDate < todayInIsrael(new Date())) return { ok: false, message: "התאריך החדש צריך להיות היום או בעתיד." };
  return changeCheck(parsed.data.id, {
    action: "check.defer",
    summary: "תאריך הפירעון של שיק נדחה",
    from: ["pending"],
    patch: { due_date: parsed.data.dueDate },
    meta: { due_date: parsed.data.dueDate },
    gone: "אפשר לדחות רק שיק שעוד ממתין. רענן את המסך.",
  });
}

export async function cancelCheck(input: unknown): Promise<ActionResult> {
  await requireModule("finance");
  const parsed = z.object({ id }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return changeCheck(parsed.data.id, {
    action: "check.cancel",
    summary: "שיק בוטל",
    from: ["pending", "cleared"],
    patch: { status: "canceled", cleared_on: null },
    gone: "השיק כבר מבוטל. רענן את המסך.",
  });
}

export async function restoreCheck(input: unknown): Promise<ActionResult> {
  await requireModule("finance");
  const parsed = z.object({ id }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return changeCheck(parsed.data.id, {
    action: "check.restore",
    summary: "ביטול של שיק הוחזר",
    from: ["canceled"],
    patch: { status: "pending" },
    gone: "השיק אינו מבוטל. רענן את המסך.",
  });
}

export async function setCheckNote(input: unknown): Promise<ActionResult> {
  await requireModule("finance");
  const parsed = z.object({ id, notes: z.string().trim().max(500) }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return changeCheck(parsed.data.id, {
    action: "check.note",
    summary: "הערה על שיק עודכנה",
    from: ["pending", "cleared", "canceled", "pending_approval"],
    patch: { notes: parsed.data.notes || null },
    gone: "השיק לא נמצא. רענן את המסך.",
  });
}

// ───────────────────────── ייבוא שיקים מקומקס ─────────────────────────

type PreparedImport = { preview: CheckImportPreview; plan: CheckImportPlan };

function sampleRow(row: LinkedCheckRow): ImportPreviewRow {
  return { line: row.line, partyName: row.partyName ?? `ספק ${row.supplierCode}`, linked: row.supplierId !== null, amount: row.amount, dueDate: row.dueDate, checkNumber: row.checkNumber };
}

function sampleExisting(check: ExistingCheck): ImportPreviewRow {
  return { line: 0, partyName: check.partyName ?? "", linked: check.supplierId !== null, amount: check.amount, dueDate: check.dueDate, checkNumber: check.checkNumber ?? "" };
}

/** פענוח, קישור לספקים ותכנון. אותו קוד רץ בתצוגה המקדימה ובאישור. */
async function prepareImport(fileName: string, text: string): Promise<PreparedImport> {
  const file = parseChecksFile(text);
  const context = await getCheckImportContext();
  const index = buildSupplierIndex(context.suppliers);
  const names = new Map(context.suppliers.map((s) => [s.id, s.name]));
  const linked: LinkedCheckRow[] = file.rows.map((row) => ({ ...row, supplierId: linkSupplier(index, { code: row.supplierCode, name: row.partyName }) }));
  const plan = planCheckImport(file.blocker ? [] : linked, file.blocker ? [] : context.existing);
  const SAMPLE = 8;

  let blocker = file.blocker;
  if (!blocker && plan.toSend.length === 0) blocker = "כל השיקים בקובץ כבר קיימים במערכת. אין מה לעדכן.";

  const token = createHash("sha256")
    .update(JSON.stringify([text.length, plan.toSend.map((r) => [r.checkNumber, r.amount, r.dueDate, r.supplierId]), plan.removed.map((c) => c.id)]))
    .digest("hex");

  return {
    plan,
    preview: {
      fileName,
      blocker,
      rowsInFile: file.rows.length + file.rejected.length,
      added: { count: plan.added.length, total: plan.addedTotal, sample: plan.added.slice(0, SAMPLE).map(sampleRow) },
      identical: plan.identical.length,
      protectedRows: { count: plan.protectedRows.length, sample: plan.protectedRows.slice(0, SAMPLE).map(sampleRow) },
      removed: {
        count: plan.removed.length,
        total: plan.removedTotal,
        sample: plan.removed.slice(0, SAMPLE).map((c) => ({ ...sampleExisting(c), partyName: (c.supplierId !== null ? names.get(c.supplierId) : null) ?? c.partyName ?? "" })),
      },
      rejected: file.rejected.slice(0, 50),
      unlinked: plan.unlinked,
      token,
    },
  };
}

/**
 * קובץ xlsx (שיקים או כרטסת ספק) כטבלת טקסט, הצורה שהמפענחים של המודול קוראים.
 * לא שומר דבר: הטקסט חוזר לדפדפן, ומשם הוא ממשיך כמו קובץ CSV.
 */
export async function convertXlsxFile(formData: FormData): Promise<FileText> {
  await requireModule("finance");
  try {
    return await xlsxUploadToTableText(formData.get("file"));
  } catch (error) {
    return failure("convertXlsxFile", error);
  }
}

/** תצוגה מקדימה: מה הייבוא יעשה. לא כותב דבר. */
export async function previewCheckImport(input: unknown): Promise<ImportPreviewResult> {
  await requireModule("finance");
  const parsed = fileInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  try {
    const { preview } = await prepareImport(parsed.data.fileName, parsed.data.text);
    return { ok: true, preview };
  } catch (error) {
    return failure("previewCheckImport", error);
  }
}

/** אישור הייבוא. מפענח ומתכנן מחדש בשרת; אם התוכנית שונה ממה שהמשתמש ראה, לא כותב. */
export async function confirmCheckImport(input: unknown): Promise<ActionResult> {
  await requireModule("finance");
  const parsed = fileInput.extend({ token: z.string().length(64) }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  try {
    const { preview, plan } = await prepareImport(parsed.data.fileName, parsed.data.text);
    if (preview.blocker) return { ok: false, message: preview.blocker };
    if (preview.token !== parsed.data.token) {
      return { ok: false, message: "השיקים במערכת השתנו מאז התצוגה המקדימה. טען את הקובץ שוב ובדוק את התצוגה המעודכנת." };
    }

    const supabase = await createServerSupabase();
    const { data: batchId, error } = await supabase.schema("app").rpc("replace_imported_checks", {
      p_file_name: parsed.data.fileName,
      p_file_sha256: createHash("sha256").update(parsed.data.text).digest("hex"),
      p_rows: plan.toSend.map((row) => ({
        supplier_id: row.supplierId,
        party_name: row.partyName ?? `ספק ${row.supplierCode}`,
        amount: row.amount,
        due_date: row.dueDate,
        check_number: row.checkNumber,
        payment_number: row.paymentNumber,
        issue_date: row.issueDate,
        // שם הבנק מהשורה, כשיש בקובץ עמודה כזאת. אין בקובץ שם בנק אחד לכולו, ולכן p_bank_name לא נשלח.
        bank_name: row.bankName,
      })),
    });
    if (error) return failure("confirmCheckImport", error);
    refresh();

    // מה שהמסד עשה בפועל. אם הקריאה נכשלת הייבוא עדיין נשמר, והסיכום נבנה מהתוכנית.
    let batch: { rows_inserted: number; rows_protected: number } | null = null;
    if (batchId !== null && batchId !== undefined) {
      const read = await supabase
        .schema("app")
        .from("check_import_batches")
        .select("rows_inserted, rows_protected")
        .eq("id", batchId)
        .maybeSingle<{ rows_inserted: number; rows_protected: number }>();
      batch = read.error ? null : read.data;
    }
    return {
      ok: true,
      message: importSummary({
        sent: plan.toSend.length,
        inserted: batch ? Number(batch.rows_inserted) : null,
        protectedInPreview: plan.protectedRows.length,
        protectedByDatabase: batch ? Number(batch.rows_protected) : null,
      }),
    };
  } catch (error) {
    return failure("confirmCheckImport", error);
  }
}

// ───────────────────────── התאמת כרטסת ─────────────────────────

/** משווה כרטסת שספק שלח לתנועות שלנו. קריאה בלבד: לא כותב דבר. */
export async function runReconciliation(input: unknown): Promise<ReconciliationResult> {
  await requireModule("finance");
  const parsed = fileInput.extend({ supplierId }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  try {
    const statement = parseStatementFile(parsed.data.text);
    if (statement.blocker) return { ok: false, message: statement.blocker };
    const dates = statement.rows.map((r) => r.date).sort();
    const range = { from: dates[0] ?? "", to: dates[dates.length - 1] ?? "" };
    const ours = await getOurSideForReconciliation(parsed.data.supplierId, range);
    if (!ours) return { ok: false, message: "הספק לא נמצא." };

    const theirs = statement.rows.map((r) => ({ id: r.id, date: r.date, ref: r.ref, amount: r.amount, description: r.description }));
    const result = reconcile(ours.rows, theirs);
    return {
      ok: true,
      result: {
        fileName: parsed.data.fileName,
        range,
        theirClosing: statement.closingBalance,
        closingFrom: statement.closingFrom,
        ourBalance: ours.balance,
        balanceDiff: statement.closingBalance === null ? null : sumAmounts([statement.closingBalance, -ours.balance]),
        ...result,
        rejected: statement.rejected.slice(0, 50),
      },
    };
  } catch (error) {
    return failure("runReconciliation", error);
  }
}
