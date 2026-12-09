/**
 * סיווג סניפים ומחסנים. טבלה אחת (core.stores) מחליפה את הקבועים שהיו מפוזרים בקוד הישן.
 *
 * הכללים העסקיים, ומאיפה הם באים:
 * 1. מחסני סלקום, מעבדה ואונליין לא נספרים במלאי (ARCHITECTURE 6.4; legacy-mapping/07
 *    כללים 4, 5, 7: סלקום "מערכת נפרדת", המעבדה לא נכללת באיזון).
 * 2. מחסן חדש שהגיע מקומקס מקבל "לא סווג" ולא נספר עד שהבעלים מסווג אותו
 *    (DATA_MODEL סעיף 8, הנחה 2). לכן הוא ראשון ברשימה.
 * 3. מחסן עורפי אינו נקודת מכירה (legacy-mapping/07 כלל 6: מחסן אייסמול, אפס מכירות).
 * 4. מחסן סלקום או עורפי יכול להיות שייך לסניף אם (core.stores.parent_store_id).
 * 5. הסוגים עצמם: רשימת ה-CHECK על core.stores.kind (הגירה 0002).
 *
 * ניחושים של המודול, לאישור בעל המערכת:
 * - מחסן מעבר (staging, המרלו"ג בקוד הישן) לא נספר במלאי כברירת מחדל, אבל מותר לסמן אותו כנספר.
 * - מחסן סגור או לא מסווג לא יכול להיספר ולא יכול להיות נקודת מכירה.
 * - אונליין יכול להיות נקודת מכירה (יש בו מכירות), אבל לא נספר במלאי.
 */
import type { StoreKind } from "../types";

export type StoreKindInfo = {
  kind: StoreKind;
  label: string;
  /** מה הסיווג גורם, במשפט אחד למסך. */
  effect: string;
  /** ברירת המחדל של "נספר במלאי" כשבוחרים את הסוג. */
  countsByDefault: boolean;
  /** האם מותר בכלל לסמן "נספר במלאי". */
  mayCount: boolean;
  salesPointByDefault: boolean;
  maySellFrom: boolean;
  /** האם יש טעם לשייך לסניף אם. */
  mayHaveParent: boolean;
};

export const STORE_KINDS: readonly StoreKindInfo[] = [
  {
    kind: "branch",
    label: "סניף מכירה",
    effect: "נספר במלאי, מופיע בדוחות הסניפים, ומשתתף בהעברות בין סניפים.",
    countsByDefault: true,
    mayCount: true,
    salesPointByDefault: true,
    maySellFrom: true,
    mayHaveParent: false,
  },
  {
    kind: "backroom",
    label: "מחסן של סניף",
    effect: "נספר במלאי ומקבל סחורה בהעברות כמו סניף. לא מופיע בדוחות המכירה של הסניפים.",
    countsByDefault: true,
    mayCount: true,
    salesPointByDefault: false,
    maySellFrom: false,
    mayHaveParent: true,
  },
  {
    kind: "cellcom",
    label: "סלקום",
    effect: "לא נספר במלאי הרשת. המלאי שלו מנוהל במסך סלקום.",
    countsByDefault: false,
    mayCount: false,
    salesPointByDefault: false,
    maySellFrom: false,
    mayHaveParent: true,
  },
  {
    kind: "lab",
    label: "מעבדה",
    effect: "לא נספר במלאי ולא משתתף בהעברות.",
    countsByDefault: false,
    mayCount: false,
    salesPointByDefault: false,
    maySellFrom: true,
    mayHaveParent: false,
  },
  {
    kind: "online",
    label: "אונליין",
    effect: "לא נספר במלאי. המכירות שלו נכנסות למכירות הרשת.",
    countsByDefault: false,
    mayCount: false,
    salesPointByDefault: true,
    maySellFrom: true,
    mayHaveParent: false,
  },
  {
    kind: "staging",
    label: "מחסן מרכזי (מרלו\"ג)",
    effect: "המקור להעברות לסניפים במסך המחסנים. לא נספר במלאי אלא אם סימנת אחרת.",
    countsByDefault: false,
    mayCount: true,
    salesPointByDefault: false,
    maySellFrom: false,
    mayHaveParent: false,
  },
  {
    kind: "closed",
    label: "סגור",
    effect: "לא נספר ולא מופיע בדוחות. ההיסטוריה שלו נשמרת.",
    countsByDefault: false,
    mayCount: false,
    salesPointByDefault: false,
    maySellFrom: false,
    mayHaveParent: false,
  },
  {
    kind: "unclassified",
    label: "לא סווג",
    effect: "לא נספר בשום חישוב עד שתבחר לו סוג.",
    countsByDefault: false,
    mayCount: false,
    salesPointByDefault: false,
    maySellFrom: false,
    mayHaveParent: false,
  },
];

export function storeKindInfo(kind: StoreKind): StoreKindInfo {
  const found = STORE_KINDS.find((k) => k.kind === kind);
  if (!found) throw new Error(`סוג מחסן לא מוכר: ${kind}`);
  return found;
}

export function isStoreKind(value: unknown): value is StoreKind {
  return typeof value === "string" && STORE_KINDS.some((k) => k.kind === value);
}

export type StoreLike = {
  id: number;
  name: string;
  short_name: string | null;
  kind: StoreKind;
  counts_in_inventory: boolean;
  is_sales_point: boolean;
  parent_store_id: number | null;
  is_active: boolean;
  display_order: number;
};

/** השם שמציגים: שם התצוגה אם נקבע, אחרת השם מקומקס. */
export function storeLabel(store: { name: string; short_name: string | null }): string {
  return store.short_name?.trim() || store.name;
}

/** מחסן שמחכה לסיווג: פעיל ועוד לא נבחר לו סוג. */
export function needsClassification(store: StoreLike): boolean {
  return store.kind === "unclassified" && store.is_active;
}

/** מחכים לסיווג ראשונים, אחר כך פעילים לפי סדר התצוגה, לא פעילים בסוף. */
export function sortStores<T extends StoreLike>(stores: readonly T[]): T[] {
  return [...stores].sort(
    (a, b) =>
      Number(needsClassification(b)) - Number(needsClassification(a)) ||
      Number(b.is_active) - Number(a.is_active) ||
      a.display_order - b.display_order ||
      storeLabel(a).localeCompare(storeLabel(b), "he"),
  );
}

export type StoreDraft = {
  kind: StoreKind;
  countsInInventory: boolean;
  isSalesPoint: boolean;
  parentStoreId: number | null;
  shortName: string;
  isActive: boolean;
};

/** הערכים שמציעים כשבוחרים סוג. */
export function defaultsForKind(kind: StoreKind): Pick<StoreDraft, "countsInInventory" | "isSalesPoint"> {
  const info = storeKindInfo(kind);
  return { countsInInventory: info.countsByDefault, isSalesPoint: info.salesPointByDefault };
}

export type StoreCheck = { ok: true; draft: StoreDraft } | { ok: false; message: string };

export function checkStoreDraft(storeId: number, input: StoreDraft, stores: readonly StoreLike[]): StoreCheck {
  const info = storeKindInfo(input.kind);
  const shortName = input.shortName.trim().replace(/\s+/g, " ");
  if (shortName.length > 40) return { ok: false, message: "שם התצוגה ארוך מדי. עד 40 תווים." };
  if (input.countsInInventory && !info.mayCount) {
    return { ok: false, message: `מחסן מסוג "${info.label}" לא נספר במלאי. בחר סוג אחר או בטל את הסימון.` };
  }
  if (input.isSalesPoint && !info.maySellFrom) {
    return { ok: false, message: `מחסן מסוג "${info.label}" אינו נקודת מכירה. בחר סוג אחר או בטל את הסימון.` };
  }

  let parentStoreId = info.mayHaveParent ? input.parentStoreId : null;
  if (parentStoreId !== null) {
    if (parentStoreId === storeId) return { ok: false, message: "מחסן לא יכול להיות שייך לעצמו." };
    const parent = stores.find((s) => s.id === parentStoreId);
    if (!parent) return { ok: false, message: "הסניף שנבחר לא קיים. רענן את העמוד ובחר שוב." };
    if (parent.kind !== "branch") return { ok: false, message: "אפשר לשייך רק לסניף מכירה." };
  } else {
    parentStoreId = null;
  }

  return {
    ok: true,
    draft: { ...input, shortName, parentStoreId },
  };
}

/** הסניפים שאפשר לבחור כסניף אם של המחסן הזה. */
export function parentCandidates<T extends StoreLike>(storeId: number, stores: readonly T[]): T[] {
  return stores.filter((s) => s.kind === "branch" && s.is_active && s.id !== storeId);
}

/** משפט אחד שמסכם את מצב המחסן לרשימה. */
export function storeSummary(store: StoreLike): string {
  if (needsClassification(store)) return "מחכה לסיווג. לא נספר בינתיים.";
  if (!store.is_active) return "לא פעיל";
  const parts = [store.counts_in_inventory ? "נספר במלאי" : "לא נספר במלאי"];
  if (store.is_sales_point) parts.push("נקודת מכירה");
  return parts.join(", ");
}
