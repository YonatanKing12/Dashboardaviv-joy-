import { describe, expect, it } from "vitest";
import { DEPARTMENTS, file, PRT, PRT_GROUPS, prtRow, SOCHEN, STORE } from "../test-fixtures";
import { parseAgents, parseDepartments, parseProductGroups, parseProducts, parseStores } from "./masters";

describe("parseProducts (Prt.txt)", () => {
  it("מפענח מזהה, קוד, שם, מחלקה וקבוצה", () => {
    const result = parseProducts(PRT);
    expect(result.issues).toEqual([]);
    expect(result.rows).toEqual([
      { lineNo: 1, comaxItemId: 1001, itemCode: "7290000000011", name: "מוצר לדוגמה 1", departmentId: 2, groupId: 147 },
      { lineNo: 2, comaxItemId: 1002, itemCode: "7290000000028", name: "מוצר לדוגמה 2", departmentId: 3, groupId: 161 },
      { lineNo: 3, comaxItemId: 1003, itemCode: "777777777", name: "פריט חשבונאי לדוגמה", departmentId: null, groupId: null },
    ]);
  });

  it("שם ריק מקבל שם זמני עם אזהרה, והשורה לא נדחית", () => {
    const result = parseProducts(file(prtRow(1004, "", "  ", 2, 147)));
    expect(result.rows[0]).toMatchObject({ comaxItemId: 1004, itemCode: null, name: "פריט 1004" });
    expect(result.issues).toEqual([{ lineNo: 1, severity: "warning", reason: expect.stringContaining("אין שם") }]);
  });

  it("שורה קצרה מדי, מזהה אפס ומזהה כפול נדחים", () => {
    const result = parseProducts(
      file(prtRow(1001, "a", "מוצר לדוגמה 1", 2, 147), [1005, "b", "קצר"], prtRow(0, "c", "אפס", 2, 147), prtRow(1001, "d", "כפול", 2, 147)),
    );
    expect(result.rows.map((r) => r.comaxItemId)).toEqual([1001]);
    expect(result.issues.map((i) => [i.lineNo, i.severity])).toEqual([
      [2, "rejected"],
      [3, "rejected"],
      [4, "rejected"],
    ]);
  });

  it("מחלקה שאינה מספר נשארת ריקה עם אזהרה", () => {
    const result = parseProducts(file(prtRow(1006, "x", "מוצר לדוגמה 6", "אבג", 147)));
    expect(result.rows[0]?.departmentId).toBeNull();
    expect(result.issues[0]?.severity).toBe("warning");
  });

  it("שורת סיכום ושורה ריקה מסוננות בלי שגיאה", () => {
    const result = parseProducts(PRT + "\r\n" + ['סה"כ', "", "3 פריטים"].join("\t") + "\r\n");
    expect(result.rows).toHaveLength(3);
    expect(result.skipped).toBe(1);
    expect(result.issues).toEqual([]);
  });
});

describe("parseStores (Store.txt)", () => {
  it("מפענח מספר פנימי, קוד קומקס ושם", () => {
    const result = parseStores(STORE);
    expect(result.issues).toEqual([]);
    expect(result.rows).toEqual([
      { lineNo: 1, comaxStoreId: 3, comaxCode: 1, name: "סניף א" },
      { lineNo: 2, comaxStoreId: 12, comaxCode: 5, name: "סניף ב" },
      { lineNo: 3, comaxStoreId: 16, comaxCode: 100, name: "מחסן אונליין לדוגמה" },
    ]);
  });

  it("השם הוא שדה הטקסט הראשון אחרי שני המספרים, גם אם יש ביניהם עמודה מספרית", () => {
    const result = parseStores(file([7, 4, "0", "סניף ג", "הערה"]));
    expect(result.rows[0]).toMatchObject({ comaxStoreId: 7, comaxCode: 4, name: "סניף ג" });
  });

  it("קוד חסר, שורה בלי שם, ומספר פנימי או קוד שחוזרים נדחים", () => {
    const result = parseStores(
      file([3, 1, "סניף א"], [4, "", "בלי קוד"], [5, 2, "17"], [3, 9, "מספר פנימי כפול"], [8, 1, "קוד כפול"]),
    );
    expect(result.rows).toEqual([{ lineNo: 1, comaxStoreId: 3, comaxCode: 1, name: "סניף א" }]);
    expect(result.issues.map((i) => i.lineNo)).toEqual([2, 3, 4, 5]);
    expect(result.issues.every((i) => i.severity === "rejected")).toBe(true);
  });
});

describe("parseAgents (Sochen.txt)", () => {
  it("מפענח מזהה פנימי, מספר מוצג ושם", () => {
    expect(parseAgents(SOCHEN).rows).toEqual([
      { lineNo: 1, comaxAgentId: 501, comaxAgentCode: "45", fullName: "עובד 1" },
      { lineNo: 2, comaxAgentId: 502, comaxAgentCode: "26", fullName: "עובד 2" },
    ]);
  });

  it("סוכן בלי שם נדחה; מספר מוצג ריק נשאר ריק", () => {
    const result = parseAgents(file([503, "", "עובד 3"], [504, "9", ""]));
    expect(result.rows).toEqual([{ lineNo: 1, comaxAgentId: 503, comaxAgentCode: null, fullName: "עובד 3" }]);
    expect(result.issues).toHaveLength(1);
  });
});

describe("parseDepartments ו-parseProductGroups", () => {
  it("מחלקות: מזהה ושם", () => {
    expect(parseDepartments(DEPARTMENTS).rows).toEqual([
      { lineNo: 1, comaxId: 2, name: "מחלקה א" },
      { lineNo: 2, comaxId: 3, name: "מחלקה ב" },
    ]);
  });

  it("מחלקות: השם נמצא גם כשיש לפניו עמודה מספרית", () => {
    expect(parseDepartments(file([4, 10, "מחלקה ג"])).rows[0]).toMatchObject({ comaxId: 4, name: "מחלקה ג" });
  });

  it("קבוצות: מזהה השורה, הקוד המוצג והשם", () => {
    expect(parseProductGroups(PRT_GROUPS).rows).toEqual([
      { lineNo: 1, comaxId: 147, displayCode: "201", name: "קבוצה א" },
      { lineNo: 2, comaxId: 161, displayCode: "215", name: "קבוצה ב" },
    ]);
  });

  it("שורה בלי שם נדחית", () => {
    expect(parseDepartments(file([5, "12"])).issues).toHaveLength(1);
    expect(parseProductGroups(file([170, 300, ""])).issues).toHaveLength(1);
  });
});
