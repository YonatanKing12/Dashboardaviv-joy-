/**
 * דוח ההשוואה של ההעברה: טבלאות טקסט (Markdown מיושר), אותו פלט למסך ולקובץ.
 * הדוח מכיל ספירות, סכומים, שמות מחסנים ותגי מקור בלבד. אין בו שמות עובדים, שמות
 * מוצרים או מחרוזות חיבור.
 */
import { round2, round3 } from "./mapping.mjs";

export function fmtInt(n) {
  return Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
}

export function fmtMoney(n) {
  return round2(Number(n)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtPct(n) {
  return `${round2(Number(n)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

export function fmtQty(n) {
  return round3(Number(n)).toLocaleString("en-US", { maximumFractionDigits: 3 });
}

/** טבלת Markdown עם עמודות מיושרות, כך שהיא קריאה גם כטקסט פשוט במסוף. */
export function renderTable(headers, rows) {
  const cells = [headers, ...rows].map((row) => row.map((c) => String(c ?? "")));
  const widths = headers.map((_, i) => Math.max(3, ...cells.map((row) => (row[i] ?? "").length)));
  const line = (row) => `| ${row.map((c, i) => (c ?? "").padEnd(widths[i])).join(" | ")} |`;
  return [line(cells[0]), `| ${widths.map((w) => "-".repeat(w)).join(" | ")} |`, ...cells.slice(1).map(line)].join("\n");
}

const OK = "";
const EXPLAINED = "≠ דילוגים";
const UNEXPLAINED = "⚠ לא מוסבר";

/** עיגול לשורה: ביעד כל שורה מעוגלת, ולכן סכום חודשי יכול לזוז בחצי יחידה אחרונה לשורה. */
function tolerance(rows, unit) {
  return unit / 2 * Math.max(rows, 1) + unit;
}

function flag(diffRevenue, diffQty, unexplainedRevenue, unexplainedQty, rows) {
  if (Math.abs(unexplainedRevenue) > tolerance(rows, 0.01) || Math.abs(unexplainedQty) > tolerance(rows, 0.001)) {
    return UNEXPLAINED;
  }
  if (Math.abs(diffRevenue) > tolerance(rows, 0.01) || Math.abs(diffQty) > tolerance(rows, 0.001)) return EXPLAINED;
  return OK;
}

const zero = { rows: 0, qty: 0, revenue: 0 };

/**
 * מכירות לפי חודש: המסד הישן מול מה שנכתב (או ייכתב).
 * legacyMonthly: [{month, rows, qty, revenue}] כפי שהמסד הישן עצמו סיכם.
 * newByMonth, skippedByMonth: Map month → {rows, qty, revenue}.
 */
export function salesMonthlyTable(legacyMonthly, newByMonth, skippedByMonth) {
  const months = new Set([...legacyMonthly.map((m) => m.month), ...newByMonth.keys()]);
  const legacy = new Map(legacyMonthly.map((m) => [m.month, m]));
  const rows = [];
  let flagged = 0;
  let unexplained = 0;
  const total = { lRows: 0, lQty: 0, nQty: 0, lRev: 0, nRev: 0, sRev: 0 };
  for (const month of [...months].sort()) {
    const l = legacy.get(month) ?? zero;
    const n = newByMonth.get(month) ?? zero;
    const s = skippedByMonth.get(month) ?? zero;
    const lQty = Number(l.qty);
    const lRev = Number(l.revenue);
    const dQty = lQty - n.qty;
    const dRev = lRev - n.revenue;
    const mark = flag(dRev, dQty, dRev - s.revenue, dQty - s.qty, Number(l.rows));
    if (mark !== OK) flagged += 1;
    if (mark === UNEXPLAINED) unexplained += 1;
    total.lRows += Number(l.rows);
    total.lQty += lQty;
    total.nQty += n.qty;
    total.lRev += lRev;
    total.nRev += n.revenue;
    total.sRev += s.revenue;
    rows.push([
      month, fmtInt(l.rows), fmtQty(lQty), fmtQty(n.qty), fmtQty(dQty),
      fmtMoney(lRev), fmtMoney(n.revenue), fmtMoney(dRev), fmtMoney(s.revenue), fmtMoney(dRev - s.revenue), mark,
    ]);
  }
  rows.push([
    "סך הכול", fmtInt(total.lRows), fmtQty(total.lQty), fmtQty(total.nQty), fmtQty(total.lQty - total.nQty),
    fmtMoney(total.lRev), fmtMoney(total.nRev), fmtMoney(total.lRev - total.nRev), fmtMoney(total.sRev),
    fmtMoney(total.lRev - total.nRev - total.sRev), "",
  ]);
  return {
    headers: [
      "חודש", "שורות בישן", "כמות בישן", "כמות בחדש", "הפרש כמות",
      "מחזור בישן", "מחזור בחדש", "הפרש מחזור", "מתוכו דולג", "לא מוסבר", "סימון",
    ],
    rows,
    flagged,
    unexplained,
  };
}

/**
 * מכירות לפי מחסן ב-12 החודשים האחרונים שיש בישן.
 * legacyByStoreMonth, newByStoreMonth: Map `${storeId}|${month}` → {rows, qty, revenue}.
 */
export function salesStoreTable(legacyByStoreMonth, newByStoreMonth, storeNames) {
  const months = new Set();
  for (const key of [...legacyByStoreMonth.keys(), ...newByStoreMonth.keys()]) {
    const month = key.slice(key.indexOf("|") + 1);
    if (/^\d{4}-\d{2}$/.test(month) && month >= "2015-01") months.add(month);
  }
  const last12 = new Set([...months].sort().slice(-12));
  const keys = new Set();
  for (const key of [...legacyByStoreMonth.keys(), ...newByStoreMonth.keys()]) {
    if (last12.has(key.slice(key.indexOf("|") + 1))) keys.add(key);
  }
  const nameOf = (id) => (id === "unknown" ? "(מחסן לא מזוהה)" : (storeNames.get(Number(id)) ?? `מחסן ${id}`));
  const sorted = [...keys]
    .map((key) => {
      const split = key.indexOf("|");
      return { key, store: nameOf(key.slice(0, split)), month: key.slice(split + 1) };
    })
    .sort((a, b) => a.store.localeCompare(b.store, "he") || a.month.localeCompare(b.month));
  let flagged = 0;
  const rows = sorted.map(({ key, store, month }) => {
    const l = legacyByStoreMonth.get(key) ?? zero;
    const n = newByStoreMonth.get(key) ?? zero;
    const dRev = l.revenue - n.revenue;
    const dQty = l.qty - n.qty;
    const differs = Math.abs(dRev) > tolerance(l.rows, 0.01) || Math.abs(dQty) > tolerance(l.rows, 0.001);
    if (differs) flagged += 1;
    return [
      store, month, fmtQty(l.qty), fmtQty(n.qty), fmtQty(dQty),
      fmtMoney(l.revenue), fmtMoney(n.revenue), fmtMoney(dRev), differs ? "≠" : "",
    ];
  });
  return {
    headers: ["מחסן", "חודש", "כמות בישן", "כמות בחדש", "הפרש כמות", "מחזור בישן", "מחזור בחדש", "הפרש מחזור", "סימון"],
    rows,
    flagged,
  };
}

function skippedTable(skipped, withAmounts) {
  const headers = withAmounts ? ["סיבה", "שורות", "כמות", "מחזור"] : ["סיבה", "שורות"];
  const rows = skipped.map((s) =>
    withAmounts ? [s.label, fmtInt(s.rows), fmtQty(s.qty), fmtMoney(s.revenue)] : [s.label, fmtInt(s.rows)],
  );
  return renderTable(headers, rows);
}

/**
 * report: { mode, generatedAt, stages: [...], refresh }
 * stage:  { name, title, lines: [[label, value]], skipped: [...], skippedWithAmounts, tables: [{title, headers, rows, note}], notes: [] }
 */
export function renderReport(report) {
  const out = [];
  const apply = report.mode === "apply";
  out.push("# דוח העברת ההיסטוריה מהמסד הישן");
  out.push("");
  out.push(`- מצב: ${apply ? "apply (נכתב למסד החדש; המספרים נקראו ממנו אחרי הכתיבה)" : "dry-run (לא נכתב דבר; המספרים הם מה שהיה נכתב)"}`);
  out.push(`- הופק: ${report.generatedAt}`);
  out.push(`- שלבים: ${report.stages.map((s) => s.name).join(", ")}`);
  out.push("- הדוח מכיל ספירות, סכומים ושמות מחסנים בלבד.");
  out.push("");
  for (const stage of report.stages) {
    out.push(`## ${stage.title} (\`${stage.name}\`)`);
    out.push("");
    out.push(renderTable(["מדד", "ערך"], stage.lines.map(([label, value]) => [label, String(value)])));
    out.push("");
    if (stage.skipped.length > 0) {
      out.push("**מה דולג ולמה**");
      out.push("");
      out.push(skippedTable(stage.skipped, stage.skippedWithAmounts === true));
      out.push("");
    }
    for (const t of stage.tables ?? []) {
      out.push(`**${t.title}**`);
      out.push("");
      if (t.note) {
        out.push(t.note);
        out.push("");
      }
      out.push(t.rows.length > 0 ? renderTable(t.headers, t.rows) : "(אין שורות)");
      out.push("");
    }
    for (const note of stage.notes ?? []) {
      out.push(`> ${note}`);
      out.push("");
    }
  }
  out.push("## ריענון mart");
  out.push("");
  if (!report.refresh) out.push(apply ? "לא נדרש: לא נכתבו מכירות בריצה הזו." : "לא רץ ב-dry-run.");
  else if (report.refresh.error) out.push(`⚠ הריענון נכשל: ${report.refresh.error}`);
  else {
    out.push(`\`mart.refresh_all('${report.refresh.since}')\`, קריאה אחת, אותה פונקציה שהצינור הלילי מריץ.`);
    out.push("");
    out.push(renderTable(["שלב", "שורות", "אלפיות שנייה"], report.refresh.steps.map((s) => [s.step, fmtInt(s.rows), fmtInt(s.ms)])));
  }
  out.push("");
  return out.join("\n");
}
