/**
 * שמות דגמים: מפתח אחיד לדגם, כדי שמכירה מהטופס ושורה מקובץ המלאי יתחברו.
 *
 * הכללים, מהמערכת הישנה (lib/cellcom/normalize-model.ts) ומקובץ המיפוי 04 §3.10:
 * 1. המפתח בנוי משלושה חלקים: משפחה, נפח, צבע. למשל `iphone_17_promax_256_silver`.
 *    שם שחסר בו אחד מהשלושה אינו מזוהה (null).
 * 2. הטופס כותב "iPhone 17 Pro Max 256 — Silver"; קובץ קומקס כותב
 *    "iPhone17ProMax | 256GB | רשמי | כסוף". שניהם מגיעים לאותו מפתח.
 * 3. צבעים בעברית (קבצים ועסקאות ישנות) ובאנגלית (הטופס) ממופים לאותה מילה.
 *    צבע של שתי מילים נבדק לפני צבע של מילה אחת ("כחול עמוק" לפני "כחול").
 * 4. בסדרות Pro קומקס מקצר את שם הצבע: "כחול עמוק" נרשם "כחול", "כתום קוסמי" נרשם "כתום".
 *    בסדרות האלה יש גוון אחד מכל צבע, ולכן הזוגות מאוחדים.
 * 5. "אחר" בטופס אינו דגם: המכירה נשמרת בלי מפתח ואינה מפחיתה מלאי.
 * 6. כשהשמות בכל זאת לא נפגשים ("כסוף" מול "לבן"), הבעלים מגדיר כינוי בטבלת הכינויים:
 *    מפתח שלא קיים ברשימת הדגמים מופנה לדגם שכן קיים.
 *
 * שינוי מול הישן: שם המשפחה נגזר מהטקסט ולא מרשימה סגורה של דגמים, כדי שדגם חדש
 * לא ידרוש שינוי קוד (בישן, דגמים שלא היו ברשימה לא זוהו ולכן לא הפחיתו מלאי).
 */

export const OTHER_MODEL = "אחר";

const COLORS: Record<string, string> = {
  // עברית: קובצי קומקס ועסקאות ישנות
  שחור: "black",
  לבן: "white",
  ורוד: "pink",
  "כחול עמוק": "deepblue",
  "כחול ערפילי": "mistblue",
  "תכלת שמיים": "skyblue",
  תכלת: "skyblue",
  כחול: "blue",
  לבנדר: "lavender",
  מרווה: "sage",
  כסוף: "silver",
  כסף: "silver",
  זהב: "gold",
  "כתום קוסמי": "cosmicorange",
  כתום: "orange",
  סגול: "purple",
  ירוק: "green",
  אדום: "red",
  צהוב: "yellow",
  בורדו: "burgundy",
  קרחון: "glacier",
  // אנגלית: הטופס
  "cosmic orange": "cosmicorange",
  "deep blue": "deepblue",
  "mist blue": "mistblue",
  "sky blue": "skyblue",
  "space black": "spaceblack",
  "cloud white": "cloudwhite",
  "light gold": "lightgold",
  black: "black",
  white: "white",
  pink: "pink",
  blue: "blue",
  lavender: "lavender",
  sage: "sage",
  silver: "silver",
  gold: "gold",
  orange: "orange",
  purple: "purple",
  green: "green",
  red: "red",
  yellow: "yellow",
  burgundy: "burgundy",
  glacier: "glacier",
};
const COLOR_NAMES = Object.keys(COLORS).sort((a, b) => b.length - a.length);

const STANDALONE_CAPACITIES = new Set(["32", "64", "128", "256", "512"]);

/** מילים של קומקס שאינן חלק משם הדגם. */
const NOISE = /רשמי|מקביל|מחודש/g;

/** מפתח אחיד לשם דגם, או null כשהשם אינו מזוהה (כולל "אחר"). */
export function normalizeModelKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (s === "" || s === OTHER_MODEL || s === "other") return null;

  let color: string | null = null;
  for (const name of COLOR_NAMES) {
    const at = s.indexOf(name);
    if (at !== -1) {
      color = COLORS[name] ?? null;
      s = `${s.slice(0, at)} ${s.slice(at + name.length)}`;
      break;
    }
  }

  s = s.replace(/[|—–\-,/()]/g, " ").replace(NOISE, " ").replace(/מתקפל/g, " fold ");

  let capacity: string | null = null;
  const tb = s.match(/(?:^|[^0-9])(\d{1,2})\s*tb(?![a-z])/);
  const gb = s.match(/(?:^|[^0-9])(\d{2,4})\s*gb(?![a-z])/);
  if (tb?.[1]) {
    capacity = `${tb[1]}tb`;
    s = s.replace(/(\d{1,2})\s*tb(?![a-z])/, " ");
  } else if (gb?.[1]) {
    capacity = gb[1];
    s = s.replace(/(\d{2,4})\s*gb(?![a-z])/, " ");
  }

  // מפריד בין אותיות לספרות ("iphone17promax") ומאחד "pro max" למילה אחת.
  const tokens = s
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/pro\s*max/g, "promax")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  if (!capacity) {
    // נפח בלי "GB": המספר האחרון שהוא נפח מוכר ("iPhone 17 256").
    for (let i = tokens.length - 1; i >= 1; i--) {
      const token = tokens[i];
      if (token && STANDALONE_CAPACITIES.has(token)) {
        capacity = token;
        tokens.splice(i, 1);
        break;
      }
    }
  }

  const family = tokens.join("_");
  if (!family || !/^[a-z]/.test(family) || !capacity || !color) return null;

  let resolved = color;
  if (/_pro(max)?$/.test(family)) {
    if (color === "deepblue") resolved = "blue";
    else if (color === "cosmicorange") resolved = "orange";
  }
  return `${family}_${capacity}_${resolved}`;
}

function hashText(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/**
 * מפתח לכל טקסט, גם כזה שאינו מזוהה כדגם: המפתח האחיד אם יש, אחרת מפתח יציב שנגזר מהטקסט.
 * משמש ליצירת דגם חדש ברשימה ולכינוי של שם מקובץ המלאי. עומד באילוץ המפתח במסד.
 */
export function keyForText(raw: string): string {
  const normalized = normalizeModelKey(raw);
  if (normalized) return normalized;
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, " ");
  const ascii = cleaned
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join("_")
    .slice(0, 40);
  const prefix = ascii && /^[a-z0-9]/.test(ascii) ? ascii : "model";
  return `${prefix}_${hashText(cleaned)}`;
}

export type ModelMatch = {
  /** המפתח ברשימת הדגמים, או null כשאין התאמה. */
  modelKey: string | null;
  /** המפתח שלפיו אפשר להגדיר כינוי כשאין התאמה. */
  aliasKey: string;
  via: "direct" | "alias" | "none";
};

/** מתאים שם (מהטופס או מקובץ המלאי) לדגם ברשימה: ישירות, ואם לא אז דרך כינוי. */
export function matchModel(raw: string, catalogKeys: ReadonlySet<string>, aliases: ReadonlyMap<string, string>): ModelMatch {
  const aliasKey = keyForText(raw);
  if (catalogKeys.has(aliasKey)) return { modelKey: aliasKey, aliasKey, via: "direct" };
  const target = aliases.get(aliasKey);
  if (target && catalogKeys.has(target)) return { modelKey: target, aliasKey, via: "alias" };
  return { modelKey: null, aliasKey, via: "none" };
}

export type ModelOption = { key: string; label: string };
export type ModelGroup = { family: string; options: ModelOption[] };

/** שם המשפחה מתוך תווית: מה שלפני הנפח. "iPhone 17 Pro 256 — Silver" נותן "iPhone 17 Pro". */
export function familyOfLabel(label: string): string {
  const m = label.trim().match(/^(.*?\S)\s+(?:(?:32|64|128|256|512)\s*(?:gb)?|\d{1,2}\s*tb)(?=\s|$)/i);
  const family = m?.[1]?.trim();
  return family && /\p{L}/u.test(family) ? family : OTHER_MODEL;
}

/** מקבץ את הדגמים למשפחות לפי סדר ההופעה, כדי שהבחירה בטלפון לא תהיה רשימה אחת ארוכה. */
export function groupModels(models: readonly ModelOption[]): ModelGroup[] {
  const groups: ModelGroup[] = [];
  const byFamily = new Map<string, ModelGroup>();
  for (const model of models) {
    const family = familyOfLabel(model.label);
    let group = byFamily.get(family);
    if (!group) {
      group = { family, options: [] };
      byFamily.set(family, group);
      groups.push(group);
    }
    group.options.push(model);
  }
  return groups;
}

/** מה שנשאר מהתווית אחרי שם המשפחה: "256 — Silver". לשלב השני של הבחירה. */
export function variantOfLabel(label: string): string {
  const family = familyOfLabel(label);
  if (family === OTHER_MODEL) return label.trim();
  return label.trim().slice(family.length).trim();
}
