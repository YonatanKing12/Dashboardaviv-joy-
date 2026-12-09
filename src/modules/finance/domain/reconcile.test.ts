import { describe, expect, it } from "vitest";
import { normalizeRef, reconcile, type ReconRow } from "./reconcile";
import { parseStatementFile } from "./statement-file";

let n = 0;
const r = (date: string, amount: number, ref: string | null = null): ReconRow => ({ id: `r${++n}`, date, amount, ref, description: null });

describe("normalizeRef", () => {
  it("מסיר תווים שאינם אות או ספרה ואפסים מובילים", () => {
    expect(normalizeRef("INV-00123/A")).toBe("inv00123a");
    expect(normalizeRef("000456")).toBe("456");
    expect(normalizeRef(null)).toBe("");
  });
});

describe("reconcile", () => {
  it("מתאים לפי מספר חשבונית, גם כשהכתיב שונה", () => {
    const res = reconcile([r("2026-10-03", 1500, "00123")], [r("2026-11-20", 1500.4, "123")]);
    expect(res.matched).toHaveLength(1);
    expect(res.matched[0]?.by).toBe("ref");
    expect(res.missingOurs).toEqual([]);
    expect(res.missingTheirs).toEqual([]);
  });

  it("בלי מספר: מתאים לפי חודש וסכום, בסף של שקל", () => {
    const res = reconcile([r("2026-10-03", 800)], [r("2026-10-28", 801)]);
    expect(res.matched[0]?.by).toBe("month_amount");
  });

  it("הפרש מעל שקל, או חודש אחר, אינו התאמה", () => {
    expect(reconcile([r("2026-10-03", 800)], [r("2026-10-28", 801.5)]).matched).toEqual([]);
    expect(reconcile([r("2026-10-31", 800)], [r("2026-11-01", 800)]).matched).toEqual([]);
  });

  // מיפוי 02, בעיה 11: במערכת הישנה שתי שורות עם אותו חודש וסכום נדרסו לאחת.
  it("שתי שורות זהות אצלנו ואחת אצל הספק: אחת תואמת, השנייה חסרה אצלו", () => {
    const res = reconcile([r("2026-10-03", 500), r("2026-10-17", 500)], [r("2026-10-05", 500)]);
    expect(res.matched).toHaveLength(1);
    expect(res.missingTheirs).toHaveLength(1);
    expect(res.matched[0]?.ours.date).toBe("2026-10-03");
  });

  it("שורה שלנו לא מתאימה לשתי שורות של הספק", () => {
    const res = reconcile([r("2026-10-03", 500, "77")], [r("2026-10-05", 500, "77"), r("2026-10-06", 500, "77")]);
    expect(res.matched).toHaveLength(1);
    expect(res.missingOurs).toHaveLength(1);
  });

  it("שלוש מול שלוש עם אותו סכום: שלוש התאמות, אחת לאחת", () => {
    const ours = [r("2026-10-01", 100), r("2026-10-02", 100), r("2026-10-03", 100)];
    const theirs = [r("2026-10-11", 100), r("2026-10-12", 100), r("2026-10-13", 100)];
    const res = reconcile(ours, theirs);
    expect(res.matched).toHaveLength(3);
    expect(new Set(res.matched.map((p) => p.ours.id)).size).toBe(3);
    expect(new Set(res.matched.map((p) => p.theirs.id)).size).toBe(3);
  });

  it("חשבונית ותשלום באותו סכום אינם אותה תנועה", () => {
    const res = reconcile([r("2026-10-03", -500)], [r("2026-10-05", 500)]);
    expect(res.matched).toEqual([]);
    expect(res.missingOurs).toHaveLength(1);
    expect(res.missingTheirs).toHaveLength(1);
  });

  it("אותו מספר, סכום אחר: סכום שונה, עם ההפרש", () => {
    const res = reconcile([r("2026-10-03", 1000, "A5")], [r("2026-10-03", 1250, "a-5")]);
    expect(res.amountDiff).toHaveLength(1);
    expect(res.amountDiff[0]?.diff).toBe(250);
    expect(res.totals.amountDiff).toBe(250);
  });

  it("התאמה מדויקת לפי מספר גוברת על שורה אחרת עם אותו מספר וסכום שונה", () => {
    const res = reconcile([r("2026-10-03", 900, "5"), r("2026-10-04", 1000, "5")], [r("2026-10-09", 1000, "5")]);
    expect(res.matched[0]?.ours.amount).toBe(1000);
    expect(res.missingTheirs.map((x) => x.amount)).toEqual([900]);
  });

  it("שורה עם מספר שלא נמצא עדיין יכולה להתאים לפי חודש וסכום", () => {
    const res = reconcile([r("2026-10-03", -2000, "CHK881")], [r("2026-10-04", -2000, "קבלה 12")]);
    expect(res.matched[0]?.by).toBe("month_amount");
  });

  it("מסכם מה חסר בכל צד", () => {
    const res = reconcile([r("2026-10-03", 300), r("2026-09-03", -100)], [r("2026-08-01", 700), r("2026-08-02", 50)]);
    expect(res.totals).toEqual({ missingOurs: 750, missingTheirs: 200, amountDiff: 0 });
  });

  it("רשימות ריקות", () => {
    expect(reconcile([], []).matched).toEqual([]);
  });
});

describe("parseStatementFile", () => {
  it("קורא חובה וזכות, ולוקח את יתרת הסגירה מעמודת היתרה ולא מהסכום הגדול בשורה", () => {
    const file = parseStatementFile(
      ["תאריך,אסמכתא,פרטים,חובה,זכות,יתרה", "01/10/2026,,יתרת פתיחה,,,5000", "03/10/2026,1001,חשבונית מס,1200.00,,6200", "15/10/2026,88,קבלה,,2000,4200", ",,סה\"כ,1200,2000,4200"].join("\n"),
    );
    expect(file.blocker).toBeNull();
    expect(file.rows.map((x) => [x.date, x.ref, x.amount])).toEqual([
      ["2026-10-03", "1001", 1200],
      ["2026-10-15", "88", -2000],
    ]);
    expect(file.openingBalance).toBe(5000);
    expect(file.closingBalance).toBe(4200);
    expect(file.closingFrom).toBe("column");
  });

  it("עמודת סכום אחת: הסימן מהקובץ, וזיכוי חיובי הופך לשלילי", () => {
    const file = parseStatementFile("תאריך\tמספר חשבונית\tסוג\tסכום\n03/10/2026\t1001\tחשבונית מס\t1,200\n05/10/2026\t1002\tזיכוי\t200\n06/10/2026\t1003\tחשבונית\t(50)");
    expect(file.rows.map((x) => x.amount)).toEqual([1200, -200, -50]);
    expect(file.closingBalance).toBe(950);
    expect(file.closingFrom).toBe("sum");
  });

  it("שורה עם סכום ובלי תאריך נדחית עם סיבה", () => {
    const file = parseStatementFile("תאריך,סכום\n03/10/2026,100\nלא תאריך,200");
    expect(file.rejected).toHaveLength(1);
    expect(file.rejected[0]?.reason).toContain("תאריך");
  });

  it("קובץ בלי כותרות, או בלי תנועות, נחסם", () => {
    expect(parseStatementFile("סתם,טקסט\n1,2").blocker).toContain("כותרות");
    expect(parseStatementFile("תאריך,סכום").blocker).toBe("לא נמצאו תנועות בקובץ.");
    expect(parseStatementFile("%PDF-1.7").blocker).toContain("PDF");
  });
});
