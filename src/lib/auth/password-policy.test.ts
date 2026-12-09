import { describe, expect, it } from "vitest";
import { checkNewPassword } from "./password-policy";

const EMAIL = "dana.levi@example.com";
const check = (password: unknown, confirm: unknown = password, email: string | null = EMAIL) =>
  checkNewPassword({ password, confirm, email });

describe("כללי הסיסמה", () => {
  it("מקבל סיסמה ארוכה, בלי לדרוש אות גדולה, ספרה או סימן", () => {
    expect(check("correct horse battery")).toEqual({ ok: true, password: "correct horse battery" });
    expect(check("abcdefghijkl")).toEqual({ ok: true, password: "abcdefghijkl" });
    expect(check("סוס נכון סוללה מהדק")).toMatchObject({ ok: true });
  });

  it("לא חותך ולא משנה את הסיסמה", () => {
    expect(check("  spaces around it  ")).toEqual({ ok: true, password: "  spaces around it  " });
  });

  it("דוחה סיסמה קצרה מ-12 תווים", () => {
    expect(check("abcdefghijk")).toMatchObject({ ok: false, field: "password" });
    expect(check("")).toMatchObject({ ok: false, field: "password" });
  });

  it("דוחה ספרות בלבד, בכל אורך", () => {
    expect(check("123456789012")).toMatchObject({ ok: false, field: "password" });
    expect(check("0501234567890123")).toMatchObject({ ok: false, field: "password" });
    expect(check("12345678901a")).toMatchObject({ ok: true });
  });

  it("דוחה את כתובת האימייל, גם באותיות גדולות או עם רווחים", () => {
    expect(check(EMAIL)).toMatchObject({ ok: false, field: "password" });
    expect(check("Dana.Levi@Example.com")).toMatchObject({ ok: false, field: "password" });
    expect(check(` ${EMAIL} `)).toMatchObject({ ok: false, field: "password" });
    expect(check(EMAIL, EMAIL, null)).toMatchObject({ ok: true });
  });

  it("דוחה סיסמה ארוכה מ-72 בתים", () => {
    expect(check("a".repeat(72))).toMatchObject({ ok: true });
    expect(check("a".repeat(73))).toMatchObject({ ok: false, field: "password" });
    expect(check("א".repeat(37))).toMatchObject({ ok: false, field: "password" });
  });

  it("דוחה כששתי ההקלדות לא זהות", () => {
    expect(check("correct horse battery", "correct horse batterY")).toMatchObject({ ok: false, field: "confirm" });
    expect(check("correct horse battery", "")).toMatchObject({ ok: false, field: "confirm" });
  });

  it("דוחה קלט שאינו טקסט", () => {
    expect(check(null)).toMatchObject({ ok: false, field: "password" });
    expect(check(undefined)).toMatchObject({ ok: false, field: "password" });
    expect(check("correct horse battery", null)).toMatchObject({ ok: false, field: "confirm" });
  });
});
