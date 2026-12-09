/**
 * בדיקות לחישוב השכר.
 *
 * המקרים הועברו מ-lib/bonus/engine.test.ts של המערכת הישנה (המקרים, לא הקוד),
 * עם מספרים עגולים שהומצאו לבדיקה: אין כאן שם של עובד או סכום מהמערכת הישנה.
 * נוספו בדיקות לתקרות, ליחסיות לימים, לחודש בלי כללים ולהתאמות.
 */
import { describe, expect, it } from "vitest";
import {
  computePayroll,
  daysElapsedFor,
  daysInMonthOf,
  forecastFactor,
  reachedTier,
  rulesFor,
  sortTiers,
  summarize,
  tierBonus,
  type BonusRule,
  type PayrollBreakdown,
  type PayrollInput,
  type PeriodTerms,
} from "./payroll";

const PERIOD: PeriodTerms = { daysInMonth: 30, daysElapsed: 15, ratioYellow: 0.16, ratioRed: 0.18 };
const FULL: PeriodTerms = { ...PERIOD, daysElapsed: 30 };

function rule(partial: Partial<BonusRule> & Pick<BonusRule, "categoryKey" | "tiers">): BonusRule {
  return {
    payScope: "agent",
    storeId: null,
    label: partial.categoryKey,
    metricKey: partial.categoryKey,
    unit: "nis",
    payout: "fixed",
    minProfitPct: 0,
    sortOrder: 100,
    ...partial,
  };
}

const AGENT_RULES: BonusRule[] = [
  rule({
    categoryKey: "mazor",
    sortOrder: 10,
    tiers: [
      { threshold: 100_000, payout: 500 },
      { threshold: 200_000, payout: 1200 },
      { threshold: 300_000, payout: 2000 },
    ],
  }),
  rule({
    categoryKey: "aviz",
    payout: "percent",
    sortOrder: 20,
    tiers: [
      { threshold: 10_000, payout: 0.02 },
      { threshold: 20_000, payout: 0.04 },
    ],
  }),
  rule({
    categoryKey: "mgn_msck",
    unit: "units",
    sortOrder: 30,
    tiers: [
      { threshold: 20, payout: 300 },
      { threshold: 40, payout: 700 },
    ],
  }),
];

const MANAGER_RULES: BonusRule[] = [
  rule({
    payScope: "manager",
    storeId: 1,
    categoryKey: "mazor_brzl",
    sortOrder: 10,
    tiers: [
      { threshold: 400_000, payout: 2000 },
      { threshold: 600_000, payout: 4000 },
    ],
  }),
  rule({
    payScope: "manager",
    storeId: 1,
    categoryKey: "mgn_msck",
    unit: "units",
    sortOrder: 20,
    tiers: [{ threshold: 300, payout: 1000 }],
  }),
];

function agent(overrides: Partial<PayrollInput> = {}): PayrollInput {
  return {
    payScope: "agent",
    storeId: 1,
    period: PERIOD,
    rates: { hourlyRate: 40, baseAmount: null, capAmount: null },
    rules: AGENT_RULES,
    metrics: {},
    personal: { hourlyRate: null, fixedBase: null },
    adjustments: [],
    ...overrides,
  };
}

function manager(overrides: Partial<PayrollInput> = {}): PayrollInput {
  return {
    payScope: "manager",
    storeId: 1,
    period: PERIOD,
    rates: { hourlyRate: null, baseAmount: 6000, capAmount: 20_000 },
    rules: MANAGER_RULES,
    metrics: {},
    personal: { hourlyRate: null, fixedBase: null },
    adjustments: [],
    ...overrides,
  };
}

function ok(input: PayrollInput): PayrollBreakdown {
  const result = computePayroll(input);
  if (!result.ok) throw new Error(`ציפינו לחישוב, קיבלנו שגיאה: ${result.message}`);
  return result;
}

function component(result: PayrollBreakdown, key: string) {
  const found = result.components.find((c) => c.categoryKey === key);
  if (!found) throw new Error(`אין רכיב ${key}`);
  return found;
}

describe("מדרגות (מהבדיקות הישנות של tier)", () => {
  const tiers = [
    { threshold: 100, payout: 10 },
    { threshold: 200, payout: 20 },
  ];

  it("מתחת לכל הספים: אין בונוס", () => {
    expect(tierBonus(50, tiers, "fixed")).toBe(0);
    expect(reachedTier(50, tiers)).toBeNull();
  });

  it("מחזיר את המדרגה הגבוהה ביותר שהושגה, לא סכום מדרגות", () => {
    expect(tierBonus(150, tiers, "fixed")).toBe(10);
    expect(tierBonus(250, tiers, "fixed")).toBe(20);
  });

  it("סף מדויק נחשב שהושג", () => {
    expect(tierBonus(100, [{ threshold: 100, payout: 10 }], "fixed")).toBe(10);
  });

  it("מדרגות שהגיעו לא ממוינות נותנות אותה תוצאה", () => {
    const shuffled = [tiers[1]!, tiers[0]!];
    expect(tierBonus(150, shuffled, "fixed")).toBe(10);
    expect(tierBonus(250, shuffled, "fixed")).toBe(20);
  });

  it("מדרגה עם סף אפס או שלילי נזרקת", () => {
    expect(sortTiers([{ threshold: 0, payout: 99 }, { threshold: -5, payout: 99 }, ...tiers])).toEqual(tiers);
  });
});

describe("קטגוריית אחוז (מהבדיקות הישנות של tierPct)", () => {
  it("השיעור חל על כל הסכום, מעוגל לשקל", () => {
    expect(tierBonus(1000, [{ threshold: 500, payout: 0.05 }], "percent")).toBe(50);
    expect(tierBonus(25_000, AGENT_RULES[1]!.tiers, "percent")).toBe(1000);
    expect(tierBonus(12_345, AGENT_RULES[1]!.tiers, "percent")).toBe(247); // 246.9
  });

  it("בלי מדרגה: אין בונוס", () => {
    expect(tierBonus(100, [{ threshold: 500, payout: 0.05 }], "percent")).toBe(0);
  });
});

describe("צפי לסוף החודש (מהבדיקות הישנות של forecast)", () => {
  it("ליניארי לפי ימי לוח", () => {
    expect(160 * forecastFactor({ daysInMonth: 30, daysElapsed: 16 })).toBe(300);
    expect(forecastFactor(PERIOD)).toBe(2);
  });

  it("כשעוד לא עבר יום, הצפי שווה לערך בפועל (לפי הפורטל; המנוע הישן החזיר 0)", () => {
    expect(forecastFactor({ daysInMonth: 30, daysElapsed: 0 })).toBe(1);
  });

  it("חודש שהסתיים, או ימים מעבר לחודש: בלי הכפלה", () => {
    expect(forecastFactor({ daysInMonth: 30, daysElapsed: 30 })).toBe(1);
    expect(forecastFactor({ daysInMonth: 30, daysElapsed: 45 })).toBe(1);
  });
});

describe("סוכן", () => {
  it("בפועל ובצפי: כל קטגוריה לפי המדרגה שלה", () => {
    const r = ok(agent({ metrics: { mazor: 120_000, aviz: 12_000, mgn_msck: 10, h100: 80 } }));

    const mazor = component(r, "mazor");
    expect(mazor.amount).toBe(500); // 120,000 עברו את 100,000
    expect(mazor.forecastValue).toBe(240_000);
    expect(mazor.forecastAmount).toBe(1200); // 240,000 עברו את 200,000

    const aviz = component(r, "aviz");
    expect(aviz.amount).toBe(240); // 12,000 × 2%
    expect(aviz.forecastAmount).toBe(960); // 24,000 × 4%

    const mgn = component(r, "mgn_msck");
    expect(mgn.amount).toBe(0); // 10 מתחת ל-20
    expect(mgn.forecastAmount).toBe(300); // 20 בדיוק על הסף

    expect(r.bonusTotal).toBe(740);
    expect(r.forecast.bonusTotal).toBe(2460);
  });

  it("בסיס שעתי: 100%, 125% ו-150%, מעוגל לשקל", () => {
    const r = ok(agent({ metrics: { h100: 80.5, h125: 6, h150: 2 } }));
    // 80.5×40 + 6×40×1.25 + 2×40×1.5 = 3220 + 300 + 120
    expect(r.base.amount).toBe(3640);
    expect(r.base.kind).toBe("hourly");
    expect(r.base.forecast).toBe(7280);

    const odd = ok(agent({ rates: { hourlyRate: 35.5, baseAmount: null, capAmount: null }, metrics: { h100: 83.35 } }));
    expect(odd.base.amount).toBe(2959); // 2958.925
  });

  it("תעריף אישי גובר על תעריף התקופה", () => {
    const r = ok(agent({ personal: { hourlyRate: 50, fixedBase: null }, metrics: { h100: 10 } }));
    expect(r.base.amount).toBe(500);
    expect(r.base.hourlyRate).toBe(50);
  });

  it("בסיס חודשי קבוע מחליף את השעתי ואינו מוכפל בימים", () => {
    const r = ok(agent({ personal: { hourlyRate: null, fixedBase: 6500 }, metrics: { h100: 100 } }));
    expect(r.base.kind).toBe("fixed");
    expect(r.base.amount).toBe(6500);
    expect(r.base.forecast).toBe(6500);
  });

  it("בונוס ישיר מתווסף כמו שהוא, ובצפי מוכפל ביחס הימים", () => {
    const r = ok(agent({ metrics: { h100: 10, b_direct: 300 } }));
    expect(r.directBonus).toBe(300);
    expect(r.forecast.directBonus).toBe(600);
    expect(r.subtotal).toBe(400 + 0 + 300);
  });

  it("מה חסר למדרגה הבאה", () => {
    const r = ok(agent({ metrics: { mazor: 120_000, aviz: 15_000, mgn_msck: 45 } }));
    const mazor = component(r, "mazor");
    expect(mazor.next).toEqual({
      threshold: 200_000,
      gap: 80_000,
      extraBonus: 700,
      perDayNeeded: 80_000 / 15,
      onTrack: true,
    });
    // אחוז: הבונוס בסף הבא הוא הסף כפול השיעור שלו.
    expect(component(r, "aviz").next?.extraBonus).toBe(20_000 * 0.04 - 15_000 * 0.02);
    // המדרגה האחרונה הושגה: אין "הבאה".
    expect(component(r, "mgn_msck").next).toBeNull();
  });

  it("בסוף החודש אין קצב יומי נדרש", () => {
    const r = ok(agent({ period: FULL, metrics: { mazor: 120_000 } }));
    expect(component(r, "mazor").next?.perDayNeeded).toBeNull();
  });
});

describe("כלל סניפי מול כלל כללי", () => {
  const withOverride: BonusRule[] = [
    ...AGENT_RULES,
    rule({ categoryKey: "mazor", storeId: 2, sortOrder: 10, tiers: [{ threshold: 50_000, payout: 400 }] }),
  ];

  it("סוכן בסניף עם כלל משלו מקבל אותו; שאר הקטגוריות נשארות כלליות", () => {
    const r = ok(agent({ storeId: 2, rules: withOverride, metrics: { mazor: 60_000, aviz: 12_000 } }));
    expect(component(r, "mazor").amount).toBe(400);
    expect(component(r, "aviz").amount).toBe(240);
    expect(r.components).toHaveLength(3);
  });

  it("סוכן בסניף אחר נשאר עם הכלל הכללי", () => {
    const r = ok(agent({ storeId: 1, rules: withOverride, metrics: { mazor: 60_000 } }));
    expect(component(r, "mazor").amount).toBe(0);
  });

  it("כללי מנהל של סניף אחר, וכללי סוכנים, לא חלים על מנהל", () => {
    const all = [...AGENT_RULES, ...MANAGER_RULES];
    expect(rulesFor(all, "manager", 1).map((r) => r.categoryKey)).toEqual(["mazor_brzl", "mgn_msck"]);
    expect(rulesFor(all, "manager", 2)).toEqual([]);
    expect(rulesFor(all, "agent", 1).every((r) => r.payScope === "agent")).toBe(true);
  });
});

describe("מנהל (מהבדיקות הישנות של computeBranchBonus)", () => {
  it("קטגוריה בשקלים וקטגוריה ביחידות, מול מדדי הסניף", () => {
    const r = ok(manager({ metrics: { mazor_brzl: 250_000, mgn_msck: 160 } }));
    expect(component(r, "mazor_brzl").forecastAmount).toBe(2000); // צפי 500,000
    expect(component(r, "mgn_msck").forecastAmount).toBe(1000); // צפי 320
    expect(component(r, "mazor_brzl").amount).toBe(0); // בפועל עוד לא
    expect(r.base.amount).toBe(6000);
    expect(r.forecast.total).toBe(9000);
  });

  it("מדד חסר: בונוס 0, והרכיב מסומן כחסר נתון ולא כאפס", () => {
    const r = ok(manager({ metrics: { mazor_brzl: 250_000 } }));
    const mgn = component(r, "mgn_msck");
    expect(mgn.value).toBeNull();
    expect(mgn.amount).toBe(0);
    expect(r.warnings.join(" ")).toContain("mgn_msck");
  });

  it("בסיס קבוע אישי גובר על בסיס המנהלים של התקופה", () => {
    const r = ok(manager({ personal: { hourlyRate: null, fixedBase: 7000 } }));
    expect(r.base.amount).toBe(7000);
  });
});

describe("שער רווחיות", () => {
  const gated = MANAGER_RULES.map((r) => (r.categoryKey === "mazor_brzl" ? { ...r, minProfitPct: 0.11 } : r));
  const metrics = { mazor_brzl: 700_000, mgn_msck: 400, mazor: 1_000_000 };

  it("רווחיות מעל השער: הבונוס משולם", () => {
    const r = ok(manager({ period: FULL, rules: gated, metrics: { ...metrics, profit: 110_000 } }));
    expect(component(r, "mazor_brzl").amount).toBe(4000);
    expect(component(r, "mazor_brzl").blockedByGate).toBe(false);
  });

  it("רווחיות מתחת לשער: הבונוס של הכלל הזה 0, השאר לא נפגעים", () => {
    const r = ok(manager({ period: FULL, rules: gated, metrics: { ...metrics, profit: 100_000 } }));
    expect(component(r, "mazor_brzl").amount).toBe(0);
    expect(component(r, "mazor_brzl").blockedByGate).toBe(true);
    expect(component(r, "mgn_msck").amount).toBe(1000);
  });

  it("שער מוגדר ואין נתון רווח: לא משלמים ומסבירים למה", () => {
    const r = ok(manager({ period: FULL, rules: gated, metrics: { mazor_brzl: 700_000 } }));
    expect(component(r, "mazor_brzl").amount).toBe(0);
    expect(component(r, "mazor_brzl").explain).toContain("אין נתון רווח");
  });

  it("שער 0: אין תנאי, גם בלי נתון רווח", () => {
    const r = ok(manager({ period: FULL, metrics: { mazor_brzl: 700_000 } }));
    expect(component(r, "mazor_brzl").amount).toBe(4000);
  });
});

describe("תקרות (כולל רגרסיית התקרות מהבדיקות הישנות)", () => {
  const huge = { mazor_brzl: 100_000_000, mgn_msck: 100_000, b_direct: 50_000 };

  it("תקרת מנהל חלה על הסכום לתשלום, לא רק על הצפי", () => {
    const r = ok(manager({ period: FULL, metrics: huge }));
    expect(r.subtotal).toBe(6000 + 5000 + 50_000);
    expect(r.cap).toEqual({ amount: 20_000, applied: true, reducedBy: 41_000, checked: 61_000 });
    expect(r.total).toBe(20_000);
    expect(r.forecast.total).toBe(20_000);
  });

  it("תקרה שונה נותנת סכום שונה: הערך בא מהקלט ולא מקבוע", () => {
    const at18 = ok(manager({ period: FULL, metrics: huge, rates: { hourlyRate: null, baseAmount: 6000, capAmount: 18_000 } }));
    const at22 = ok(manager({ period: FULL, metrics: huge, rates: { hourlyRate: null, baseAmount: 6000, capAmount: 22_000 } }));
    expect(at18.total).toBe(18_000);
    expect(at22.total).toBe(22_000);
  });

  it("בלי תקרה במסד: אין תקרה", () => {
    const r = ok(manager({ period: FULL, metrics: huge, rates: { hourlyRate: null, baseAmount: 6000, capAmount: null } }));
    expect(r.cap.applied).toBe(false);
    expect(r.total).toBe(61_000);
  });

  it("תקרה 0 או שלילית נחשבת כאין תקרה", () => {
    for (const capAmount of [0, -100]) {
      const r = ok(manager({ period: FULL, metrics: huge, rates: { hourlyRate: null, baseAmount: 6000, capAmount } }));
      expect(r.cap.amount).toBeNull();
      expect(r.total).toBe(61_000);
    }
  });

  it("חודש חלש נשאר מתחת לתקרה: בסיס בלבד", () => {
    const r = ok(manager({ period: FULL, metrics: { mazor_brzl: 0, mgn_msck: 0 } }));
    expect(r.total).toBe(6000);
    expect(r.cap.applied).toBe(false);
  });

  it("תקרת סוכן: בסיס, בונוסים ובונוס ישיר יחד", () => {
    const input = agent({
      period: FULL,
      rates: { hourlyRate: 40, baseAmount: null, capAmount: 23_000 },
      metrics: { h100: 200, mazor: 400_000, aviz: 500_000, b_direct: 4000 },
    });
    const r = ok(input);
    expect(r.subtotal).toBe(8000 + 2000 + 20_000 + 4000);
    expect(r.total).toBe(23_000);

    const lower = ok({ ...input, rates: { hourlyRate: 40, baseAmount: null, capAmount: 22_000 } });
    expect(lower.total).toBe(22_000);
  });

  it("סכום ששווה בדיוק לתקרה אינו נחשב שנחתך", () => {
    const r = ok(
      agent({ period: FULL, rates: { hourlyRate: 40, baseAmount: null, capAmount: 4000 }, metrics: { h100: 100 } }),
    );
    expect(r.total).toBe(4000);
    expect(r.cap.applied).toBe(false);
  });

  it("באמצע החודש הצפי יכול להיחתך גם כשהסכום בפועל עוד לא", () => {
    const r = ok(
      agent({
        rates: { hourlyRate: 40, baseAmount: null, capAmount: 10_000 },
        metrics: { h100: 150, mazor: 160_000 },
      }),
    );
    expect(r.total).toBe(6000 + 500);
    expect(r.cap.applied).toBe(false);
    expect(r.forecast.capApplied).toBe(true);
    expect(r.forecast.total).toBe(10_000);
  });
});

describe("התאמות ידניות", () => {
  it("תוספות מתווספות וקנסות מופחתים", () => {
    const r = ok(
      agent({
        period: FULL,
        metrics: { h100: 100 },
        adjustments: [
          { kind: "travel", amount: 250.5, note: "חופשי חודשי" },
          { kind: "food", amount: 100, note: null },
          { kind: "fine", amount: 80, note: "איחור" },
        ],
      }),
    );
    expect(r.additions).toBe(350.5);
    expect(r.fines).toBe(80);
    expect(r.total).toBe(4000 + 350.5 - 80);
  });

  it("תוספות בתוך התקרה, וקנס יורד אחריה", () => {
    const r = ok(
      agent({
        period: FULL,
        rates: { hourlyRate: 40, baseAmount: null, capAmount: 3000 },
        metrics: { h100: 100 },
        adjustments: [
          { kind: "recreation", amount: 400, note: null },
          { kind: "fine", amount: 50, note: null },
        ],
      }),
    );
    expect(r.subtotal).toBe(4000);
    expect(r.cap).toEqual({ amount: 3000, applied: true, reducedBy: 1400, checked: 4400 });
    expect(r.total).toBe(3000 - 50);
    expect(r.forecast.total).toBe(3000 - 50);
  });

  it("עובד מתחת לתקרה שהתוספות מעלות אותו מעליה: נחתך לתקרה", () => {
    const r = ok(
      agent({
        period: FULL,
        rates: { hourlyRate: 40, baseAmount: null, capAmount: 4200 },
        metrics: { h100: 100 },
        adjustments: [
          { kind: "travel", amount: 250.5, note: null },
          { kind: "food", amount: 100, note: null },
        ],
      }),
    );
    expect(r.subtotal).toBe(4000);
    expect(r.additions).toBe(350.5);
    expect(r.cap).toEqual({ amount: 4200, applied: true, reducedBy: 150.5, checked: 4350.5 });
    expect(r.total).toBe(4200);
    expect(r.forecast.capApplied).toBe(true);
    expect(r.forecast.total).toBe(4200);
  });

  it("תוספות שמביאות בדיוק לתקרה, או נשארות מתחתיה: משולמות במלואן", () => {
    const base = { period: FULL, metrics: { h100: 100 }, adjustments: [{ kind: "travel" as const, amount: 200, note: null }] };
    const exact = ok(agent({ ...base, rates: { hourlyRate: 40, baseAmount: null, capAmount: 4200 } }));
    expect(exact.cap.applied).toBe(false);
    expect(exact.cap.reducedBy).toBe(0);
    expect(exact.total).toBe(4200);
    const below = ok(agent({ ...base, rates: { hourlyRate: 40, baseAmount: null, capAmount: 5000 } }));
    expect(below.cap.applied).toBe(false);
    expect(below.total).toBe(4200);
  });

  it("קנס מקטין גם סכום שנחתך לתקרה", () => {
    const capped = { period: FULL, rates: { hourlyRate: 40, baseAmount: null, capAmount: 3000 }, metrics: { h100: 100 } };
    const without = ok(agent(capped));
    const withFine = ok(agent({ ...capped, adjustments: [{ kind: "fine", amount: 120.5, note: null }] }));
    expect(without.total).toBe(3000);
    expect(withFine.cap).toEqual(without.cap);
    expect(withFine.total).toBe(3000 - 120.5);
  });

  it("בלי תקרה: תוספות וקנסות כמו קודם", () => {
    const r = ok(
      agent({
        period: FULL,
        metrics: { h100: 100 },
        adjustments: [
          { kind: "other", amount: 10_000, note: null },
          { kind: "fine", amount: 80, note: null },
        ],
      }),
    );
    expect(r.cap).toEqual({ amount: null, applied: false, reducedBy: 0, checked: 14_000 });
    expect(r.total).toBe(4000 + 10_000 - 80);
  });

  it("באמצע החודש התוספות נכנסות גם לתקרת הצפי", () => {
    const r = ok(
      agent({
        rates: { hourlyRate: 40, baseAmount: null, capAmount: 8300 },
        metrics: { h100: 100 },
        adjustments: [
          { kind: "food", amount: 500, note: null },
          { kind: "fine", amount: 100, note: null },
        ],
      }),
    );
    // בפועל 4,000 + 500 = 4,500, מתחת לתקרה. צפי 8,000 + 500 = 8,500, מעל 8,300.
    expect(r.cap.applied).toBe(false);
    expect(r.total).toBe(4500 - 100);
    expect(r.forecast.capApplied).toBe(true);
    expect(r.forecast.total).toBe(8300 - 100);
  });

  it("יחס השכר לרווח לא מושפע מתוספות ומקנסות", () => {
    const base = { metrics: { h100: 100, profit: 50_000 }, period: { ...PERIOD, ratioYellow: 0.1, ratioRed: 0.2 } };
    const plain = ok(agent(base));
    const adjusted = ok(
      agent({
        ...base,
        adjustments: [
          { kind: "other", amount: 3000, note: null },
          { kind: "fine", amount: 700, note: null },
        ],
      }),
    );
    expect(plain.profitRatio).not.toBeNull();
    expect(adjusted.profitRatio).toEqual(plain.profitRatio);
  });

  it("קנס גדול מהשכר נותן סכום שלילי ולא נבלע", () => {
    const r = ok(agent({ period: FULL, metrics: { h100: 1 }, adjustments: [{ kind: "fine", amount: 100, note: null }] }));
    expect(r.total).toBe(-60);
  });

  it("התאמה בסכום לא חיובי לא נספרת", () => {
    const r = ok(agent({ period: FULL, metrics: { h100: 10 }, adjustments: [{ kind: "other", amount: -500, note: null }] }));
    expect(r.additions).toBe(0);
    expect(r.total).toBe(400);
  });
});

describe("יחס שכר לרווח (מהבדיקות הישנות של הדגל)", () => {
  // חודש מלא, בסיס קבוע בלבד: הצפי שווה לבסיס, והיחס הוא בסיס חלקי רווח.
  function ratioFor(base: number, profit: number | null) {
    return ok(
      agent({
        period: FULL,
        personal: { hourlyRate: null, fixedBase: base },
        metrics: profit === null ? {} : { profit },
      }),
    ).profitRatio;
  }

  it("מתחת לסף הצהוב: תקין", () => {
    expect(ratioFor(6500, 100_000)).toEqual({ ratio: 0.065, level: "ok" });
  });

  it("בדיוק על הסף הצהוב: עדיין תקין", () => {
    expect(ratioFor(1600, 10_000)?.level).toBe("ok");
  });

  it("בין הספים: אזהרה", () => {
    expect(ratioFor(1700, 10_000)?.level).toBe("warn");
  });

  it("מעל הסף האדום: התראה", () => {
    expect(ratioFor(2000, 10_000)?.level).toBe("alert");
  });

  it("רווח אפס או חסר: אין יחס, ולא 'תקין'", () => {
    expect(ratioFor(8500, 0)).toBeNull();
    expect(ratioFor(8500, null)).toBeNull();
  });

  it("היחס מחושב על הסכום שאחרי התקרה", () => {
    const r = ok(
      agent({
        period: FULL,
        rates: { hourlyRate: 40, baseAmount: null, capAmount: 23_000 },
        personal: { hourlyRate: null, fixedBase: 30_000 },
        metrics: { profit: 100_000 },
      }),
    );
    expect(r.profitRatio?.ratio).toBeCloseTo(0.23, 6);
    expect(r.profitRatio?.level).toBe("alert");
  });

  it("באמצע החודש גם הרווח מוכפל ביחס הימים", () => {
    const r = ok(agent({ metrics: { h100: 100, profit: 50_000 } }));
    // צפי שכר 8,000 חלקי צפי רווח 100,000
    expect(r.profitRatio?.ratio).toBeCloseTo(0.08, 6);
  });

  it("תקופה בלי ספים: אין יחס", () => {
    const r = ok(agent({ period: { ...FULL, ratioYellow: null, ratioRed: null }, metrics: { h100: 10, profit: 1000 } }));
    expect(r.profitRatio).toBeNull();
  });
});

describe("אין גיבוי שקט", () => {
  it("תקופה בלי כללים: שגיאה מפורשת, לא חישוב", () => {
    const r = computePayroll(agent({ rules: [], metrics: { h100: 100, mazor: 500_000 } }));
    expect(r).toEqual({ ok: false, reason: "no_rules", message: "לא הוגדרו כללי בונוס לסוכנים בתקופה." });
  });

  it("מנהל שלסניף שלו אין כללים: שגיאה, גם אם יש כללים לסניף אחר", () => {
    const r = computePayroll(manager({ storeId: 2 }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("no_rules");
  });

  it("מנהל בלי סניף: שגיאה", () => {
    const r = computePayroll(manager({ storeId: null }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("no_store");
  });

  it("סוכן בלי תעריף בתקופה ובלי תעריף אישי: שגיאה, לא תעריף ברירת מחדל", () => {
    for (const rates of [null, { hourlyRate: null, baseAmount: null, capAmount: null }]) {
      const r = computePayroll(agent({ rates, metrics: { h100: 100 } }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe("no_rate");
    }
  });

  it("מנהל בלי בסיס בתקופה: שגיאה", () => {
    const r = computePayroll(manager({ rates: { hourlyRate: null, baseAmount: null, capAmount: null } }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("no_base");
  });

  it("מספר ימים לא תקין: שגיאה", () => {
    const r = computePayroll(agent({ period: { ...PERIOD, daysInMonth: 0 } }));
    expect(r.ok).toBe(false);
  });

  it("סוכן בלי שעות: מחושב, עם אזהרה", () => {
    const r = ok(agent({ metrics: { mazor: 120_000 } }));
    expect(r.base.amount).toBe(0);
    expect(r.warnings.some((w) => w.includes("שעות"))).toBe(true);
  });
});

describe("אותה פונקציה לכולם", () => {
  it("אותו קלט נותן אותה תוצאה בדיוק, בכל קריאה", () => {
    const input = agent({
      metrics: { h100: 120, mazor: 210_000, aviz: 22_000, mgn_msck: 41, b_direct: 150 },
      adjustments: [{ kind: "travel", amount: 200, note: null }],
    });
    expect(computePayroll(input)).toEqual(computePayroll(structuredClone(input)));
  });

  it("הסכום הוא תמיד סך הרכיבים שבפירוט", () => {
    const r = ok(
      agent({
        period: FULL,
        metrics: { h100: 120, mazor: 210_000, aviz: 22_000, mgn_msck: 41, b_direct: 150 },
        adjustments: [{ kind: "fine", amount: 30, note: null }],
      }),
    );
    const parts = r.base.amount + r.components.reduce((s, c) => s + c.amount, 0) + r.directBonus;
    expect(r.subtotal).toBe(parts);
    expect(r.cap.checked).toBe(parts + r.additions);
    expect(r.total).toBe(parts + r.additions - r.cap.reducedBy - r.fines);
    // חודש מלא: הצפי והסכום לתשלום זהים.
    expect(r.forecast.total).toBe(r.total);
  });
});

describe("ימים מהלוח", () => {
  it("מספר הימים בחודש נגזר מהלוח ולא מהתקופה הקודמת", () => {
    expect(daysInMonthOf("2026-11-01")).toBe(30);
    expect(daysInMonthOf("2026-12")).toBe(31);
    expect(daysInMonthOf("2027-02-01")).toBe(28);
    expect(daysInMonthOf("2028-02-01")).toBe(29);
    expect(() => daysInMonthOf("2026-13-01")).toThrow();
  });

  it("ימים שעברו לפי התאריך האחרון עם נתונים", () => {
    expect(daysElapsedFor("2026-12-01", null)).toBe(0);
    expect(daysElapsedFor("2026-12-01", "2026-12-08")).toBe(8);
    expect(daysElapsedFor("2026-12-01", "2026-11-30")).toBe(0);
    expect(daysElapsedFor("2026-11-01", "2026-12-03")).toBe(30);
  });
});

describe("סיכום תקופה", () => {
  it("שורה שלא חושבה לא נכנסת לסכום ונספרת בנפרד", () => {
    const a = computePayroll(agent({ period: FULL, metrics: { h100: 100 } }));
    const b = computePayroll(manager({ period: FULL, metrics: { mazor_brzl: 100_000_000, mgn_msck: 0 } }));
    const c = computePayroll(agent({ rules: [] }));
    expect(summarize([a, b, c])).toEqual({
      total: 4000 + 10_000,
      forecastTotal: 14_000,
      bonusTotal: 4000,
      computed: 2,
      failed: 1,
      capped: 0,
    });
  });
});
