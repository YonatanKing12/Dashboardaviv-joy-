import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { readXlsxRows, writeXlsx, xlsxBytesToTableText, xlsxResponse } from "./excel";
import { LEGACY_XLS_MESSAGE, MAX_UPLOAD_BYTES, rowsToTableText, sniffFileKind } from "./upload";

async function workbookBytes(build: (sheet: ExcelJS.Worksheet, workbook: ExcelJS.Workbook) => void): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  build(workbook.addWorksheet("ראשון"), workbook);
  return new Uint8Array((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
}

describe("קריאת xlsx", () => {
  it("מחזירה את הגיליון הראשון כשורות של טקסט, ומדלגת על שורות ריקות", async () => {
    const bytes = await workbookBytes((sheet, workbook) => {
      sheet.addRow(["ספק", "סכום", "תאריך פירעון"]);
      sheet.addRow([]);
      sheet.addRow(['ספק לדוגמה בע"מ', 1234.5, new Date(Date.UTC(2027, 2, 5))]);
      workbook.addWorksheet("שני").addRow(["לא נקרא"]);
    });
    expect(await readXlsxRows(bytes)).toEqual({
      ok: true,
      rows: [
        ["ספק", "סכום", "תאריך פירעון"],
        ['ספק לדוגמה בע"מ', "1234.5", "05/03/2027"],
      ],
    });
  });

  it("נוסחה חוזרת כתוצאה שלה, טקסט מעוצב כרצף, ומספר בלי זנב של נקודה צפה", async () => {
    const bytes = await workbookBytes((sheet) => {
      sheet.addRow([
        { formula: "A2+1", result: 42 },
        { richText: [{ text: "חלק א " }, { text: "חלק ב" }] },
        0.1 + 0.2,
        { text: "קישור", hyperlink: "https://example.com" },
        true,
      ]);
    });
    const read = await readXlsxRows(bytes);
    expect(read).toEqual({ ok: true, rows: [["42", "חלק א חלק ב", "0.3", "קישור", "כן"]] });
  });

  it("תא ממוזג לא משכפל את הערך לכל העמודות", async () => {
    const bytes = await workbookBytes((sheet) => {
      sheet.addRow(["כותרת הדוח", "", "", "סוף"]);
      sheet.mergeCells("A1:C1");
    });
    expect(await readXlsxRows(bytes)).toEqual({ ok: true, rows: [["כותרת הדוח", "", "", "סוף"]] });
  });

  it("קובץ xls ישן נדחה עם בקשה לשמור כ-xlsx", async () => {
    const legacy = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
    expect(sniffFileKind(legacy)).toBe("legacy-xls");
    const read = await readXlsxRows(legacy);
    expect(read).toEqual({ ok: false, message: LEGACY_XLS_MESSAGE });
    expect(LEGACY_XLS_MESSAGE).toContain("xlsx");
  });

  it("קובץ שאינו אקסל, קובץ ריק, קובץ פגום וקובץ גדול מדי נדחים עם הסבר", async () => {
    const text = new TextEncoder().encode("a,b\n1,2\n");
    expect(sniffFileKind(text)).toBe("other");
    expect((await readXlsxRows(text)).ok).toBe(false);
    expect(await readXlsxRows(new Uint8Array())).toEqual({ ok: false, message: "הקובץ ריק." });
    const broken = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6]);
    const read = await readXlsxRows(broken);
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.message).toContain("לא הצלחנו לפתוח");
    expect((await readXlsxRows(new Uint8Array(MAX_UPLOAD_BYTES + 1))).ok).toBe(false);
  });

  it("גיליון ריק נדחה", async () => {
    const read = await readXlsxRows(await workbookBytes(() => {}));
    expect(read.ok).toBe(false);
  });
});

describe("טבלה כטקסט", () => {
  it("כל השורות באותו רוחב, ותא עם פסיק או מירכאות נעטף", () => {
    const text = rowsToTableText([["כותרת"], ["א", 'בע"מ', "1,234"], ["שורה\nשבורה", "x;y"]]);
    expect(text.split("\n")).toEqual(["כותרת\t\t", 'א\t"בע""מ"\t"1,234"', 'שורה שבורה\t"x;y"\t']);
  });

  it("xlsx הופך לטבלת טקסט מופרדת בטאבים", async () => {
    const bytes = await workbookBytes((sheet) => {
      sheet.addRow(["מחסן", "כמות"]);
      sheet.addRow([107, 3]);
    });
    expect(await xlsxBytesToTableText(bytes)).toEqual({ ok: true, text: "מחסן\tכמות\n107\t3" });
  });
});

describe("כתיבת xlsx", () => {
  it("כותבת גיליון מימין לשמאל, עם מספרים ותאריכים אמיתיים, וחוזרת בקריאה", async () => {
    const bytes = await writeXlsx({
      sheetName: "הזמנה: 12/3",
      title: ["הזמנה לדוגמה"],
      columns: [
        { header: "פריט" },
        { header: "כמות", kind: "number" },
        { header: "מחיר", kind: "money" },
        { header: "תאריך", kind: "date" },
      ],
      rows: [
        ["פריט א", 3, 129.9, "2026-12-09"],
        ["=SUM(A1)", null, "אין מחיר", null],
      ],
      footer: ["סך הכול", 3, 389.7, null],
    });
    expect(sniffFileKind(bytes)).toBe("xlsx");

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes.buffer);
    const sheet = workbook.worksheets[0]!;
    expect(sheet.name).toBe("הזמנה  12 3");
    expect(sheet.views[0]?.rightToLeft).toBe(true);
    expect(sheet.getCell("B3").value).toBe(3);
    expect(sheet.getCell("C3").value).toBe(129.9);
    expect(sheet.getCell("C3").numFmt).toBe("#,##0.00");
    expect(sheet.getCell("D3").value).toEqual(new Date(Date.UTC(2026, 11, 9)));
    // טקסט שנראה כמו נוסחה נשאר טקסט.
    expect(sheet.getCell("A4").value).toBe("=SUM(A1)");
    expect(sheet.getCell("A2").font?.bold).toBe(true);

    expect(await readXlsxRows(bytes)).toEqual({
      ok: true,
      rows: [
        ["הזמנה לדוגמה"],
        ["פריט", "כמות", "מחיר", "תאריך"],
        ["פריט א", "3", "129.9", "09/12/2026"],
        ["=SUM(A1)", "", "אין מחיר"],
        ["סך הכול", "3", "389.7"],
      ],
    });
  });

  it("תשובת ההורדה נושאת סוג קובץ ושם, גם בעברית", async () => {
    const bytes = await writeXlsx({ sheetName: "א", columns: [{ header: "א" }], rows: [] });
    const response = xlsxResponse(bytes, "הזמנה 12.xlsx");
    expect(response.headers.get("Content-Type")).toContain("spreadsheetml");
    expect(response.headers.get("Content-Disposition")).toBe(
      `attachment; filename="-12.xlsx"; filename*=UTF-8''${encodeURIComponent("הזמנה 12.xlsx")}`,
    );
  });
});
