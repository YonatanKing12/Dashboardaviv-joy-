import { describe, expect, it } from "vitest";
import { parseChecksFile } from "./checks-file";
import { importSummary, planCheckImport, type ExistingCheck, type LinkedCheckRow } from "./check-import-plan";
import { buildSupplierIndex, linkSupplier, normalizeSupplierName } from "./supplier-match";
import { textToTable } from "./table-text";

const FIVE = ["מס' ספק,שם,ת. פרעון,מספר שיק,סכום", "101,ספק לדוגמה א,15/01/2027,5001,\"12,500.00\"", "102,ספק לדוגמה ב,20/01/2027,5002,800"].join("\n");
// שש עמודות: מספר התשלום יושב בעמודה שבה הסכום ישב במבנה הישן.
const SIX = ["רשימת שיקים", "שם\tמס' ספק\tת. פרעון\tמספר שיק\tפ. תשלום\tסכום", "ספק לדוגמה א\t101\t15/01/2027\t5001\t2000456789\t12,500.00", "ספק לדוגמה ב\t102\t20/01/2027\t5002\t2000456790\t800"].join("\n");

describe("parseChecksFile", () => {
  it("קורא קובץ של חמש עמודות", () => {
    const file = parseChecksFile(FIVE);
    expect(file.blocker).toBeNull();
    expect(file.rows).toHaveLength(2);
    expect(file.rows[0]).toMatchObject({ supplierCode: 101, partyName: "ספק לדוגמה א", dueDate: "2027-01-15", checkNumber: "5001", amount: 12500, paymentNumber: null, bankName: null });
  });

  it("שם הבנק נקרא כשיש עמודה כזאת, ונשאר ריק כשאין", () => {
    const file = parseChecksFile("שם ספק,ת. פרעון,מספר שיק,סכום,שם בנק\nספק לדוגמה א,15/01/2027,5001,800, בנק לדוגמה \nספק לדוגמה ב,20/01/2027,5002,900,");
    expect(file.blocker).toBeNull();
    expect(file.rows.map((r) => r.bankName)).toEqual(["בנק לדוגמה", null]);
    expect(parseChecksFile(SIX).rows[0]?.bankName).toBeNull();
  });

  it("בקובץ של שש עמודות הסכום נקרא מעמודת הסכום, לא ממספר התשלום", () => {
    const file = parseChecksFile(SIX);
    expect(file.blocker).toBeNull();
    expect(file.rows.map((r) => r.amount)).toEqual([12500, 800]);
    expect(file.rows[0]?.paymentNumber).toBe("2000456789");
  });

  it("סדר עמודות אחר לגמרי נקרא נכון, כי הזיהוי לפי כותרת", () => {
    const file = parseChecksFile("סכום;מספר שיק;שם ספק;תאריך פירעון\n800;5002;ספק לדוגמה ב;20.1.27");
    expect(file.rows[0]).toMatchObject({ amount: 800, checkNumber: "5002", partyName: "ספק לדוגמה ב", dueDate: "2027-01-20", supplierCode: null });
  });

  it("קובץ בלי כותרות מזוהות נדחה כולו", () => {
    const file = parseChecksFile("101,ספק לדוגמה א,15/01/2027,5001,12500");
    expect(file.rows).toEqual([]);
    expect(file.blocker).toContain("כותרות");
  });

  it("דוחה שורות עם סיבה, ומדלג על שורת סיכום", () => {
    const lines = [FIVE.split("\n")[0]!];
    for (let i = 0; i < 40; i++) lines.push(`101,ספק לדוגמה א,15/01/2027,${6000 + i},100`);
    lines.push("101,ספק לדוגמה א,32/01/2027,7001,100");
    lines.push("101,ספק לדוגמה א,15/01/2027,7002,2000456789");
    lines.push(",סה\"כ,,,4000");
    const file = parseChecksFile(lines.join("\n"));
    expect(file.rows).toHaveLength(40);
    expect(file.rejected.map((r) => r.reason)).toEqual(["תאריך פירעון לא מובן: 32/01/2027", "סכום לא סביר: מעל 10 מיליון ₪"]);
    expect(file.rejected[0]?.line).toBe(42);
    expect(file.blocker).toBeNull();
  });

  it("דוחה סכום אפס, סכום שלילי, סכום שאינו מספר, ושורה כפולה", () => {
    const head = FIVE.split("\n")[0]!;
    const file = parseChecksFile([head, "101,א,15/01/2027,1,0", "101,א,15/01/2027,2,-50", "101,א,15/01/2027,3,abc", "101,א,15/01/2027,4,10", "101,א,15/01/2027,4,10"].join("\n"));
    expect(file.rejected.map((r) => r.reason)).toEqual(["סכום אפס או שלילי", "סכום אפס או שלילי", "הסכום אינו מספר: abc", "השורה מופיעה פעמיים בקובץ"]);
  });

  it("חוסם קובץ שפחות מ-95% ממנו נקרא", () => {
    const head = FIVE.split("\n")[0]!;
    const file = parseChecksFile([head, "101,א,15/01/2027,1,100", "101,א,bad,2,100"].join("\n"));
    expect(file.blocker).toContain("1 מתוך 2");
  });

  it("חוסם קובץ שחציון הסכומים בו מעל מיליון: עמודת סכום שגויה", () => {
    const head = FIVE.split("\n")[0]!;
    const file = parseChecksFile([head, "101,א,15/01/2027,1,2500000", "101,א,16/01/2027,2,3100000", "101,א,17/01/2027,3,900"].join("\n"));
    expect(file.blocker).toContain("עמודת הסכום");
  });

  it("קורא טבלת HTML, כמו ש'אקסל' של קומקס נראה לעיתים", () => {
    const html = "<html><table><tr><td>שם</td><td>מס' ספק</td><td>ת. פרעון</td><td>מספר שיק</td><td>פ. תשלום</td><td>סכום</td></tr><tr><td>ספק &quot;א&quot;</td><td>101</td><td>15/01/2027</td><td>5001</td><td>77</td><td>1,250.00</td></tr></table></html>";
    const file = parseChecksFile(html);
    expect(file.rows[0]).toMatchObject({ partyName: 'ספק "א"', amount: 1250, paymentNumber: "77" });
  });

  it("קובץ אקסל בינארי או ריק: הודעה ברורה, בלי שורות", () => {
    expect(parseChecksFile("PK\u0003\u0004binary").blocker).toContain("CSV");
    expect(parseChecksFile("   ").blocker).toBe("הקובץ ריק.");
  });
});

describe("textToTable", () => {
  it("מירכאות בתוך שם (בע\"מ) לא שוברות את השורה", () => {
    const table = textToTable('שם,סכום\nספק לדוגמה בע"מ,100\n"שם, עם פסיק",200');
    expect(table.ok && table.rows).toEqual([["שם", "סכום"], ['ספק לדוגמה בע"מ', "100"], ["שם, עם פסיק", "200"]]);
  });
});

describe("קישור לספק", () => {
  const index = buildSupplierIndex([
    { id: 1, name: "ספק לדוגמה א", comaxCode: 101 },
    { id: 2, name: 'ספק לדוגמה ב בע"מ', comaxCode: null },
    { id: 3, name: "כפול", comaxCode: null },
    { id: 4, name: "כפול בעמ", comaxCode: 104 },
  ]);
  it("מנרמל סיומות", () => {
    expect(normalizeSupplierName('ספק לדוגמה ב בע"מ')).toBe("ספק לדוגמה ב");
    expect(normalizeSupplierName("ספק לדוגמה ב - מלאי")).toBe("ספק לדוגמה ב");
  });
  it("מספר קומקס גובר על שם", () => {
    expect(linkSupplier(index, { code: 101, name: "שם אחר לגמרי" })).toBe(1);
  });
  it("שם מדויק, ואז שם מנורמל", () => {
    expect(linkSupplier(index, { code: null, name: "ספק לדוגמה א" })).toBe(1);
    expect(linkSupplier(index, { code: 999, name: "ספק לדוגמה ב-מלאי" })).toBe(2);
  });
  it("שם שמתאים לשני ספקים, או לאף אחד, לא מקושר", () => {
    expect(linkSupplier(index, { code: null, name: 'כפול בע"מ' })).toBeNull();
    expect(linkSupplier(index, { code: null, name: "לא קיים" })).toBeNull();
  });
});

describe("importSummary", () => {
  it("מה שהמסד הכניס גובר על מה שנשלח", () => {
    expect(importSummary({ sent: 12, inserted: 10, protectedInPreview: 0, protectedByDatabase: 0 })).toBe("נשמרו 10 שיקים מהקובץ.");
    expect(importSummary({ sent: 1, inserted: null, protectedInPreview: 0, protectedByDatabase: null })).toBe("נשמר שיק אחד מהקובץ.");
  });
  it("שורות מוגנות: מה שדולג בתצוגה המקדימה ומה שהמסד הגן עליו", () => {
    expect(importSummary({ sent: 5, inserted: 4, protectedInPreview: 2, protectedByDatabase: 1 })).toBe(
      "נשמרו 4 שיקים מהקובץ. 3 שיקים ששינית ידנית נשארו כמו שהם.",
    );
    expect(importSummary({ sent: 5, inserted: 5, protectedInPreview: 1, protectedByDatabase: null })).toContain("שיק אחד ששינית ידנית נשאר כמו שהוא.");
  });
});

describe("planCheckImport", () => {
  const row = (over: Partial<LinkedCheckRow>): LinkedCheckRow => ({ line: 2, supplierCode: 101, supplierId: 1, partyName: "ספק לדוגמה א", amount: 1000, dueDate: "2027-01-15", issueDate: null, checkNumber: "5001", paymentNumber: null, bankName: null, ...over });
  const existing = (over: Partial<ExistingCheck>): ExistingCheck => ({ id: "1", source: "import", status: "pending", direction: "outgoing", editedManually: false, supplierId: 1, partyName: "ספק לדוגמה א", amount: 1000, dueDate: "2027-01-15", checkNumber: "5001", ...over });

  it("מסד ריק: הכול חדש", () => {
    const plan = planCheckImport([row({}), row({ checkNumber: "5002", amount: 250 })], []);
    expect(plan.added).toHaveLength(2);
    expect(plan.addedTotal).toBe(1250);
    expect(plan.toSend).toHaveLength(2);
    expect(plan.removed).toEqual([]);
  });

  it("שורה שזהה לשיק מיובא קיים נספרת כזהה ונשלחת, כי המסד מחליף אותו", () => {
    const plan = planCheckImport([row({})], [existing({})]);
    expect(plan.identical).toHaveLength(1);
    expect(plan.added).toEqual([]);
    expect(plan.toSend).toHaveLength(1);
    expect(plan.removed).toEqual([]);
  });

  it("שיק מיובא שלא נמצא בקובץ יימחק", () => {
    const plan = planCheckImport([row({ checkNumber: "5009" })], [existing({ id: "7", amount: 300 })]);
    expect(plan.removed.map((c) => c.id)).toEqual(["7"]);
    expect(plan.removedTotal).toBe(300);
  });

  it("שיק ידני לא נמחק ולא נדרס, גם כשהקובץ לא מכיל אותו", () => {
    const plan = planCheckImport([row({ checkNumber: "5009" })], [existing({ id: "m", source: "manual", checkNumber: "900" })]);
    expect(plan.removed).toEqual([]);
  });

  it("שיק מיובא שמשתמש דחה: השורה המקורית מהקובץ לא נשלחת, כדי שלא ייספר פעמיים", () => {
    const deferred = existing({ id: "d", editedManually: true, dueDate: "2027-02-28" });
    const plan = planCheckImport([row({})], [deferred]);
    expect(plan.protectedRows).toHaveLength(1);
    expect(plan.toSend).toEqual([]);
    expect(plan.added).toEqual([]);
    expect(plan.removed).toEqual([]);
  });

  it("שיק שבוטל ידנית לא חוזר מהקובץ", () => {
    const plan = planCheckImport([row({})], [existing({ status: "canceled", editedManually: true })]);
    expect(plan.toSend).toEqual([]);
    expect(plan.identical).toHaveLength(1);
  });

  it("אותו מספר שיק אצל ספק אחר אינו אותו שיק", () => {
    const plan = planCheckImport([row({ supplierId: 2 })], [existing({ editedManually: true, dueDate: "2027-02-28" })]);
    expect(plan.added).toHaveLength(1);
    expect(plan.protectedRows).toEqual([]);
  });

  it("שיקים בלי ספק מקושר מזוהים לפי שם מוטב מנורמל", () => {
    const plan = planCheckImport(
      [row({ supplierId: null, supplierCode: null, partyName: 'מוטב לדוגמה בע"מ' })],
      [existing({ source: "manual", supplierId: null, partyName: "מוטב לדוגמה", amount: 999 })],
    );
    expect(plan.protectedRows).toHaveLength(1);
    expect(plan.unlinked).toBe(1);
  });

  it("שיק נכנס לא מושפע מהייבוא", () => {
    const plan = planCheckImport([row({ checkNumber: "5009" })], [existing({ id: "in", direction: "incoming" })]);
    expect(plan.removed).toEqual([]);
  });
});
