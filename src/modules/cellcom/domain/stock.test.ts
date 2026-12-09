import { describe, expect, it } from "vitest";
import { daysSince, decodeStockBytes, parseReportDate, parseStockText, splitCsvLine, summarizeStock } from "./stock";

const td = (cells: string[]) => `<tr>${cells.map((c) => `<td class="x">${c}</td>`).join("")}</tr>`;

// קובץ מומצא במבנה של דוח "שווי מלאי" מקומקס. המחסנים, המק"טים והמחירים אינם אמיתיים.
const HTML_8 = [
  "<html><body><table>",
  td(["נכון לתאריך: 12:00 27/08/2026 , מחסנים: 901,902 , ללא יתרות אפס"]),
  td(["מחסן", "שם מחסן", "פריט", "שם פריט", "כמות", "מחיר", "שווי", "%"]),
  td(["901", "מחסן לדוגמה א", "1001", "iPhone17ProMax | 256GB | רשמי | כסוף", "3", "4,000.50", "12,001.50", "40"]),
  td(["901", "מחסן לדוגמה א", "1002", "iPhone17 | 256GB | רשמי | שחור", "2", "3,000", "6,000", "20"]),
  td(["", "סה&quot;כ מחסן", "", "", "5", "", "18,001.50", ""]),
  td(["902", "מחסן לדוגמה ב", "1001", "iPhone17ProMax | 256GB | רשמי | כסוף", "1", "4,000.50", "4,000.50", "13"]),
  td(['סה"כ:', "6", "3,666", "999,999", ""]),
  "</table></body></html>",
].join("\n");

const HTML_10 = [
  "<table>",
  td(["נכון לתאריך: 03/09/2026"]),
  td(["ספק", "שם ספק", "מחסן", "שם מחסן", "פריט", "שם פריט", "כמות", "מחיר", "שווי", "%"]),
  td(["77", "ספק לדוגמה", "901", "מחסן לדוגמה א", "1001", "פריט &amp; שם", "4", "100", "400", "100"]),
  td(["77", "ספק לדוגמה", "", "", "", "", "4", "", "400", ""]),
  "</table>",
].join("");

describe("פענוח דוח קומקס", () => {
  it("מבנה של 8 תאים: תאריך, פריטים, ודילוג על שורות סיכום", () => {
    const r = parseStockText(HTML_8);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.stock.snapshotDate).toBe("2026-08-27");
    expect(r.stock.items).toHaveLength(3);
    expect(r.stock.items[0]).toEqual({
      warehouseCode: 901,
      warehouseName: "מחסן לדוגמה א",
      sku: "1001",
      itemName: "iPhone17ProMax | 256GB | רשמי | כסוף",
      qty: 3,
      unitPrice: 4000.5,
    });
  });

  it("הסה\"כ מחושב מהשורות ולא משורת הסיכום שבקובץ", () => {
    const r = parseStockText(HTML_8);
    expect(r.ok && r.stock.totalQty).toBe(6);
    expect(r.ok && r.stock.totalValue).toBe(22002);
  });

  it("מבנה של 10 תאים עם ספק, ופענוח תווים מיוחדים", () => {
    const r = parseStockText(HTML_10);
    expect(r.ok && r.stock.items).toEqual([
      { warehouseCode: 901, warehouseName: "מחסן לדוגמה א", sku: "1001", itemName: "פריט & שם", qty: 4, unitPrice: 100 },
    ]);
    expect(r.ok && r.stock.snapshotDate).toBe("2026-09-03");
  });

  it("שורה עם כמות לא מספרית נספרת כשורה שלא נקלטה", () => {
    const html = `<table>${td(["כותרת"])}${td(["h", "h", "h", "h", "h", "h", "h", "h"])}${td(["901", "א", "1", "פריט", "שלוש", "10", "", ""])}${td(["901", "א", "2", "פריט ב", "1", "10", "", ""])}</table>`;
    const r = parseStockText(html);
    expect(r.ok && r.stock.skippedRows).toBe(1);
    expect(r.ok && r.stock.items).toHaveLength(1);
  });

  it("קובץ בלי שורות פריט נדחה עם הסבר", () => {
    const r = parseStockText(`<table>${td(["a"])}${td(["b"])}${td(["c"])}</table>`);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toContain("לא נמצאו שורות מלאי");
  });

  it("קובץ ריק", () => {
    expect(parseStockText("  ").ok).toBe(false);
  });
});

describe("פענוח CSV", () => {
  it("כותרות בעברית, בכל סדר, עם תאריך בשורה שמעל", () => {
    const csv = ['דוח מלאי נכון לתאריך 5.9.2026', 'שם פריט,מק"ט,מחסן,מחיר,כמות', '"iPhone 17, 256 שחור",1002,901,"3,000.00",2', "פריט ב,1003,902,50,10"].join("\r\n");
    const r = parseStockText(csv);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.stock.snapshotDate).toBe("2026-09-05");
    expect(r.stock.items[0]).toMatchObject({ itemName: "iPhone 17, 256 שחור", sku: "1002", warehouseCode: 901, unitPrice: 3000, qty: 2 });
    expect(r.stock.totalValue).toBe(6500);
  });

  it("מפריד נקודה-פסיק ובלי תאריך", () => {
    const r = parseStockText("מחסן;פריט;שם פריט;כמות;מחיר\n901;1;פריט;1;10");
    expect(r.ok && r.stock.snapshotDate).toBeNull();
    expect(r.ok && r.stock.items).toHaveLength(1);
  });

  it("תאריך מעמודה", () => {
    const r = parseStockText("מחסן,פריט,שם פריט,כמות,מחיר,תאריך\n901,1,פריט,1,10,2026-09-07");
    expect(r.ok && r.stock.snapshotDate).toBe("2026-09-07");
  });

  it("עמודה חסרה: ההודעה אומרת איזו", () => {
    const r = parseStockText("מחסן,שם פריט,כמות\n901,פריט,1");
    expect(!r.ok && r.message).toContain("מחיר");
  });

  it("בלי שורת כותרות", () => {
    const r = parseStockText("1,2,3\n4,5,6");
    expect(!r.ok && r.message).toContain("שורת כותרות");
  });

  it("מירכאות כפולות בתוך שדה", () => {
    expect(splitCsvLine('a,"b ""c"", d",e', ",")).toEqual(["a", 'b "c", d', "e"]);
  });
});

describe("קידוד הקובץ", () => {
  const utf16 = (text: string, bom: boolean) => {
    const out = new Uint8Array(text.length * 2 + (bom ? 2 : 0));
    let i = 0;
    if (bom) {
      out[i++] = 0xff;
      out[i++] = 0xfe;
    }
    for (const ch of text) {
      const code = ch.charCodeAt(0);
      out[i++] = code & 0xff;
      out[i++] = code >> 8;
    }
    return out;
  };

  it("UTF-16LE עם ובלי BOM, כמו הדוח של קומקס", () => {
    const text = "<table><tr><td>מחסן</td></tr></table>";
    expect(decodeStockBytes(utf16(text, true))).toEqual({ ok: true, text });
    expect(decodeStockBytes(utf16(text, false))).toEqual({ ok: true, text });
  });

  it("UTF-8, כולל BOM", () => {
    const bytes = new TextEncoder().encode("﻿מחסן,כמות");
    expect(decodeStockBytes(bytes)).toEqual({ ok: true, text: "מחסן,כמות" });
  });

  it("עברית של חלונות (CSV מאקסל)", () => {
    // "מחסן" ב-windows-1255
    const r = decodeStockBytes(new Uint8Array([0xee, 0xe7, 0xf1, 0xef, 0x2c, 0x31]));
    expect(r).toEqual({ ok: true, text: "מחסן,1" });
  });

  it("קובץ אקסל בינארי נדחה עם הסבר מה לעשות", () => {
    const xlsx = decodeStockBytes(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]));
    expect(!xlsx.ok && xlsx.message).toContain("CSV");
    const xls = decodeStockBytes(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]));
    expect(xls.ok).toBe(false);
  });

  it("קובץ ריק", () => {
    expect(decodeStockBytes(new Uint8Array()).ok).toBe(false);
  });
});

describe("תאריך הדוח", () => {
  it("תבניות", () => {
    expect(parseReportDate("נכון לתאריך: 12:00 27/08/2026")).toBe("2026-08-27");
    expect(parseReportDate("5.9.2026")).toBe("2026-09-05");
    expect(parseReportDate("אין כאן תאריך")).toBeNull();
    expect(parseReportDate("45/13/2026")).toBeNull();
  });
});

describe("יתרה משוערת", () => {
  // מחסן 91 הוא מחסן הסלקום של סניף 1; מחסן 92 של סניף 2.
  const branchOf = new Map([
    [91, 1],
    [92, 2],
  ]);
  const lines = [
    { store_id: 91, model_key: "m_a", item_name: "דגם א", qty: 3, unit_price: 4000 },
    { store_id: 92, model_key: "m_a", item_name: "דגם א", qty: 1, unit_price: 4000 },
    { store_id: 91, model_key: "m_b", item_name: "דגם ב", qty: 2, unit_price: 3000 },
    { store_id: 91, model_key: null, item_name: "פריט לא מזוהה", qty: 5, unit_price: 10 },
  ];

  it("בלי מכירות: היתרה היא הצילום", () => {
    const s = summarizeStock(lines, [], branchOf);
    expect(s.totalQty).toBe(11);
    expect(s.totalEstimated).toBe(11);
    expect(s.totalEstimatedValue).toBe(22050);
    expect(s.unmatchedItems).toBe(1);
    expect(s.hasNegative).toBe(false);
  });

  it("מכירה בסניף מפחיתה ממחסן הסלקום של אותו סניף", () => {
    const s = summarizeStock(lines, [{ store_id: 1, model_key: "m_a" }, { store_id: 1, model_key: "m_a" }], branchOf);
    const a = s.rows.find((r) => r.modelKey === "m_a");
    expect(a).toMatchObject({ qty: 4, sold: 2, estimated: 2, estimatedValue: 8000 });
    expect(a?.byStore).toEqual([
      { storeId: 1, qty: 3, sold: 2, estimated: 1 },
      { storeId: 2, qty: 1, sold: 0, estimated: 1 },
    ]);
    expect(s.totalSold).toBe(2);
  });

  it("מכירה בלי דגם אינה מפחיתה ונספרת בנפרד", () => {
    const s = summarizeStock(lines, [{ store_id: 1, model_key: null }], branchOf);
    expect(s.totalSold).toBe(0);
    expect(s.salesWithoutModel).toBe(1);
  });

  it("מכירה של דגם שאין לו מלאי באותו סניף נספרת בנפרד", () => {
    const s = summarizeStock(lines, [{ store_id: 2, model_key: "m_b" }, { store_id: 1, model_key: "m_z" }], branchOf);
    expect(s.salesNotInStock).toBe(2);
    expect(s.totalSold).toBe(0);
  });

  it("נמכר יותר ממה שהיה בצילום: יתרה שלילית ודגל", () => {
    const s = summarizeStock(lines, [{ store_id: 2, model_key: "m_a" }, { store_id: 2, model_key: "m_a" }], branchOf);
    expect(s.hasNegative).toBe(true);
    expect(s.rows.find((r) => r.modelKey === "m_a")?.byStore[1]?.estimated).toBe(-1);
  });

  it("שורה מסוכמת מהמסד (units) שווה לאותו מספר של מכירות בודדות", () => {
    const counted = summarizeStock(
      lines,
      [{ store_id: 1, model_key: "m_a", units: 2 }, { store_id: 1, model_key: null, units: 3 }, { store_id: 2, model_key: "m_b", units: 4 }],
      branchOf,
    );
    const single = summarizeStock(
      lines,
      [
        ...Array.from({ length: 2 }, () => ({ store_id: 1, model_key: "m_a" })),
        ...Array.from({ length: 3 }, () => ({ store_id: 1, model_key: null })),
        ...Array.from({ length: 4 }, () => ({ store_id: 2, model_key: "m_b" })),
      ],
      branchOf,
    );
    expect(counted).toEqual(single);
    expect(counted).toMatchObject({ totalSold: 2, salesWithoutModel: 3, salesNotInStock: 4 });
  });

  it("שתי שורות של אותו דגם באותו סניף מתאחדות", () => {
    const s = summarizeStock(
      [
        { store_id: 91, model_key: "m_a", item_name: "דגם א", qty: 1, unit_price: 100 },
        { store_id: 1, model_key: "m_a", item_name: "דגם א", qty: 2, unit_price: 100 },
      ],
      [],
      branchOf,
    );
    expect(s.rows).toHaveLength(1);
    expect(s.rows[0]?.byStore).toEqual([{ storeId: 1, qty: 3, sold: 0, estimated: 3 }]);
  });

  it("מהיתרה הגדולה לקטנה, ורשימה ריקה", () => {
    const s = summarizeStock(lines, [], branchOf);
    expect(s.rows.map((r) => r.estimated)).toEqual([5, 4, 2]);
    expect(summarizeStock([], [])).toMatchObject({ rows: [], totalQty: 0, totalEstimatedValue: 0 });
  });
});

describe("גיל הצילום", () => {
  it("ימים מאז", () => {
    expect(daysSince("2026-12-01", "2026-12-09")).toBe(8);
    expect(daysSince("2026-12-09", "2026-12-09")).toBe(0);
    expect(daysSince("2026-12-10", "2026-12-09")).toBe(0);
  });
});
