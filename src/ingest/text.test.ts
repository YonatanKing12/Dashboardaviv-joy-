import { describe, expect, it } from "vitest";
import { decodeFileBytes, isBlankText, parseComaxDate, parseDecimal, parseId, round2, splitLines } from "./text";

describe("decodeFileBytes", () => {
  it("קורא UTF-8 עם עברית", () => {
    const bytes = new TextEncoder().encode("1\tסניף א\r\n");
    expect(decodeFileBytes(bytes)).toEqual({ text: "1\tסניף א\r\n", encoding: "utf-8" });
  });

  it("מסיר BOM של UTF-8", () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x31, 0x09, 0x32]);
    expect(decodeFileBytes(bytes).text).toBe("1\t2");
  });

  it("נופל ל-Windows-1255 כשהבייטים אינם UTF-8 תקין", () => {
    // "שלום" ב-Windows-1255
    const bytes = new Uint8Array([0x37, 0x09, 0xf9, 0xec, 0xe5, 0xed]);
    expect(decodeFileBytes(bytes)).toEqual({ text: "7\tשלום", encoding: "windows-1255" });
  });

  it("מזהה UTF-16-LE לפי ה-BOM", () => {
    const bytes = new Uint8Array([0xff, 0xfe, 0x31, 0x00, 0x09, 0x00, 0xd0, 0x05]);
    expect(decodeFileBytes(bytes)).toEqual({ text: "1\tא", encoding: "utf-16le" });
  });

  it("מסיר תו NUL, ש-Postgres לא מקבל", () => {
    expect(decodeFileBytes(new Uint8Array([0x61, 0x00, 0x62])).text).toBe("ab");
  });
});

describe("splitLines", () => {
  it("מפצל לפי CRLF וטאב, מדלג על שורות ריקות ושומר מספר שורה פיזי", () => {
    expect(splitLines("1\ta\r\n\r\n2\t\tb\r\n")).toEqual([
      { lineNo: 1, fields: ["1", "a"] },
      { lineNo: 3, fields: ["2", "", "b"] },
    ]);
  });

  it("לא מתקן שדות: רווחים נשארים", () => {
    expect(splitLines(" 5 \t x")).toEqual([{ lineNo: 1, fields: [" 5 ", " x"] }]);
  });

  it("קובץ ריק או רווחים בלבד", () => {
    expect(isBlankText("")).toBe(true);
    expect(isBlankText("\r\n \r\n")).toBe(true);
    expect(isBlankText("1\t2")).toBe(false);
  });
});

describe("parseId", () => {
  it.each([
    ["12", 12],
    [" 7 ", 7],
    ["0", 0],
  ])("%s → %s", (input, expected) => expect(parseId(input)).toBe(expected));

  it.each(["", "-3", "1.0", "12a", "סה\"כ", undefined])("%s אינו מזהה", (input) => {
    expect(parseId(input)).toBeNull();
  });
});

describe("parseDecimal", () => {
  it.each([
    ["1.00", 1],
    [".00", 0],
    ["-3.0", -3],
    ["1050.0000", 1050],
    ["180", 180],
    [" 70.50 ", 70.5],
  ])("%s → %s", (input, expected) => expect(parseDecimal(input)).toBe(expected));

  it.each(["", "abc", "1,234.50", "1.2.3", "--1", "-", undefined])("%s אינו מספר", (input) => {
    expect(parseDecimal(input)).toBeNull();
  });
});

describe("parseComaxDate", () => {
  it.each([
    ["2026-08-12", "2026-08-12"],
    ["2026-08-11 11:38:00", "2026-08-11"],
    ["2026-08-11 11:38:00.000", "2026-08-11"],
    ["12/08/2026", "2026-08-12"],
    ["12.08.26", "2026-08-12"],
    ["1/2/2026", "2026-02-01"],
  ])("%s → %s", (input, expected) => expect(parseComaxDate(input)).toBe(expected));

  it.each(["", "2026-02-31", "31/02/2026", "2026-13-01", "אתמול", "20260812"])("%s אינו תאריך", (input) => {
    expect(parseComaxDate(input)).toBeNull();
  });
});

describe("round2", () => {
  it("מעגל לאגורות בלי טעויות של נקודה צפה", () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(round2(-12.345)).toBe(-12.34);
  });
});
