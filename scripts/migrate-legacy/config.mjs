/**
 * העברת ההיסטוריה: קריאת הפרמטרים ומשתני הסביבה. טהור, בלי מסד.
 * מחרוזות החיבור מגיעות רק ממשתני סביבה, ולעולם לא מודפסות.
 */

/** השלבים, בסדר התלות ביניהם. */
export const STAGES = ["stores", "employees", "products", "sales", "reported"];

export const DEFAULT_REPORT_PATH = "./legacy-migration-report.md";

export const USAGE = `העברת ההיסטוריה מהמסד הישן של Compass למסד החדש (חד-כיוונית; המסד הישן נקרא בלבד).

שימוש:
  node scripts/migrate-legacy/run.mjs [--dry-run | --apply] [--stage <שם>] [--report <קובץ>]

  --dry-run        ברירת המחדל. קורא, מחשב ומדפיס דוח השוואה. לא כותב דבר.
  --apply          כותב למסד החדש, מרענן את mart ומדפיס את הדוח מתוך מה שנכתב.
  --stage <שם>     שלב אחד בלבד: ${STAGES.join(", ")}. בלי הפרמטר רצים כולם, בסדר הזה.
  --report <קובץ>  לאן לכתוב את הדוח (ברירת מחדל ${DEFAULT_REPORT_PATH}).

משתני סביבה (חובה):
  LEGACY_DATABASE_URL    מחרוזת חיבור ישירה למסד הישן. נקרא בלבד.
  COMPASS_DATABASE_URL   מחרוזת חיבור ישירה למסד החדש.

המדריך המלא: docs/LEGACY_MIGRATION.md`;

/** מפרק את שורת הפקודה. זורק Error עם הודעה לקורא על פרמטר לא מוכר. */
export function parseArgs(argv) {
  const out = { mode: "dry-run", stages: [...STAGES], reportPath: DEFAULT_REPORT_PATH, help: false };
  let sawDry = false;
  let sawApply = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") out.help = true;
    else if (arg === "--dry-run") sawDry = true;
    else if (arg === "--apply") sawApply = true;
    else if (arg === "--stage" || arg === "--report") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) throw new Error(`חסר ערך אחרי ${arg}`);
      i += 1;
      if (arg === "--report") out.reportPath = value;
      else if (!STAGES.includes(value)) throw new Error(`שלב לא מוכר: ${value}. השלבים: ${STAGES.join(", ")}`);
      else out.stages = [value];
    } else throw new Error(`פרמטר לא מוכר: ${arg}`);
  }
  if (sawDry && sawApply) throw new Error("אי אפשר לבקש גם --dry-run וגם --apply");
  if (sawApply) out.mode = "apply";
  return out;
}

function parseUrl(value, name) {
  try {
    const url = new URL(value);
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") throw new Error("protocol");
    return url;
  } catch {
    throw new Error(`${name} אינו מחרוזת חיבור של Postgres (postgresql://...)`);
  }
}

/** היעד של מחרוזת חיבור, בלי משתמש וסיסמה: שרת, פורט ושם המסד. */
function targetOf(url) {
  const host = (url.hostname || url.searchParams.get("host") || "").toLowerCase();
  const port = url.port || url.searchParams.get("port") || "5432";
  return `${host}:${port}${decodeURIComponent(url.pathname)}`;
}

/**
 * מוודא ששתי מחרוזות החיבור קיימות ושונות. ההודעות לא כוללות את המחרוזות עצמן.
 * מחזיר { legacyUrl, compassUrl }.
 */
export function checkEnv(env) {
  const legacyUrl = (env.LEGACY_DATABASE_URL ?? "").trim();
  const compassUrl = (env.COMPASS_DATABASE_URL ?? "").trim();
  const missing = [];
  if (legacyUrl === "") missing.push("LEGACY_DATABASE_URL");
  if (compassUrl === "") missing.push("COMPASS_DATABASE_URL");
  if (missing.length > 0) throw new Error(`חסר משתנה סביבה: ${missing.join(", ")}`);
  const legacy = parseUrl(legacyUrl, "LEGACY_DATABASE_URL");
  const compass = parseUrl(compassUrl, "COMPASS_DATABASE_URL");
  if (legacyUrl === compassUrl || targetOf(legacy) === targetOf(compass)) {
    throw new Error("LEGACY_DATABASE_URL ו-COMPASS_DATABASE_URL מצביעים על אותו מסד. הכלי לא רץ.");
  }
  return { legacyUrl, compassUrl };
}

const LOCAL_HOSTS = new Set(["", "localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * הגדרות החיבור ל-pg. מול שרת מרוחק החיבור מוצפן תמיד; אם במחרוזת אין sslmode, ההצפנה
 * היא בלי אימות תעודה (כמו sslmode=require של psql). מי שרוצה אימות מלא מוסיף למחרוזת
 * sslmode=verify-full ו-sslrootcert.
 */
export function clientConfig(connectionString) {
  const url = new URL(connectionString);
  const config = { connectionString, application_name: "compass-legacy-migration" };
  const local =
    LOCAL_HOSTS.has(url.hostname.toLowerCase()) ||
    decodeURIComponent(url.hostname).startsWith("/") ||
    (url.searchParams.get("host") ?? "").startsWith("/");
  if (!local && !url.searchParams.has("sslmode") && !url.searchParams.has("ssl")) {
    config.ssl = { rejectUnauthorized: false };
  }
  return config;
}

/** מסיר מהודעת שגיאה כל דבר שמזהה את החיבור: המחרוזת, הסיסמה, המשתמש והשרת. */
export function redact(message, connectionStrings) {
  let out = String(message);
  for (const value of connectionStrings) {
    if (!value) continue;
    out = out.split(value).join("***");
    try {
      const url = new URL(value);
      for (const part of [url.password, decodeURIComponent(url.password), url.hostname, url.username]) {
        if (part && part.length >= 4) out = out.split(part).join("***");
      }
    } catch {
      // לא מחרוזת חיבור תקינה: אין מה לפרק.
    }
  }
  return out;
}
