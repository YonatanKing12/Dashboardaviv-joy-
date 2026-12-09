import { describe, expect, it } from "vitest";
import { file, PRT_SPK, prtSpkRow, supplierRow, SUPPLIERS } from "../test-fixtures";
import { parseProductSuppliers, parseSuppliers } from "./suppliers";

describe("parseSuppliers (Suppliers.txt)", () => {
  it("מפענח מזהה פנימי, מספר ספק ושם, ולא קורא שום עמודה אחרת", () => {
    const result = parseSuppliers(SUPPLIERS);
    expect(result.issues).toEqual([]);
    expect(result.rows).toEqual([
      { lineNo: 1, comaxSupplierId: 151, comaxCode: 10031, name: "ספק לדוגמה א" },
      { lineNo: 2, comaxSupplierId: 204, comaxCode: 10058, name: "ספק לדוגמה ב" },
    ]);
    expect(Object.keys(result.rows[0] ?? {})).toEqual(["lineNo", "comaxSupplierId", "comaxCode", "name"]);
  });

  it("מספר ספק אפס מתקבל; שם מרופד ברווחים נחתך", () => {
    const result = parseSuppliers(file(supplierRow(146, 0, "  ספק כללי לדוגמה   ")));
    expect(result.rows).toEqual([{ lineNo: 1, comaxSupplierId: 146, comaxCode: 0, name: "ספק כללי לדוגמה" }]);
  });

  it("שורה בלי מזהה פנימי, בלי מספר או בלי שם נדחית, וכך גם מזהה או מספר שחוזרים", () => {
    const result = parseSuppliers(
      file(
        supplierRow(151, 10031, "ספק א"),
        supplierRow(0, 10032, "מזהה אפס"),
        supplierRow(152, "1x", "מספר פגום"),
        supplierRow(153, 10033, "   "),
        supplierRow(151, 10034, "מזהה כפול"),
        supplierRow(154, 10031, "מספר כפול"),
        [155, 10035],
      ),
    );
    expect(result.rows.map((r) => r.comaxSupplierId)).toEqual([151]);
    expect(result.issues.map((i) => [i.lineNo, i.severity])).toEqual([
      [2, "rejected"],
      [3, "rejected"],
      [4, "rejected"],
      [7, "rejected"],
      [5, "rejected"],
      [6, "rejected"],
    ]);
  });

  it("שורת כותרת או סיכום מסוננת בשקט, קובץ ריק מחזיר כלום, ומספר עמודות שונה מהמתועד הוא אזהרה", () => {
    const withHeader = parseSuppliers(file(["קוד", "מספר", "שם"], supplierRow(151, 10031, "ספק א"), ["", "", ""]));
    expect(withHeader.rows).toHaveLength(1);
    expect(withHeader.skipped).toBe(2);
    expect(withHeader.issues).toEqual([]);

    expect(parseSuppliers("")).toMatchObject({ rows: [], issues: [], lineCount: 0 });

    const narrow = parseSuppliers(file([151, 10031, "ספק א", "2"]));
    expect(narrow.rows).toHaveLength(1);
    expect(narrow.issues).toEqual([{ lineNo: 1, severity: "warning", reason: expect.stringContaining("13") }]);
  });
});

describe("parseProductSuppliers (Prt_Spk.txt)", () => {
  it("מפענח פריט, ספק וסימון הספק הראשי", () => {
    const result = parseProductSuppliers(PRT_SPK);
    expect(result.issues).toEqual([]);
    expect(result.rows).toEqual([
      { lineNo: 1, comaxItemId: 1001, comaxSupplierId: 151, isPrimary: true },
      { lineNo: 2, comaxItemId: 1001, comaxSupplierId: 204, isPrimary: false },
      { lineNo: 3, comaxItemId: 1002, comaxSupplierId: 204, isPrimary: true },
    ]);
  });

  it("עמודת הסימון יכולה להיות ריקה או חסרה; ערך לא מוכר נדחה ולא מנוחש", () => {
    const result = parseProductSuppliers(file([1001, 151, ""], [1002, 151], [1003, 151, "אולי"]));
    expect(result.rows.map((r) => [r.comaxItemId, r.isPrimary])).toEqual([
      [1001, false],
      [1002, false],
    ]);
    expect(result.issues).toEqual([{ lineNo: 3, severity: "rejected", reason: expect.stringContaining("אולי") }]);
  });

  it("פריט או ספק חסרים נדחים; שורת סיכום מסוננת; קובץ ריק מחזיר כלום", () => {
    const result = parseProductSuppliers(file(prtSpkRow(0, 151, true), prtSpkRow(1001, "", false), ["סה\"כ", "", ""], prtSpkRow(1002, 204, true)));
    expect(result.rows).toEqual([{ lineNo: 4, comaxItemId: 1002, comaxSupplierId: 204, isPrimary: true }]);
    expect(result.issues.map((i) => [i.lineNo, i.severity])).toEqual([
      [1, "rejected"],
      [2, "rejected"],
    ]);
    expect(result.skipped).toBe(1);
    expect(parseProductSuppliers("\r\n")).toMatchObject({ rows: [], issues: [] });
  });
});
