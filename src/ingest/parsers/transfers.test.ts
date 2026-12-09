import { describe, expect, it } from "vitest";
import { file, transferHeaderRow, transferLineRow } from "../test-fixtures";
import { parseTransferHeaders, parseTransferLines } from "./transfers";

const DAY = "2026-11-08";

describe("parseTransferHeaders (Doc470_Header)", () => {
  it("קורא תעודה, תאריך, מחסן מקור (עמודה 4), מחסן יעד (עמודה 5) ומזהה פנימי (עמודה 8)", () => {
    const parsed = parseTransferHeaders(file(transferHeaderRow(4719001, DAY, 12, 3, 152800)));
    expect(parsed.issues).toEqual([]);
    expect(parsed.rows).toEqual([
      { lineNo: 1, docNumber: 4719001, docDate: DAY, fromComaxStoreId: 12, toComaxStoreId: 3, comaxDocId: 152800 },
    ]);
  });

  it("כותרת פגומה נדחית: מחסן חסר, תאריך פגום, מזהה פנימי חסר, תעודה כפולה, שורה קצרה", () => {
    const parsed = parseTransferHeaders(
      file(
        transferHeaderRow(4719001, DAY, "", 3, 152800),
        transferHeaderRow(4719002, "31/02/2026", 12, 3, 152801),
        transferHeaderRow(4719003, DAY, 12, 3, ""),
        transferHeaderRow(4719004, DAY, 12, 3, 152803),
        transferHeaderRow(4719005, DAY, 12, 3, 152803),
        ["4719006", DAY],
      ),
    );
    expect(parsed.rows.map((r) => r.docNumber)).toEqual([4719004]);
    expect(parsed.issues.map((i) => i.lineNo)).toEqual([1, 2, 3, 6, 5]);
    expect(parsed.issues.every((i) => i.severity === "rejected")).toBe(true);
  });

  it("קובץ ריק ושורת סיכום", () => {
    expect(parseTransferHeaders("")).toMatchObject({ rows: [], issues: [] });
    expect(parseTransferHeaders(file(["סה\"כ", "", ""]))).toMatchObject({ rows: [], issues: [], skipped: 1 });
  });
});

describe("parseTransferLines (Doc470_Lines)", () => {
  it("קורא תעודה, שורה, פריט, כמות עם סימן ומזהה פנימי (עמודה 10)", () => {
    const parsed = parseTransferLines(
      file(transferLineRow(4719001, 1, 1001, "3.0", 152800), transferLineRow(4719002, 1, 1002, "-2.0", 152801)),
    );
    expect(parsed.issues).toEqual([]);
    expect(parsed.rows).toEqual([
      { lineNo: 1, docNumber: 4719001, docLineNo: 1, comaxItemId: 1001, qty: 3, comaxDocId: 152800 },
      { lineNo: 2, docNumber: 4719002, docLineNo: 1, comaxItemId: 1002, qty: -2, comaxDocId: 152801 },
    ]);
  });

  it("שורה פגומה נדחית והשאר נקרא; שורה שחוזרת פעמיים נדחית", () => {
    const parsed = parseTransferLines(
      file(
        transferLineRow(4719001, 1, 1001, "הרבה", 152800),
        transferLineRow(4719001, 2, 1001, "1.0", 152800),
        transferLineRow(4719001, 2, 1002, "1.0", 152800),
        transferLineRow(4719001, 0, 1002, "1.0", 152800),
      ),
    );
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.issues.map((i) => i.lineNo)).toEqual([1, 4, 3]);
  });

  it("מספר עמודות שונה מהמתועד: אזהרה אחת", () => {
    const parsed = parseTransferLines(file([...transferLineRow(4719001, 1, 1001, "1.0", 152800), "עוד"]));
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.issues.map((i) => i.severity)).toEqual(["warning"]);
  });

  it("קובץ ריק", () => {
    expect(parseTransferLines("")).toMatchObject({ rows: [], issues: [], lineCount: 0 });
  });
});
