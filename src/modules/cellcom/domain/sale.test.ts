import { describe, expect, it } from "vitest";
import {
  OTHER_MODEL_VALUE,
  addDays,
  checkVoidReason,
  isIsoDate,
  parseAmount,
  paymentLabel,
  todayInIsrael,
  validateSale,
  type SaleInput,
} from "./sale";

const context = {
  today: "2026-12-09",
  models: new Map([["iphone_17_256_black", "iPhone 17 256 — Black"]]),
};
const good: SaleInput = {
  model: "iphone_17_256_black",
  amount: "4,800",
  imei: "490154203237518",
  paymentType: "credit",
  saleDate: "2026-12-09",
};

describe("אימות מכירה", () => {
  it("מכירה תקינה מנורמלת לשורה במסד", () => {
    expect(validateSale(good, context)).toEqual({
      ok: true,
      sale: {
        model_key: "iphone_17_256_black",
        model_text: "iPhone 17 256 — Black",
        amount: 4800,
        serial: "490154203237518",
        payment_type: "credit",
        sale_date: "2026-12-09",
      },
    });
  });

  it("דגם אחר נשמר בלי מפתח, עם התיאור שהוקלד", () => {
    const r = validateSale({ ...good, model: OTHER_MODEL_VALUE, otherText: "  מכשיר   ישן " }, context);
    expect(r.ok && r.sale.model_key).toBeNull();
    expect(r.ok && r.sale.model_text).toBe("מכשיר ישן");
  });

  it("דגם אחר בלי תיאור נדחה", () => {
    const r = validateSale({ ...good, model: OTHER_MODEL_VALUE, otherText: " " }, context);
    expect(!r.ok && r.errors.otherText).toBeTruthy();
  });

  it("בלי דגם, או דגם שאינו ברשימה הפעילה", () => {
    const none = validateSale({ ...good, model: "" }, context);
    expect(!none.ok && none.errors.model).toBe("צריך לבחור דגם");
    const gone = validateSale({ ...good, model: "iphone_3_8_black" }, context);
    expect(!gone.ok && gone.errors.model).toContain("כבר לא ברשימה");
  });

  it("סכום: אפס, שלילי, טקסט וסכום מופרז נדחים", () => {
    for (const amount of ["0", "-5", "abc", "", "1200000"]) {
      const r = validateSale({ ...good, amount }, context);
      expect(!r.ok && r.errors.amount, amount).toBeTruthy();
    }
  });

  it("סכום עם אגורות נשמר מעוגל לשתי ספרות", () => {
    const r = validateSale({ ...good, amount: "4799.999" }, context);
    expect(r.ok && r.sale.amount).toBe(4800);
    const r2 = validateSale({ ...good, amount: 4799.5 }, context);
    expect(r2.ok && r2.sale.amount).toBe(4799.5);
  });

  it("אופן תשלום חובה ומרשימה סגורה", () => {
    const r = validateSale({ ...good, paymentType: "" }, context);
    expect(!r.ok && r.errors.paymentType).toBeTruthy();
    const r2 = validateSale({ ...good, paymentType: "bitcoin" }, context);
    expect(r2.ok).toBe(false);
  });

  it("IMEI שגוי מחזיר את ההסבר של בדיקת ה-IMEI", () => {
    const r = validateSale({ ...good, imei: "490154203237519" }, context);
    expect(!r.ok && r.errors.imei).toContain("שגויה");
  });

  it("IMEI עם רווחים נשמר נקי", () => {
    const r = validateSale({ ...good, imei: "49 015420 323751 8" }, context);
    expect(r.ok && r.sale.serial).toBe("490154203237518");
  });

  it("תאריך: עתידי נדחה, עד 7 ימים אחורה מתקבל, 8 נדחה", () => {
    expect(validateSale({ ...good, saleDate: "2026-12-10" }, context).ok).toBe(false);
    expect(validateSale({ ...good, saleDate: "2026-12-02" }, context).ok).toBe(true);
    const old = validateSale({ ...good, saleDate: "2026-12-01" }, context);
    expect(!old.ok && old.errors.saleDate).toContain("7");
  });

  it("מנהל יכול לקבל חלון ארוך יותר", () => {
    expect(validateSale({ ...good, saleDate: "2026-11-01" }, { ...context, maxDaysBack: 60 }).ok).toBe(true);
  });

  it("תאריך שאינו קיים נדחה", () => {
    expect(validateSale({ ...good, saleDate: "2026-02-30" }, context).ok).toBe(false);
    expect(validateSale({ ...good, saleDate: "9/12/2026" }, context).ok).toBe(false);
  });

  it("כמה שגיאות יחד חוזרות כולן", () => {
    const r = validateSale({ model: "", amount: "", imei: "", paymentType: "", saleDate: "" }, context);
    expect(!r.ok && Object.keys(r.errors).sort()).toEqual(["amount", "imei", "model", "paymentType", "saleDate"]);
  });
});

describe("עזרי תאריך וסכום", () => {
  it("היום לפי שעון ישראל, גם כשב-UTC עוד אתמול", () => {
    expect(todayInIsrael(new Date("2026-12-08T22:30:00Z"))).toBe("2026-12-09");
    expect(todayInIsrael(new Date("2026-12-09T12:00:00Z"))).toBe("2026-12-09");
    expect(todayInIsrael(new Date("2026-06-30T21:30:00Z"))).toBe("2026-07-01");
  });

  it("חיבור ימים חוצה חודש ושנה", () => {
    expect(addDays("2027-01-03", -7)).toBe("2026-12-27");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });

  it("תאריך ISO", () => {
    expect(isIsoDate("2026-12-09")).toBe(true);
    expect(isIsoDate("2026-13-01")).toBe(false);
  });

  it("סכום כפי שהוקלד", () => {
    expect(parseAmount("₪ 4,800.50")).toBe(4800.5);
    expect(parseAmount("12e3")).toBeNull();
    expect(parseAmount(Number.NaN)).toBeNull();
  });

  it("תווית אופן תשלום, כולל ערך לא מוכר", () => {
    expect(paymentLabel("cash")).toBe("מזומן");
    expect(paymentLabel(null)).toBeNull();
    expect(paymentLabel("x")).toBeNull();
  });
});

describe("סיבת ביטול", () => {
  it("חובה", () => {
    expect(checkVoidReason("  ").ok).toBe(false);
    expect(checkVoidReason("הלקוח התחרט")).toEqual({ ok: true, reason: "הלקוח התחרט" });
    expect(checkVoidReason("x".repeat(201)).ok).toBe(false);
  });
});
