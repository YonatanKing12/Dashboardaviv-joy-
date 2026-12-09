import { describe, expect, it } from "vitest";
import { checkImei, cleanImei, imeiTail, passesLuhn } from "./imei";

// מספרי בדיקה מומצאים שעוברים Luhn. אינם מכשירים אמיתיים.
const VALID = "490154203237518";

describe("IMEI", () => {
  it("מקבל 15 ספרות עם ספרת ביקורת נכונה", () => {
    expect(checkImei(VALID)).toEqual({ ok: true, imei: VALID });
    expect(checkImei("356938035643809").ok).toBe(true);
  });

  it("מסיר רווחים, מקפים ולוכסנים לפני הבדיקה", () => {
    expect(cleanImei(" 49-015420 323751/8 ")).toBe(VALID);
    expect(checkImei("49 015420 323751 8")).toEqual({ ok: true, imei: VALID });
  });

  it("דוחה טעות בספרה אחת", () => {
    const r = checkImei("490154203237519");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("checksum");
  });

  it("דוחה החלפה של שתי ספרות סמוכות", () => {
    expect(checkImei("490154203237581").ok).toBe(false);
  });

  it("דוחה 14 ו-16 ספרות, ומדווח כמה הוקלדו", () => {
    const short = checkImei(VALID.slice(0, 14));
    expect(short.ok).toBe(false);
    if (!short.ok) {
      expect(short.reason).toBe("length");
      expect(short.message).toContain("14");
    }
    const long = checkImei(VALID + "0");
    if (!long.ok) expect(long.reason).toBe("length");
    expect(long.ok).toBe(false);
  });

  it("דוחה ריק ואותיות", () => {
    const empty = checkImei("   ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.reason).toBe("empty");
    const letters = checkImei("49015420323751A");
    if (!letters.ok) expect(letters.reason).toBe("not_digits");
    expect(letters.ok).toBe(false);
  });

  it("דוחה אותה ספרה 15 פעמים, גם כשהיא עוברת Luhn", () => {
    expect(passesLuhn("000000000000000")).toBe(true);
    expect(checkImei("000000000000000").ok).toBe(false);
    expect(checkImei("111111111111111").ok).toBe(false);
  });

  it("זנב לתצוגה", () => {
    expect(imeiTail(VALID)).toBe("7518");
    expect(imeiTail(null)).toBeNull();
  });
});
