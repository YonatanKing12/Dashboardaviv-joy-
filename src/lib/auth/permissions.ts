/**
 * מפת ההרשאות: המקור היחיד לשאלה "איזה תפקיד רואה איזה מודול".
 *
 * הניווט (מה מוצג בתפריט) והשומרים (requireModule בכל עמוד) נגזרים שניהם
 * מהמפה הזאת, ולכן לא ייתכן קישור למסך שהתפקיד לא רשאי לפתוח.
 * כדי לשנות הרשאה משנים שורה אחת כאן. הקובץ טהור: בלי שרת ובלי React.
 *
 * זו שכבת הגנה 2 מתוך 3. RLS במסד היא שכבה 3 ולא תלויה בקובץ הזה.
 */
import type { Role } from "./roles";

export type ModuleKey =
  | "dashboard"
  | "warehouse"
  | "procurement"
  | "finance"
  | "payroll"
  | "cellcom"
  | "receipts"
  | "settings"
  | "portal";

export type ModuleDef = {
  key: ModuleKey;
  path: string;
  label: string;
  roles: readonly Role[];
  /**
   * המקום בניווט התחתון בטלפון: מספר נמוך מוצג קודם. בטלפון יש מקום לחמישה יעדים,
   * ומי שרואה יותר מקבל את ארבעת הראשונים לפי הדירוג הזה ואת השאר מאחורי "עוד".
   */
  phoneRank: number;
};

/** הסדר כאן הוא סדר הניווט בסרגל הצד במחשב. הסדר בטלפון נקבע ב-phoneRank. */
export const MODULES: readonly ModuleDef[] = [
  { key: "dashboard", path: "/", label: "מצפן", roles: ["owner", "manager"], phoneRank: 1 },
  { key: "warehouse", path: "/warehouse", label: "מחסנים", roles: ["owner", "manager", "buyer"], phoneRank: 6 },
  { key: "procurement", path: "/procurement", label: "רכש", roles: ["owner", "buyer"], phoneRank: 5 },
  { key: "finance", path: "/finance", label: "כספים", roles: ["owner"], phoneRank: 3 },
  { key: "payroll", path: "/payroll", label: "שכר", roles: ["owner", "manager"], phoneRank: 4 },
  { key: "cellcom", path: "/cellcom", label: "סלקום", roles: ["owner", "manager"], phoneRank: 7 },
  { key: "receipts", path: "/receipts", label: "קליטות", roles: ["owner", "buyer"], phoneRank: 2 },
  { key: "settings", path: "/settings", label: "הגדרות", roles: ["owner"], phoneRank: 8 },
  { key: "portal", path: "/portal", label: "האזור שלי", roles: ["agent"], phoneRank: 9 },
];

/** כמה יעדים נכנסים בניווט התחתון בטלפון (ARCHITECTURE סעיף 9). */
export const PHONE_NAV_SLOTS = 5;

export function getModule(key: ModuleKey): ModuleDef {
  const found = MODULES.find((m) => m.key === key);
  if (!found) throw new Error(`מודול לא מוכר: ${key}`);
  return found;
}

export function rolesFor(key: ModuleKey): readonly Role[] {
  return getModule(key).roles;
}

export function canAccess(role: Role, key: ModuleKey): boolean {
  return rolesFor(key).includes(role);
}

/** המודולים שהתפקיד רשאי לראות, בסדר הניווט. מזה נבנה התפריט. */
export function modulesFor(role: Role): ModuleDef[] {
  return MODULES.filter((m) => m.roles.includes(role));
}

/**
 * הניווט התחתון בטלפון לתפקיד: היעדים הגלויים, לפי phoneRank, ומה שנשאר מאחורי "עוד".
 * כשהכול נכנס אין "עוד". כשלא, המקום האחרון שמור לכפתור "עוד", והשאר בסדר הניווט הרגיל.
 */
export function phoneNavFor(role: Role): { visible: ModuleDef[]; more: ModuleDef[] } {
  const all = modulesFor(role);
  const ranked = [...all].sort((a, b) => a.phoneRank - b.phoneRank);
  if (ranked.length <= PHONE_NAV_SLOTS) return { visible: ranked, more: [] };
  const visible = ranked.slice(0, PHONE_NAV_SLOTS - 1);
  return { visible, more: all.filter((m) => !visible.includes(m)) };
}

/** המסך שאליו התפקיד מגיע אחרי כניסה. */
export function homePathFor(role: Role): string {
  const first = modulesFor(role)[0];
  if (!first) throw new Error(`לתפקיד ${role} אין אף מודול מורשה`);
  return first.path;
}

/** המודול שנתיב שייך אליו (כולל תתי-נתיבים), או null אם הנתיב אינו של מודול. */
export function moduleForPath(pathname: string): ModuleDef | null {
  let best: ModuleDef | null = null;
  for (const m of MODULES) {
    const matches = m.path === "/" ? pathname === "/" : pathname === m.path || pathname.startsWith(`${m.path}/`);
    if (matches && (!best || m.path.length > best.path.length)) best = m;
  }
  return best;
}

export function canAccessPath(role: Role, pathname: string): boolean {
  const found = moduleForPath(pathname);
  return found !== null && found.roles.includes(role);
}
