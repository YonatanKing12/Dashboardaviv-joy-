/**
 * קובץ xlsx עובר דרך lib/excel לאותה טבלת טקסט שהמפענחים של המודול קוראים.
 * הבדיקה כאן מוודאת את החיבור: גיליון אקסל נותן אותן שורות כמו קובץ CSV.
 */
import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { xlsxBytesToTableText } from "@/lib/excel";
import { parseChecksFile } from "./domain/checks-file";
import { parseStatementFile } from "./domain/statement-file";
import { textToTable } from "./domain/table-text";

async function sheetBytes(rows: unknown[][]): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("גיליון1");
  for (const row of rows) sheet.addRow(row);
  return new Uint8Array((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
}

async function tableText(rows: unknown[][]): Promise<string> {
  const converted = await xlsxBytesToTableText(await sheetBytes(rows));
  if (!converted.ok) throw new Error(converted.message);
  return converted.text;
}

describe("ייבוא xlsx בכספים", () => {
  it("תאים עם פסיקים, מירכאות ונקודה-פסיק חוזרים כפי שנכתבו, וכל שורה באותו רוחב", async () => {
    const rows = [
      ["דוח שיקים, נכון להיום; כל הספקים"],
      ["שם", "הערה"],
      ['ספק לדוגמה בע"מ', "שורה, עם פסיק"],
    ];
    const table = textToTable(await tableText(rows));
    expect(table).toEqual({
      ok: true,
      rows: [["דוח שיקים, נכון להיום; כל הספקים", ""], ["שם", "הערה"], ['ספק לדוגמה בע"מ', "שורה, עם פסיק"]],
    });
  });

  it("קובץ שיקים באקסל מפוענח כמו אותו קובץ ב-CSV", async () => {
    const header = ["מספר שיק", "שם ספק", "סכום", "תאריך פירעון"];
    const fromXlsx = parseChecksFile(
      await tableText([header, [10021, 'ספק לדוגמה בע"מ', 1234.5, new Date(Date.UTC(2027, 2, 5))], [10022, "ספק אחר", 800, new Date(Date.UTC(2027, 3, 1))]]),
    );
    const fromCsv = parseChecksFile(
      [header.join(","), '10021,"ספק לדוגמה בע""מ","1,234.50",05/03/2027', "10022,ספק אחר,800,01/04/2027"].join("\n"),
    );
    expect(fromXlsx.blocker).toBeFalsy();
    expect(fromXlsx.rows.length).toBe(2);
    expect(fromXlsx).toEqual(fromCsv);
  });

  it("כרטסת ספק באקסל מפוענחת כמו אותה כרטסת ב-CSV", async () => {
    const header = ["תאריך", "אסמכתא", "פרטים", "חובה", "זכות"];
    const fromXlsx = parseStatementFile(
      await tableText([header, [new Date(Date.UTC(2026, 10, 3)), 5512, "חשבונית", 1500.25, null], [new Date(Date.UTC(2026, 10, 20)), 77, "תשלום", null, 1500.25]]),
    );
    const fromCsv = parseStatementFile([header.join(","), "03/11/2026,5512,חשבונית,1500.25,", "20/11/2026,77,תשלום,,1500.25"].join("\n"));
    expect(fromXlsx).toEqual(fromCsv);
  });
});
