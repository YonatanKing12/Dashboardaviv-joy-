import { describe, expect, it } from "vitest";
import {
  computeSupplierBalance,
  explainBalance,
  ledgerRowEffect,
  sortByBalance,
  whyNotCounted,
  type BalanceComponents,
  type LedgerRowForBalance,
} from "./supplier-balance";

const none: BalanceComponents = {
  year: 2026,
  invoicesDebit: 0,
  invoicesCredit: 0,
  deliveryNotesNet: 0,
  checksPaid: 0,
  checksOpen: 0,
  manualDebit: 0,
  manualCredit: 0,
  comaxPurchasesNet: 0,
};

describe("computeSupplierBalance", () => {
  it("החוב הוא סך השיקים הפתוחים", () => {
    expect(computeSupplierBalance([{ ...none, checksOpen: 42_000 }]).balance).toBe(42_000);
  });

  it("שיקים שנפרעו, חשבוניות ורכש לא משנים את היתרה", () => {
    const b = computeSupplierBalance([
      { ...none, checksOpen: 10_000, checksPaid: 90_000, invoicesDebit: 120_000, invoicesCredit: 5_000, deliveryNotesNet: 3_000, comaxPurchasesNet: 118_000 },
    ]);
    expect(b.balance).toBe(10_000);
    expect(b.notCounted).toEqual({ checksPaid: 90_000, invoicesNet: 118_000, purchasesNet: 118_000 });
  });

  // מיפוי 02, בעיה 1: במערכת הישנה תנועות ידניות לא שינו את היתרה.
  describe("תנועות ידניות משנות את היתרה", () => {
    it("תשלום ידני (זכות) מקטין את החוב", () => {
      expect(computeSupplierBalance([{ ...none, checksOpen: 10_000, manualCredit: 2_500 }]).balance).toBe(7_500);
    });
    it("חוב ידני או יתרת פתיחה (חובה) מגדילים את החוב", () => {
      expect(computeSupplierBalance([{ ...none, checksOpen: 10_000, manualDebit: 4_000 }]).balance).toBe(14_000);
    });
    it("תנועה ידנית משנה את היתרה גם כשאין אף שיק", () => {
      expect(computeSupplierBalance([{ ...none, manualDebit: 800 }]).balance).toBe(800);
      expect(computeSupplierBalance([{ ...none, manualCredit: 800 }]).balance).toBe(-800);
    });
    it("כל תנועה ידנית בכרטסת משנה את היתרה בדיוק בסכום שלה", () => {
      const base: LedgerRowForBalance = { source: "manual", debit: 0, credit: 0, isSettled: null };
      expect(ledgerRowEffect({ ...base, credit: 1_200 })).toBe(-1_200);
      expect(ledgerRowEffect({ ...base, debit: 300.5 })).toBe(300.5);
      expect(whyNotCounted({ ...base, credit: 1 })).toBeNull();
    });
  });

  it("יתרה שלילית כשהתשלומים הידניים גדולים מהשיקים: הספק חייב לנו", () => {
    expect(computeSupplierBalance([{ ...none, checksOpen: 1_000, manualCredit: 1_500 }]).balance).toBe(-500);
  });

  it("סופר את כל השנים יחד, כולל שיק שנפרע בשנה הבאה", () => {
    const b = computeSupplierBalance([
      { ...none, year: 2025, manualDebit: 1_000 },
      { ...none, year: 2026, checksOpen: 5_000, manualCredit: 200 },
      { ...none, year: 2027, checksOpen: 7_000 },
    ]);
    expect(b.balance).toBe(12_800);
    expect(b.openChecks).toBe(12_000);
  });

  it("ספק בלי שום מרכיב: יתרה אפס", () => {
    expect(computeSupplierBalance([]).balance).toBe(0);
  });

  it("מדויק לאגורה", () => {
    expect(computeSupplierBalance([{ ...none, checksOpen: 0.1, manualDebit: 0.2 }]).balance).toBe(0.3);
  });
});

describe("explainBalance", () => {
  it("סכום שורות ההסבר שווה ליתרה, ושורות של אפס לא מופיעות", () => {
    const b = computeSupplierBalance([{ ...none, checksOpen: 10_000, manualCredit: 2_500 }]);
    const lines = explainBalance(b);
    expect(lines.map((l) => l.key)).toEqual(["openChecks", "manualCredit"]);
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBe(b.balance);
  });
});

describe("ledgerRowEffect", () => {
  const rows: LedgerRowForBalance[] = [
    { source: "check", debit: 0, credit: 5_000, isSettled: false },
    { source: "check", debit: 0, credit: 9_000, isSettled: true },
    { source: "invoice", debit: 14_000, credit: 0, isSettled: null },
    { source: "comax_purchases", debit: 14_000, credit: 0, isSettled: null },
    { source: "manual", debit: 0, credit: 1_000, isSettled: null },
    { source: "manual", debit: 250, credit: 0, isSettled: null },
  ];

  it("רק שיק פתוח ותנועה ידנית נספרים", () => {
    expect(rows.map(ledgerRowEffect)).toEqual([5_000, 0, 0, 0, -1_000, 250]);
  });

  it("סכום ההשפעות שווה ליתרה שמחושבת מהמרכיבים", () => {
    const total = rows.reduce((s, r) => s + ledgerRowEffect(r), 0);
    const fromComponents = computeSupplierBalance([
      { ...none, checksOpen: 5_000, checksPaid: 9_000, invoicesDebit: 14_000, comaxPurchasesNet: 14_000, manualCredit: 1_000, manualDebit: 250 },
    ]).balance;
    expect(total).toBe(fromComponents);
  });

  it("מסביר למה תנועה לא נספרת", () => {
    expect(whyNotCounted(rows[0]!)).toBeNull();
    expect(whyNotCounted(rows[1]!)).toBe("שיק שנפרע");
    expect(whyNotCounted(rows[2]!)).toContain("חשבונית");
  });
});

describe("sortByBalance", () => {
  it("החוב הגדול ראשון, יתרה שלילית בסוף, שוויון לפי שם", () => {
    const sorted = sortByBalance([
      { name: "ספק ב", balance: 100 },
      { name: "ספק ג", balance: -50 },
      { name: "ספק א", balance: 100 },
      { name: "ספק ד", balance: 900 },
    ]);
    expect(sorted.map((s) => s.name)).toEqual(["ספק ד", "ספק א", "ספק ב", "ספק ג"]);
  });
});
