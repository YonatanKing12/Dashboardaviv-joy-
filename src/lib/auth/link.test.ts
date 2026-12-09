import { describe, expect, it } from "vitest";
import {
  LINK_SESSION_MAX_AGE_SECONDS,
  isLinkType,
  isRecentLinkSession,
  isTokenHash,
} from "./link";

const NOW = 1_800_000_000;

describe("סוג הקישור והאסימון", () => {
  it("מקבל רק invite ו-recovery", () => {
    expect(isLinkType("invite")).toBe(true);
    expect(isLinkType("recovery")).toBe(true);
    for (const other of ["magiclink", "signup", "email", "email_change", "sms", "INVITE", "", null, undefined, 1]) {
      expect(isLinkType(other)).toBe(false);
    }
  });

  it("מקבל גיבוב בצורה ש-Supabase שולח, ודוחה כל דבר אחר", () => {
    expect(isTokenHash("a".repeat(56))).toBe(true);
    expect(isTokenHash(`pkce_${"0123456789abcdef".repeat(4)}`)).toBe(true);
    expect(isTokenHash("")).toBe(false);
    expect(isTokenHash("short")).toBe(false);
    expect(isTokenHash("a".repeat(300))).toBe(false);
    expect(isTokenHash(`${"a".repeat(30)}/../x`)).toBe(false);
    expect(isTokenHash(`${"a".repeat(30)} b`)).toBe(false);
    expect(isTokenHash(null)).toBe(false);
  });
});

describe("session שנפתח מקישור", () => {
  const amr = (method: string, secondsAgo: number) => [{ method, timestamp: NOW - secondsAgo }];

  it("עובר: otp, recovery או invite מהדקות האחרונות", () => {
    expect(isRecentLinkSession(amr("otp", 5), NOW)).toBe(true);
    expect(isRecentLinkSession(amr("recovery", 60), NOW)).toBe(true);
    expect(isRecentLinkSession(amr("invite", LINK_SESSION_MAX_AGE_SECONDS), NOW)).toBe(true);
  });

  it("עובר גם אחרי אימות דו-שלבי באותו session", () => {
    const afterMfa = [
      { method: "totp", timestamp: NOW - 10 },
      { method: "otp", timestamp: NOW - 120 },
    ];
    expect(isRecentLinkSession(afterMfa, NOW)).toBe(true);
  });

  it("נדחה: כניסה בסיסמה, גם עם אימות דו-שלבי", () => {
    expect(isRecentLinkSession(amr("password", 5), NOW)).toBe(false);
    expect(
      isRecentLinkSession(
        [
          { method: "totp", timestamp: NOW - 5 },
          { method: "password", timestamp: NOW - 20 },
        ],
        NOW,
      ),
    ).toBe(false);
    expect(isRecentLinkSession(amr("magiclink", 5), NOW)).toBe(false);
    expect(isRecentLinkSession(amr("oauth", 5), NOW)).toBe(false);
  });

  it("נדחה: קישור ישן מדי, או זמן מהעתיד", () => {
    expect(isRecentLinkSession(amr("otp", LINK_SESSION_MAX_AGE_SECONDS + 1), NOW)).toBe(false);
    expect(isRecentLinkSession(amr("otp", 3 * 24 * 3600), NOW)).toBe(false);
    expect(isRecentLinkSession(amr("otp", -3600), NOW)).toBe(false);
  });

  it("נדחה: amr חסר או בצורה שאי אפשר לדעת ממנה מתי", () => {
    expect(isRecentLinkSession(undefined, NOW)).toBe(false);
    expect(isRecentLinkSession(null, NOW)).toBe(false);
    expect(isRecentLinkSession("otp", NOW)).toBe(false);
    expect(isRecentLinkSession([], NOW)).toBe(false);
    expect(isRecentLinkSession(["otp"], NOW)).toBe(false);
    expect(isRecentLinkSession([{ method: "otp" }], NOW)).toBe(false);
    expect(isRecentLinkSession([{ method: "otp", timestamp: String(NOW) }], NOW)).toBe(false);
    expect(isRecentLinkSession([{ method: "otp", timestamp: Number.NaN }], NOW)).toBe(false);
    expect(isRecentLinkSession([null], NOW)).toBe(false);
  });
});
