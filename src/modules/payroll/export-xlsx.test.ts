/** קובץ האקסל לרואה החשבון נושא אותם ערכים בדיוק כמו קובץ ה-CSV. */
import { describe, expect, it } from "vitest";
import { buildAccountantCsv, csvCell, EXPORT_HEADERS, exportCells, type ExportRow } from "./domain/export";
import { computePayroll, summarize, type PayrollInput } from "./domain/payroll";
import { accountantXlsxTable } from "./export-xlsx";

const input = (overrides: Partial<PayrollInput> = {}): PayrollInput => ({
  payScope: "agent",
  storeId: 1,
  period: { daysInMonth: 30, daysElapsed: 30, ratioYellow: null, ratioRed: null },
  rates: { hourlyRate: 40, baseAmount: null, capAmount: 5000 },
  rules: [
    {
      payScope: "agent", storeId: null, categoryKey: "mazor", label: "מחזור", metricKey: "mazor", unit: "nis",
      payout: "fixed", minProfitPct: 0, sortOrder: 10,
      tiers: [{ threshold: 100_000, payout: 500 }, { threshold: 200_000, payout: 1200 }],
    },
  ],
  metrics: { h100: 100, mazor: 250_000, b_direct: 200 },
  personal: { hourlyRate: null, fixedBase: null },
  adjustments: [{ kind: "travel", amount: 150, note: null }],
  ...overrides,
});

const rows: ExportRow[] = [
  { code: "101", name: "עובד 1", storeName: "סניף א", payScope: "agent", outcome: computePayroll(input()) },
  { code: "102", name: "עובד 2", storeName: null, payScope: "manager", outcome: computePayroll(input({ rules: [] })) },
];

describe("קובץ אקסל לרואה החשבון", () => {
  const table = accountantXlsxTable("שכר לדוגמה", rows);

  it("אותן כותרות ואותן שורות כמו ב-CSV", () => {
    expect(table.columns.map((c) => c.header)).toEqual([...EXPORT_HEADERS]);
    expect(table.rows).toEqual(rows.map(exportCells));

    const csvLines = buildAccountantCsv("שכר לדוגמה", rows).replace(/^﻿/, "").trim().split("\r\n");
    expect(csvLines[0]).toBe(table.title?.[0]);
    rows.map(exportCells).forEach((row, i) => {
      expect(csvLines[i + 2]).toBe(row.map(csvCell).join(","));
    });
  });

  it("שורת הסיכום היא הסיכום של המסך, עם הערה על מי שלא חושב", () => {
    const totals = summarize(rows.map((r) => r.outcome));
    expect(table.footer).toHaveLength(EXPORT_HEADERS.length);
    expect(table.footer?.[EXPORT_HEADERS.indexOf("סך הכול ברוטו")]).toBe(totals.total);
    expect(table.footer?.[1]).toBe("סך הכול");
    expect(table.footer?.at(-1)).toBe(totals.failed > 0 ? `${totals.failed} עובדים לא חושבו ואינם בסכום` : null);
    expect(totals.failed).toBe(1);
  });

  it("עמודות הכסף מסומנות כסכום, והשעות כמספר", () => {
    const kindOf = (header: string) => table.columns.find((c) => c.header === header)?.kind;
    expect(kindOf("סך הכול ברוטו")).toBe("money");
    expect(kindOf("שעות 125%")).toBe("number");
    expect(kindOf("מספר עובד")).toBe("text");
  });
});
