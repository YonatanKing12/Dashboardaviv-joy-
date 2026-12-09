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
};

/** הסדר כאן הוא סדר הניווט. */
export const MODULES: readonly ModuleDef[] = [
  { key: "dashboard", path: "/", label: "מצפן", roles: ["owner", "manager"] },
  { key: "warehouse", path: "/warehouse", label: "מחסנים", roles: ["owner", "manager", "buyer"] },
  { key: "procurement", path: "/procurement", label: "רכש", roles: ["owner", "buyer"] },
  { key: "finance", path: "/finance", label: "כספים", roles: ["owner"] },
  { key: "payroll", path: "/payroll", label: "שכר", roles: ["owner", "manager"] },
  { key: "cellcom", path: "/cellcom", label: "סלקום", roles: ["owner", "manager"] },
  { key: "receipts", path: "/receipts", label: "קליטות", roles: ["owner", "buyer"] },
  { key: "settings", path: "/settings", label: "הגדרות", roles: ["owner"] },
  { key: "portal", path: "/portal", label: "האזור שלי", roles: ["agent"] },
];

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
