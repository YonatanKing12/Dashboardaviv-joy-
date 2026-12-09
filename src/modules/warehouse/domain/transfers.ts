/**
 * המלצת העברה: הפונקציה היחידה שמחליטה מה מעבירים, מאיפה ולאן
 * (ARCHITECTURE סעיף 7). המסך, הדוח השמור והייצוא קוראים רק לה.
 *
 * TypeScript טהור: בלי מסד, בלי React, בלי Next.
 *
 * ── הכללים, ומאיפה כל אחד בא ──────────────────────────────────────────────
 * "הישן" = lib/warehouse-analyzer/algorithms.ts במערכת הישנה (buildReport,
 * mmForSku, computeBalance, stockStyle) ו-constants.ts (PRIORITY).
 *
 *  1. מינימום ומקסימום לפריט במחסן: ההגדרה של הפריט אם יש, אחרת ברירת המחדל
 *     של המחסן. [הישן: mmForSku]
 *  2. מחסן שאין לו לא ברירת מחדל ולא הגדרה לפריט אינו משתתף באותו פריט:
 *     לא מקבל ולא נותן. [הסכמה: app.store_minmax_defaults, "מחסן בלי שורה
 *     אינו משתתף באיזון". בישן לכל מחסן הייתה ברירת מחדל קבועה בקוד.]
 *  3. מחסן שסווג "לא משתתף" (מעבדה, אונליין, סלקום, סגור, לא מסווג) מחוץ
 *     לחישוב לגמרי, גם אם יש לו מלאי וגם אם נשארה לו הגדרה. הסיווג מגיע
 *     מהמסד (core.stores.kind), לא מרשימה בקוד. [ARCHITECTURE 6.4]
 *  4. המחסן המרכזי שומר לעצמו רזרבה: המינימום שלו. רק מה שמעליה זמין
 *     לחלוקה. מחסן מרכזי בלי הגדרה: רזרבה 0. [הישן: merlogReserve = merlog.min]
 *  5. שלב א: כל סניף מקבל מהמרכז עד המינימום שלו, לפי סדר עדיפות קבוע.
 *     [הישן: Stage 1, סדר PRIORITY. כאן הסדר הוא core.stores.display_order.]
 *  6. שלב ב: מה שנשאר במרכז מעל הרזרבה מחולק באותו סדר עד המקסימום של כל
 *     סניף, גם לסניף שלא היה מתחת למינימום. [הישן: Stage 2]
 *  7. כשאין מספיק לכולם: לפי סדר העדיפות. הראשון מתמלא עד הסוף, זה שאצלו
 *     נגמר המלאי מקבל חלק, והבאים לא מקבלים. אין חלוקה יחסית. [הישן: הלולאה
 *     עוברת על PRIORITY ולוקחת min(need, remaining)]
 *  8. כמויות ביחידות שלמות, בלי עיגול לכפולות או לאריזות. [הישן: אין עיגול]
 *  9. שלב ג, חדש: סניף שנשאר מתחת למינימום אחרי שהמרכז התרוקן מקבל מסניף
 *     שיש לו עודף. עודף = מה שמעל המקסימום של הסניף הנותן, כך שהנותן לא יורד
 *     מתחת למקסימום שלו. ממלאים עד המינימום בלבד. הנותן עם העודף הגדול קודם.
 *     [הישן: stockStyle מגדיר "עודף" כמלאי מעל המקסימום; ההתאמה "העודף הגדול
 *     קודם" מ-computeBalance. בישן לא הייתה העברה בין סניפים במצב מינימום
 *     ומקסימום; זו הרחבה לפי ההנחיה, והפרטים שלה הם בחירה.]
 * 10. מלאי שלילי נחשב 0, ושבר יחידה מעוגל למטה. [בחירה. בישן מלאי שלילי
 *     הגדיל את החוסר מעבר למינימום, וזה נראה שגוי.]
 * 11. שורה אחת לכל פריט, מקור ויעד: שלב א ושלב ב מאותו מקור מתמזגים, ונשמר
 *     כמה מהכמות נדרש כדי להגיע למינימום. [הסכמה: מפתח ייחודי בשורות הדוח]
 *
 * ── מה מהישן לא עבר לכאן ─────────────────────────────────────────────────
 *  - "מצב איזון" (computeBalance): כשלא היה מחסן מרכזי בקובץ, הישן חילק את
 *    המלאי בין הסניפים לפי משקלות קבועים בקוד (5:3:3:1 לפי שם הסניף). זה שימש
 *    בעיקר את מחסני סלקום, שאינם משתתפים כאן. בלי מחסן מרכזי פועל רק שלב ג.
 *  - סף "דלג על פריט שיש ממנו במרכז פחות מ-X" (threshold). היה כבוי כברירת מחדל.
 */

export type StoreRole = "central" | "branch" | "excluded";

export type StoreKind =
  | "branch"
  | "backroom"
  | "online"
  | "lab"
  | "cellcom"
  | "staging"
  | "closed"
  | "unclassified";

/**
 * מסווג מחסן לפי מה שרשום עליו במסד.
 * מרכזי = המרלו"ג (staging). סניף = סניף מכירה או מחסן עורפי של סניף.
 * כל השאר, וכל מחסן לא פעיל, לא משתתפים.
 */
export function classifyStore(store: { kind: string; isActive: boolean }): StoreRole {
  if (!store.isActive) return "excluded";
  if (store.kind === "staging") return "central";
  if (store.kind === "branch" || store.kind === "backroom") return "branch";
  return "excluded";
}

export type TransferStore = {
  id: number;
  role: StoreRole;
  /** סדר העדיפות בחלוקה: המספר הנמוך מקבל ראשון. */
  order: number;
};

export type StockLevel = { productId: number; storeId: number; qty: number };
export type MinMax = { min: number; max: number };
export type ItemMinMax = MinMax & { productId: number; storeId: number };

export type TransferInput = {
  stores: TransferStore[];
  /** מלאי לפי פריט ומחסן. שורה חסרה = 0. */
  stock: StockLevel[];
  /** ברירת מחדל למחסן, לפי מזהה מחסן. */
  defaults: ReadonlyMap<number, MinMax>;
  /** הגדרות לפריט בודד. גוברות על ברירת המחדל. */
  overrides: ItemMinMax[];
};

export type Transfer = {
  productId: number;
  fromStoreId: number;
  toStoreId: number;
  qty: number;
  /** כמה מתוך הכמות נדרש כדי שהיעד יגיע למינימום. 0 = השלמה עד המקסימום בלבד. */
  toMinQty: number;
  source: "central" | "branch";
  /** מצב היעד לפני ההעברה, להצגה. */
  toStockBefore: number;
  toMin: number;
  toMax: number;
};

/** סניף שנשאר מתחת למינימום ואין מאיפה להשלים לו. */
export type Shortage = { productId: number; storeId: number; missing: number };

export type TransferResult = { transfers: Transfer[]; shortages: Shortage[] };

function wholeUnits(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function cleanMinMax(value: MinMax): MinMax {
  const min = wholeUnits(value.min);
  return { min, max: Math.max(min, wholeUnits(value.max)) };
}

function byOrder(a: TransferStore, b: TransferStore): number {
  return a.order - b.order || a.id - b.id;
}

export function recommendTransfers(input: TransferInput): TransferResult {
  const centrals = input.stores.filter((s) => s.role === "central").sort(byOrder);
  const branches = input.stores.filter((s) => s.role === "branch").sort(byOrder);

  const overrides = new Map<string, MinMax>();
  for (const o of input.overrides) overrides.set(`${o.productId}:${o.storeId}`, o);

  const settingsFor = (productId: number, storeId: number): MinMax | null => {
    const found = overrides.get(`${productId}:${storeId}`) ?? input.defaults.get(storeId);
    return found ? cleanMinMax(found) : null;
  };

  const stock = new Map<number, Map<number, number>>();
  for (const row of input.stock) {
    let perStore = stock.get(row.productId);
    if (!perStore) stock.set(row.productId, (perStore = new Map()));
    perStore.set(row.storeId, (perStore.get(row.storeId) ?? 0) + (Number.isFinite(row.qty) ? row.qty : 0));
  }

  const transfers: Transfer[] = [];
  const shortages: Shortage[] = [];

  for (const productId of [...stock.keys()].sort((a, b) => a - b)) {
    const perStore = stock.get(productId)!;
    const have = (storeId: number) => wholeUnits(perStore.get(storeId) ?? 0);

    const levels = branches.flatMap((store) => {
      const mm = settingsFor(productId, store.id);
      return mm ? [{ store, cur: have(store.id), min: mm.min, max: mm.max, incoming: 0, given: 0 }] : [];
    });
    if (levels.length === 0) continue;

    const sources = centrals.map((store) => ({
      store,
      available: Math.max(0, have(store.id) - (settingsFor(productId, store.id)?.min ?? 0)),
    }));

    const lines = new Map<string, Transfer>();
    const move = (
      fromStoreId: number,
      to: (typeof levels)[number],
      qty: number,
      source: Transfer["source"],
      fillsMin: boolean,
    ) => {
      const key = `${fromStoreId}:${to.store.id}`;
      let line = lines.get(key);
      if (!line) {
        line = {
          productId,
          fromStoreId,
          toStoreId: to.store.id,
          qty: 0,
          toMinQty: 0,
          source,
          toStockBefore: to.cur,
          toMin: to.min,
          toMax: to.max,
        };
        lines.set(key, line);
      }
      line.qty += qty;
      if (fillsMin) line.toMinQty += qty;
      to.incoming += qty;
    };

    const fromCentral = (to: (typeof levels)[number], upTo: number, fillsMin: boolean) => {
      for (const src of sources) {
        const need = upTo - (to.cur + to.incoming);
        if (need <= 0) return;
        const take = Math.min(need, src.available);
        if (take <= 0) continue;
        src.available -= take;
        move(src.store.id, to, take, "central", fillsMin);
      }
    };

    // שלב א: עד המינימום, לפי סדר העדיפות.
    for (const level of levels) fromCentral(level, level.min, true);
    // שלב ב: עד המקסימום, באותו סדר.
    for (const level of levels) fromCentral(level, level.max, false);

    // שלב ג: מי שעדיין מתחת למינימום מקבל מסניף שיש לו מעל המקסימום.
    for (const level of levels) {
      if (level.cur + level.incoming >= level.min) continue;
      const donors = levels
        .filter((d) => d !== level && d.cur - d.max - d.given > 0)
        .sort((a, b) => b.cur - b.max - b.given - (a.cur - a.max - a.given) || byOrder(a.store, b.store));
      for (const donor of donors) {
        const need = level.min - (level.cur + level.incoming);
        if (need <= 0) break;
        const take = Math.min(need, donor.cur - donor.max - donor.given);
        donor.given += take;
        move(donor.store.id, level, take, "branch", true);
      }
    }

    transfers.push(...lines.values());
    for (const level of levels) {
      const missing = level.min - (level.cur + level.incoming);
      if (missing > 0) shortages.push({ productId, storeId: level.store.id, missing });
    }
  }

  return { transfers, shortages };
}
