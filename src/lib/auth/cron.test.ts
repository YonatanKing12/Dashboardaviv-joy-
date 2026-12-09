import { describe, expect, it } from "vitest";
import { isCronPath, isValidCronAuthorization } from "./cron";

const SECRET = "a-long-random-cron-secret-0123456789";

describe("בדיקת הסוד של cron", () => {
  it("מקבל את הסוד הנכון בכותרת Bearer", () => {
    expect(isValidCronAuthorization(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });

  it("דוחה סוד שגוי, גם באותו אורך וגם כשרק התו האחרון שונה", () => {
    expect(isValidCronAuthorization(`Bearer ${"x".repeat(SECRET.length)}`, SECRET)).toBe(false);
    expect(isValidCronAuthorization(`Bearer ${SECRET.slice(0, -1)}X`, SECRET)).toBe(false);
    expect(isValidCronAuthorization(`Bearer ${SECRET}extra`, SECRET)).toBe(false);
    expect(isValidCronAuthorization(`Bearer ${SECRET.slice(0, 10)}`, SECRET)).toBe(false);
  });

  it("דוחה בקשה בלי כותרת", () => {
    expect(isValidCronAuthorization(null, SECRET)).toBe(false);
    expect(isValidCronAuthorization(undefined, SECRET)).toBe(false);
    expect(isValidCronAuthorization("", SECRET)).toBe(false);
  });

  it("דוחה כותרת שאינה Bearer", () => {
    expect(isValidCronAuthorization(SECRET, SECRET)).toBe(false);
    expect(isValidCronAuthorization(`Basic ${SECRET}`, SECRET)).toBe(false);
    expect(isValidCronAuthorization(`bearer ${SECRET}`, SECRET)).toBe(false);
  });

  it("נכשל תמיד כשהסוד לא מוגדר, גם מול כותרת ריקה או 'undefined'", () => {
    for (const unset of [undefined, null, "", "   "]) {
      expect(isValidCronAuthorization("Bearer ", unset)).toBe(false);
      expect(isValidCronAuthorization("Bearer undefined", unset)).toBe(false);
      expect(isValidCronAuthorization("Bearer null", unset)).toBe(false);
      expect(isValidCronAuthorization(null, unset)).toBe(false);
      expect(isValidCronAuthorization(`Bearer ${SECRET}`, unset)).toBe(false);
    }
  });

  it("מזהה נתיבי cron בלבד", () => {
    expect(isCronPath("/api/cron")).toBe(true);
    expect(isCronPath("/api/cron/nightly")).toBe(true);
    expect(isCronPath("/api/cronjobs")).toBe(false);
    expect(isCronPath("/api/other")).toBe(false);
    expect(isCronPath("/")).toBe(false);
  });
});
