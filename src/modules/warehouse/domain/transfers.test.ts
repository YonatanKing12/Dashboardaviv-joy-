import { describe, expect, it } from "vitest";
import {
  classifyStore,
  recommendTransfers,
  type ItemMinMax,
  type MinMax,
  type StockLevel,
  type TransferStore,
} from "./transfers";

const CENTRAL = 9;
const A = 1;
const B = 2;
const C = 3;
const LAB = 7;

const STORES: TransferStore[] = [
  { id: CENTRAL, role: "central", order: 90 },
  { id: A, role: "branch", order: 10 },
  { id: B, role: "branch", order: 20 },
  { id: C, role: "branch", order: 30 },
  { id: LAB, role: "excluded", order: 40 },
];

function run(options: {
  stock: Array<[storeId: number, qty: number]>;
  defaults?: Array<[storeId: number, min: number, max: number]>;
  overrides?: ItemMinMax[];
  stores?: TransferStore[];
  productId?: number;
}) {
  const productId = options.productId ?? 100;
  const stock: StockLevel[] = options.stock.map(([storeId, qty]) => ({ productId, storeId, qty }));
  const defaults = new Map<number, MinMax>(
    (options.defaults ?? []).map(([storeId, min, max]) => [storeId, { min, max }]),
  );
  return recommendTransfers({
    stores: options.stores ?? STORES,
    stock,
    defaults,
    overrides: options.overrides ?? [],
  });
}

const pairs = (result: ReturnType<typeof run>) =>
  result.transfers.map((t) => [t.fromStoreId, t.toStoreId, t.qty] as const);

describe("recommendTransfers: השלמה מהמחסן המרכזי", () => {
  it("סניף מתחת למינימום מתמלא מהמרכז, ואם נשאר מלאי ממשיך עד המקסימום", () => {
    const result = run({
      stock: [
        [CENTRAL, 50],
        [A, 1],
      ],
      defaults: [[A, 5, 15]],
    });
    expect(result.transfers).toEqual([
      {
        productId: 100,
        fromStoreId: CENTRAL,
        toStoreId: A,
        qty: 14,
        toMinQty: 4,
        source: "central",
        toStockBefore: 1,
        toMin: 5,
        toMax: 15,
      },
    ]);
    expect(result.shortages).toEqual([]);
  });

  it("סניף שמעל המינימום ומתחת למקסימום מקבל השלמה עד המקסימום, בלי חלק דחוף", () => {
    const result = run({
      stock: [
        [CENTRAL, 50],
        [A, 8],
      ],
      defaults: [[A, 5, 15]],
    });
    expect(pairs(result)).toEqual([[CENTRAL, A, 7]]);
    expect(result.transfers[0]?.toMinQty).toBe(0);
  });

  it("סניף שכבר במקסימום או מעליו לא מקבל כלום", () => {
    const result = run({
      stock: [
        [CENTRAL, 50],
        [A, 15],
        [B, 30],
      ],
      defaults: [
        [A, 5, 15],
        [B, 2, 8],
      ],
    });
    expect(result.transfers).toEqual([]);
  });

  it("המרכז שומר לעצמו את המינימום שלו כרזרבה", () => {
    const result = run({
      stock: [
        [CENTRAL, 10],
        [A, 0],
      ],
      defaults: [
        [CENTRAL, 6, 30],
        [A, 5, 15],
      ],
    });
    expect(pairs(result)).toEqual([[CENTRAL, A, 4]]);
    expect(result.shortages).toEqual([{ productId: 100, storeId: A, missing: 1 }]);
  });

  it("מרכז שהמלאי שלו לא עולה על הרזרבה לא נותן כלום", () => {
    const result = run({
      stock: [
        [CENTRAL, 3],
        [A, 0],
      ],
      defaults: [
        [CENTRAL, 5, 30],
        [A, 2, 4],
      ],
    });
    expect(result.transfers).toEqual([]);
    expect(result.shortages).toEqual([{ productId: 100, storeId: A, missing: 2 }]);
  });

  it("קודם כולם עד המינימום, ורק אחר כך עד המקסימום", () => {
    // 10 במרכז. מינימום: A צריך 5, B צריך 2 (סך 7). נשארו 3, והם הולכים ל-A (הראשון בסדר).
    const result = run({
      stock: [[CENTRAL, 10]],
      defaults: [
        [A, 5, 15],
        [B, 2, 8],
      ],
    });
    expect(pairs(result)).toEqual([
      [CENTRAL, A, 8],
      [CENTRAL, B, 2],
    ]);
    expect(result.transfers.map((t) => t.toMinQty)).toEqual([5, 2]);
  });
});

describe("recommendTransfers: כשאין מספיק לכולם", () => {
  it("מחלק לפי סדר העדיפות: הראשון מלא, השני חלקי, השלישי כלום", () => {
    const result = run({
      stock: [[CENTRAL, 7]],
      defaults: [
        [A, 5, 10],
        [B, 5, 10],
        [C, 5, 10],
      ],
    });
    expect(pairs(result)).toEqual([
      [CENTRAL, A, 5],
      [CENTRAL, B, 2],
    ]);
    expect(result.shortages).toEqual([
      { productId: 100, storeId: B, missing: 3 },
      { productId: 100, storeId: C, missing: 5 },
    ]);
  });

  it("סדר העדיפות נקבע לפי order ולא לפי סדר הרשימה או המזהה", () => {
    const stores: TransferStore[] = [
      { id: A, role: "branch", order: 30 },
      { id: B, role: "branch", order: 10 },
      { id: CENTRAL, role: "central", order: 1 },
    ];
    const result = run({
      stores,
      stock: [[CENTRAL, 3]],
      defaults: [
        [A, 3, 3],
        [B, 3, 3],
      ],
    });
    expect(pairs(result)).toEqual([[CENTRAL, B, 3]]);
  });

  it("לא מעביר יותר ממה שיש: סך ההעברות מהמרכז לא עולה על המלאי הזמין", () => {
    const result = run({
      stock: [
        [CENTRAL, 11],
        [A, 2],
        [B, 0],
        [C, 1],
      ],
      defaults: [
        [CENTRAL, 1, 1],
        [A, 5, 15],
        [B, 2, 8],
        [C, 4, 6],
      ],
    });
    const fromCentral = result.transfers
      .filter((t) => t.fromStoreId === CENTRAL)
      .reduce((sum, t) => sum + t.qty, 0);
    expect(fromCentral).toBe(10);
  });
});

describe("recommendTransfers: השלמה מסניף עם עודף", () => {
  it("כשאין במרכז, סניף מתחת למינימום מקבל מסניף שמעל המקסימום, עד המינימום בלבד", () => {
    const result = run({
      stock: [
        [A, 0],
        [B, 20],
      ],
      defaults: [
        [A, 5, 15],
        [B, 2, 8],
      ],
    });
    expect(result.transfers).toEqual([
      {
        productId: 100,
        fromStoreId: B,
        toStoreId: A,
        qty: 5,
        toMinQty: 5,
        source: "branch",
        toStockBefore: 0,
        toMin: 5,
        toMax: 15,
      },
    ]);
  });

  it("הסניף הנותן לא יורד מתחת למקסימום שלו", () => {
    const result = run({
      stock: [
        [A, 0],
        [B, 10],
      ],
      defaults: [
        [A, 5, 15],
        [B, 2, 8],
      ],
    });
    expect(pairs(result)).toEqual([[B, A, 2]]);
    expect(result.shortages).toEqual([{ productId: 100, storeId: A, missing: 3 }]);
  });

  it("סניף שבין המינימום למקסימום אינו נותן", () => {
    const result = run({
      stock: [
        [A, 0],
        [B, 8],
      ],
      defaults: [
        [A, 5, 15],
        [B, 2, 8],
      ],
    });
    expect(result.transfers).toEqual([]);
  });

  it("המרכז קודם, והסניף משלים רק את מה שחסר", () => {
    const result = run({
      stock: [
        [CENTRAL, 2],
        [A, 0],
        [B, 20],
      ],
      defaults: [
        [A, 5, 15],
        [B, 2, 8],
      ],
    });
    expect(pairs(result)).toEqual([
      [CENTRAL, A, 2],
      [B, A, 3],
    ]);
  });

  it("לוקח קודם מהסניף עם העודף הגדול", () => {
    const result = run({
      stock: [
        [A, 0],
        [B, 10],
        [C, 30],
      ],
      defaults: [
        [A, 4, 10],
        [B, 2, 8],
        [C, 2, 8],
      ],
    });
    expect(pairs(result)).toEqual([[C, A, 4]]);
  });

  it("עודף של סניף אחד מתחלק בין כמה סניפים חסרים בלי להיספר פעמיים", () => {
    const result = run({
      stock: [
        [A, 0],
        [B, 0],
        [C, 11],
      ],
      defaults: [
        [A, 2, 5],
        [B, 2, 5],
        [C, 2, 8],
      ],
    });
    expect(pairs(result)).toEqual([
      [C, A, 2],
      [C, B, 1],
    ]);
  });

  it("לא ממלא סניף עד המקסימום על חשבון סניף אחר", () => {
    const result = run({
      stock: [
        [A, 6],
        [B, 20],
      ],
      defaults: [
        [A, 5, 15],
        [B, 2, 8],
      ],
    });
    expect(result.transfers).toEqual([]);
  });
});

describe("recommendTransfers: הגדרות", () => {
  it("פריט בלי הגדרה משלו משתמש בברירת המחדל של המחסן", () => {
    const result = run({
      stock: [[CENTRAL, 100]],
      defaults: [[A, 3, 6]],
    });
    expect(pairs(result)).toEqual([[CENTRAL, A, 6]]);
  });

  it("הגדרה לפריט גוברת על ברירת המחדל, ורק לאותו פריט", () => {
    const result = recommendTransfers({
      stores: STORES,
      stock: [
        { productId: 100, storeId: CENTRAL, qty: 100 },
        { productId: 200, storeId: CENTRAL, qty: 100 },
      ],
      defaults: new Map([[A, { min: 3, max: 6 }]]),
      overrides: [{ productId: 100, storeId: A, min: 1, max: 2 }],
    });
    expect(result.transfers.map((t) => [t.productId, t.qty])).toEqual([
      [100, 2],
      [200, 6],
    ]);
  });

  it("פריט בלי שום הגדרה, לא לפריט ולא למחסן: אין המלצה ואין חוסר", () => {
    const result = run({
      stock: [
        [CENTRAL, 100],
        [A, 0],
      ],
    });
    expect(result).toEqual({ transfers: [], shortages: [] });
  });

  it("מחסן בלי ברירת מחדל משתתף רק בפריט שיש לו בו הגדרה", () => {
    const result = recommendTransfers({
      stores: STORES,
      stock: [
        { productId: 100, storeId: CENTRAL, qty: 10 },
        { productId: 200, storeId: CENTRAL, qty: 10 },
      ],
      defaults: new Map(),
      overrides: [{ productId: 200, storeId: B, min: 1, max: 3 }],
    });
    expect(result.transfers.map((t) => [t.productId, t.toStoreId, t.qty])).toEqual([[200, B, 3]]);
  });

  it("מינימום 0 ומקסימום 0: לא מקבל, וכל מה שיש בו הוא עודף", () => {
    const result = run({
      stock: [
        [CENTRAL, 0],
        [A, 0],
        [B, 4],
      ],
      defaults: [
        [A, 3, 5],
        [B, 0, 0],
      ],
    });
    expect(pairs(result)).toEqual([[B, A, 3]]);
  });

  it("מקסימום קטן מהמינימום מטופל כאילו הוא שווה למינימום", () => {
    const result = run({
      stock: [[CENTRAL, 100]],
      defaults: [[A, 5, 2]],
    });
    expect(pairs(result)).toEqual([[CENTRAL, A, 5]]);
  });
});

describe("recommendTransfers: מחסנים שלא משתתפים", () => {
  it("מחסן שסווג לא משתתף לא מקבל, גם כשיש לו הגדרה והוא ריק", () => {
    const result = run({
      stock: [
        [CENTRAL, 100],
        [LAB, 0],
      ],
      defaults: [[LAB, 5, 10]],
    });
    expect(result).toEqual({ transfers: [], shortages: [] });
  });

  it("מחסן שסווג לא משתתף לא נותן, גם כשיש לו הרבה מלאי", () => {
    const result = run({
      stock: [
        [A, 0],
        [LAB, 500],
      ],
      defaults: [
        [A, 5, 10],
        [LAB, 0, 0],
      ],
    });
    expect(result.transfers).toEqual([]);
    expect(result.shortages).toEqual([{ productId: 100, storeId: A, missing: 5 }]);
  });

  it("מלאי במחסן שלא מופיע ברשימת המחסנים לא משפיע", () => {
    const result = run({
      stock: [
        [999, 50],
        [A, 0],
      ],
      defaults: [[A, 2, 4]],
    });
    expect(result.transfers).toEqual([]);
  });

  it("המרכז אף פעם אינו יעד", () => {
    const result = run({
      stock: [
        [CENTRAL, 0],
        [A, 50],
      ],
      defaults: [
        [CENTRAL, 10, 30],
        [A, 2, 8],
      ],
    });
    expect(result).toEqual({ transfers: [], shortages: [] });
  });
});

describe("recommendTransfers: נתונים לא נקיים", () => {
  it("מלאי שלילי נחשב 0, ולא מגדיל את החוסר מעבר למינימום", () => {
    const result = run({
      stock: [
        [CENTRAL, 100],
        [A, -3],
      ],
      defaults: [[A, 5, 5]],
    });
    expect(pairs(result)).toEqual([[CENTRAL, A, 5]]);
  });

  it("שבר יחידה מעוגל למטה, והכמויות תמיד שלמות", () => {
    const result = run({
      stock: [
        [CENTRAL, 3.9],
        [A, 1.5],
      ],
      defaults: [[A, 5, 5]],
    });
    expect(pairs(result)).toEqual([[CENTRAL, A, 3]]);
  });

  it("שתי שורות מלאי לאותו פריט ומחסן מסתכמות", () => {
    const result = recommendTransfers({
      stores: STORES,
      stock: [
        { productId: 100, storeId: CENTRAL, qty: 2 },
        { productId: 100, storeId: CENTRAL, qty: 3 },
      ],
      defaults: new Map([[A, { min: 5, max: 5 }]]),
      overrides: [],
    });
    expect(pairs(result)).toEqual([[CENTRAL, A, 5]]);
  });

  it("בלי מלאי בכלל: אין המלצות", () => {
    expect(run({ stock: [], defaults: [[A, 5, 10]] })).toEqual({ transfers: [], shortages: [] });
  });

  it("שורה אחת לכל פריט, מקור ויעד", () => {
    const result = run({
      stock: [[CENTRAL, 100]],
      defaults: [
        [A, 5, 15],
        [B, 2, 8],
      ],
    });
    const keys = result.transfers.map((t) => `${t.productId}:${t.fromStoreId}:${t.toStoreId}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("classifyStore", () => {
  it('מרלו"ג הוא המקור המרכזי; סניף ומחסן עורפי הם יעדים', () => {
    expect(classifyStore({ kind: "staging", isActive: true })).toBe("central");
    expect(classifyStore({ kind: "branch", isActive: true })).toBe("branch");
    expect(classifyStore({ kind: "backroom", isActive: true })).toBe("branch");
  });

  it("מעבדה, אונליין, סלקום, סגור ולא מסווג לא משתתפים", () => {
    for (const kind of ["lab", "online", "cellcom", "closed", "unclassified", "משהו חדש"]) {
      expect(classifyStore({ kind, isActive: true })).toBe("excluded");
    }
  });

  it("מחסן לא פעיל לא משתתף, מכל סוג", () => {
    expect(classifyStore({ kind: "staging", isActive: false })).toBe("excluded");
    expect(classifyStore({ kind: "branch", isActive: false })).toBe("excluded");
  });
});
