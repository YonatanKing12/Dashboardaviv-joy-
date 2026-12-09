/**
 * תכנון הריצה: אילו קבצים למשוך, מתוך רשימת הקבצים שב-FTP ומה שכבר נחת ב-raw.
 * טהור, בלי FTP ובלי מסד.
 *
 * הכללים (כלל 22 ב-07_docs_knowledge.md; DASHBOARD_AUTO_SFTP_PLAN_V2 סעיף 3.3):
 *   - קומקס מוחק קובצי יום מה-FTP אחרי 3 עד 5 ימים. לכן ריצה רגילה לא מסתפקת בהיום:
 *     היא אוספת כל קובץ מתוארך שנמצא בשרת ועוד לא נחת, בלי קשר לגילו.
 *   - קומקס משכתב קובצי יום בדיעבד. לכן הימים האחרונים (היום ועוד lookbackDays
 *     אחורה) נבדקים שוב בכל ריצה, גם אם כבר נחתו.
 *   - בהשלמת טווח מפורש נמשכים כל הקבצים שבטווח, ורק הם.
 *   - יום שעבר ואין לו קובצי מכירות, לא בשרת ולא ב-raw, מדווח כחסר. היום עצמו לא
 *     נחשב חסר: ייתכן שקומקס עוד לא ייצא אותו.
 */
import { addDays, eachDate } from "./dates";
import type { LandedFile } from "./db/port";
import { FILE_KINDS, identifyFile, REQUIRED_DAILY_KINDS, type FileKind } from "./file-kinds";
import type { FtpFileInfo } from "./ftp/client";

export type DateRange = { from: string; to: string };

export type PlannedFile = { kind: FileKind; name: string; size: number; date: string | null };

export type WorkPlan = {
  /** הטווח שהריצה אחראית לו (נרשם ב-ingest_runs). */
  window: DateRange;
  masters: PlannedFile[];
  days: { date: string; files: PlannedFile[] }[];
  missing: { kind: FileKind; date: string }[];
  /** קבצים בשרת שאינם ברשימת הסוגים. לא נוגעים בהם. */
  ignored: number;
  /** קבצים חסומים (מידע אישי) שנמצאו בשרת ולא יורדו. */
  blocked: string[];
  /** קבצים מוכרים שהסוג שלהם עוד לא רשום ב-raw.file_kinds, ולכן לא נוחתים. */
  unregistered: string[];
};

export type PlanOptions = { today: string; range?: DateRange; lookbackDays: number };

export function landedKey(kind: FileKind, date: string): string {
  return `${kind}|${date}`;
}

/** הטווח שהריצה בודקת בכל מקרה: הטווח המפורש, או היום וכמה ימים אחורה. */
export function checkWindow(options: PlanOptions): DateRange {
  if (options.range) return options.range;
  return { from: addDays(options.today, -options.lookbackDays), to: options.today };
}

/** התאריך המוקדם ביותר שצריך לדעת עליו מה כבר נחת. */
export function earliestRelevantDate(listing: readonly FtpFileInfo[], options: PlanOptions): string {
  let earliest = checkWindow(options).from;
  if (options.range) return earliest;
  for (const file of listing) {
    const id = identifyFile(file.name);
    if (id?.date && id.def.registered && id.date < earliest) earliest = id.date;
  }
  return earliest;
}

const KIND_ORDER = new Map(FILE_KINDS.map((def, index) => [def.kind, index]));

export function planWork(
  listing: readonly FtpFileInfo[],
  landed: readonly LandedFile[],
  options: PlanOptions,
): WorkPlan {
  const window = checkWindow(options);
  const landedKeys = new Set(landed.map((f) => landedKey(f.kind, f.businessDate)));

  const masters: PlannedFile[] = [];
  const byDate = new Map<string, PlannedFile[]>();
  const onServer = new Set<string>();
  const blocked: string[] = [];
  const unregistered: string[] = [];
  let ignored = 0;

  for (const file of listing) {
    const id = identifyFile(file.name);
    if (!id) {
      ignored += 1;
      continue;
    }
    if (id.def.handling === "blocked") {
      blocked.push(file.name);
      continue;
    }
    if (!id.def.registered) {
      if (id.date === null || id.date <= options.today) unregistered.push(file.name);
      continue;
    }
    if (id.date === null) {
      masters.push({ kind: id.kind, name: file.name, size: file.size, date: null });
      continue;
    }
    if (id.date > options.today) continue; // תאריך עתידי: לא אמור לקרות, לא נוגעים
    onServer.add(landedKey(id.kind, id.date));

    const inWindow = id.date >= window.from && id.date <= window.to;
    const wanted = options.range ? inWindow : inWindow || !landedKeys.has(landedKey(id.kind, id.date));
    if (!wanted) continue;

    const planned: PlannedFile = { kind: id.kind, name: file.name, size: file.size, date: id.date };
    const list = byDate.get(id.date);
    if (list) list.push(planned);
    else byDate.set(id.date, [planned]);
  }

  const order = (a: PlannedFile, b: PlannedFile) => (KIND_ORDER.get(a.kind) ?? 0) - (KIND_ORDER.get(b.kind) ?? 0);
  masters.sort(order);
  const days = [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, files]) => ({ date, files: files.sort(order) }));

  const missing: { kind: FileKind; date: string }[] = [];
  const lastChecked = window.to < options.today ? window.to : addDays(options.today, -1);
  if (window.from <= lastChecked) {
    for (const date of eachDate(window.from, lastChecked)) {
      for (const kind of REQUIRED_DAILY_KINDS) {
        const key = landedKey(kind, date);
        if (!onServer.has(key) && !landedKeys.has(key)) missing.push({ kind, date });
      }
    }
  }

  return { window, masters, days, missing, ignored, blocked, unregistered: unregistered.sort() };
}
