/** קובץ מלאי באקסל (xlsx) עובר דרך lib/excel ונקרא במסלול ה-CSV של המפענח. */
import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { xlsxBytesToTableText } from "@/lib/excel";
import { parseStockText } from "./domain/stock";

async function tableText(rows: unknown[][]): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("מלאי");
  for (const row of rows) sheet.addRow(row);
  const converted = await xlsxBytesToTableText(new Uint8Array((await workbook.xlsx.writeBuffer()) as ArrayBuffer));
  if (!converted.ok) throw new Error(converted.message);
  return converted.text;
}

describe("העלאת מלאי סלקום מ-xlsx", () => {
  const header = ["מחסן", "שם מחסן", 'מק"ט', "שם פריט", "כמות", "מחיר"];

  it("נותן אותה תוצאה כמו אותו קובץ ב-CSV", async () => {
    const fromXlsx = parseStockText(
      await tableText([header, [107, "סלקום, סניף א", "A-100", "iPhone 17 256 Black", 3, 3899.5], [106, "סלקום סניף ב", 20055, "Galaxy S26, 256", 1, 3200]]),
    );
    const fromCsv = parseStockText(
      ['מחסן,שם מחסן,מק"ט,שם פריט,כמות,מחיר', '107,"סלקום, סניף א",A-100,iPhone 17 256 Black,3,3899.5', '106,סלקום סניף ב,20055,"Galaxy S26, 256",1,3200'].join("\n"),
    );
    expect(fromXlsx.ok).toBe(true);
    expect(fromXlsx).toEqual(fromCsv);
    if (fromXlsx.ok) expect(fromXlsx.stock.totalQty).toBe(4);
  });

  it("שורת כותרת עם תאריך הדוח מעל הטבלה נקראת", async () => {
    const parsed = parseStockText(await tableText([["נכון לתאריך: 27/08/2026"], header, [107, "סלקום", "A-100", "iPhone 17 256 Black", 2, 3899]]));
    expect(parsed.ok && parsed.stock.snapshotDate).toBe("2026-08-27");
  });
});
