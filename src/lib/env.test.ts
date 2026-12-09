import { describe, expect, it } from "vitest";
import { EnvError, getServerEnv, parsePublicEnv, parseServerEnv, publicEnv } from "./env";

const VALID = {
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable",
  SUPABASE_SECRET_KEY: "secret-value",
  CRON_SECRET: "x".repeat(32),
};

function errorOf(run: () => unknown): EnvError {
  try {
    run();
  } catch (error) {
    if (error instanceof EnvError) return error;
    throw error;
  }
  throw new Error("ציפינו ל-EnvError, אבל האימות עבר");
}

describe("env", () => {
  it("מקבל הגדרה מלאה ותקינה", () => {
    expect(parseServerEnv(VALID)).toEqual(VALID);
  });

  it.each(Object.keys(VALID))("נכשל כש-%s חסר, ונוקב בשמו", (name) => {
    const error = errorOf(() => parseServerEnv({ ...VALID, [name]: undefined }));
    expect(error.message).toContain(`${name}: חסר`);
  });

  it("מחרוזת ריקה או רווחים נחשבים חסרים", () => {
    expect(errorOf(() => parseServerEnv({ ...VALID, CRON_SECRET: "" })).message).toContain("CRON_SECRET: חסר");
    expect(errorOf(() => parseServerEnv({ ...VALID, SUPABASE_SECRET_KEY: "   " })).message).toContain(
      "SUPABASE_SECRET_KEY: חסר",
    );
  });

  it("מדווח על כל המשתנים החסרים בבת אחת", () => {
    const error = errorOf(() => parseServerEnv({}));
    for (const name of Object.keys(VALID)) expect(error.message).toContain(name);
  });

  it("דוחה CRON_SECRET קצר מ-32 תווים", () => {
    expect(errorOf(() => parseServerEnv({ ...VALID, CRON_SECRET: "short" })).message).toContain("CRON_SECRET");
  });

  it("דוחה כתובת Supabase שאינה כתובת", () => {
    expect(errorOf(() => parseServerEnv({ ...VALID, NEXT_PUBLIC_SUPABASE_URL: "not-a-url" })).message).toContain(
      "NEXT_PUBLIC_SUPABASE_URL",
    );
  });

  it("הודעת השגיאה לא מדליפה ערכים של סודות", () => {
    const secret = "super-secret-value-that-must-not-leak";
    const error = errorOf(() => parseServerEnv({ ...VALID, SUPABASE_SECRET_KEY: secret, CRON_SECRET: "short-one" }));
    expect(error.message).not.toContain(secret);
    expect(error.message).not.toContain("short-one");
  });

  it("ההגדרה הציבורית לא דורשת סודות ולא מחזירה אותם", () => {
    const parsed = parsePublicEnv(VALID);
    expect(Object.keys(parsed).sort()).toEqual(["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_URL"]);
  });

  it("נטען מ-.env.test בזמן הבדיקות, דרך אותו אימות", () => {
    expect(publicEnv.NEXT_PUBLIC_SUPABASE_URL).toBe(process.env.NEXT_PUBLIC_SUPABASE_URL);
    expect(getServerEnv().CRON_SECRET.length).toBeGreaterThanOrEqual(32);
  });
});
