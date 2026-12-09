import { describe, expect, it } from "vitest";
import { belongsToFileDate, canReplaceDay, classifyLine, isPseudoItemCode } from "./row-policy";

describe("classifyLine", () => {
  it("שורת פירוט: שדה המפתח הוא מספר שלם", () => {
    expect(classifyLine(["3", "2026-11-08", "2873", "1.00", "180.00"])).toBe("detail");
  });

  it("שורה שכל שדותיה ריקים", () => {
    expect(classifyLine(["", " ", ""])).toBe("blank");
  });

  it("שורת סיכום: שדה המפתח ריק או טקסט", () => {
    expect(classifyLine(["", "", "", "25.00", "4,300.00"])).toBe("summary");
    expect(classifyLine(['סה"כ', "", "", "25.00", "4300.00"])).toBe("summary");
    expect(classifyLine(["Total", "", "", "25.00"])).toBe("summary");
  });

  it("שורת סיכום באמצע הקובץ מזוהה לפי התוכן, לא לפי המיקום", () => {
    const lines = [["3", "x"], ['סה"כ מחסן', "x"], ["4", "x"]];
    expect(lines.map((l) => classifyLine(l))).toEqual(["detail", "summary", "detail"]);
  });

  it("שדה מפתח שנראה כמו מספר פגום נדחה ולא מסונן בשקט", () => {
    expect(classifyLine(["12a", "x"])).toBe("malformed");
    expect(classifyLine(["-5", "x"])).toBe("malformed");
    expect(classifyLine(["3.0", "x"])).toBe("malformed");
  });

  it("אפשר לבחור שדה מפתח אחר", () => {
    expect(classifyLine(["x", "17"], 1)).toBe("detail");
  });
});

describe("פריטים חשבונאיים", () => {
  it("777777777 מסומן, גם עם רווחים", () => {
    expect(isPseudoItemCode("777777777")).toBe(true);
    expect(isPseudoItemCode(" 777777777 ")).toBe(true);
  });

  it("קוד רגיל, קוד ריק, והקוד 3 (שלא אושר) אינם מסומנים", () => {
    expect(isPseudoItemCode("7290001234567")).toBe(false);
    expect(isPseudoItemCode(null)).toBe(false);
    expect(isPseudoItemCode("3")).toBe(false);
  });
});

describe("החלפת יום", () => {
  it("קובץ בלי אף שורה תקינה לא מחליף יום קיים", () => {
    expect(canReplaceDay(0)).toBe(false);
    expect(canReplaceDay(1)).toBe(true);
  });

  it("שורה שייכת לקובץ רק בתאריך הקובץ", () => {
    expect(belongsToFileDate("2026-11-08", "2026-11-08")).toBe(true);
    expect(belongsToFileDate("2026-11-07", "2026-11-08")).toBe(false);
  });
});
