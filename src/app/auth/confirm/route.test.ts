import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const verifyOtp = vi.fn();
const createServerSupabase = vi.fn(async () => ({ auth: { verifyOtp } }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: () => createServerSupabase() }));

import { GET } from "./route";

const ORIGIN = "https://compass.example";
const TOKEN = "3f9c1a7e5b2d4c6f8a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b";
const REJECTED = `${ORIGIN}/login?notice=link`;

const call = (query: string) => GET(new NextRequest(`${ORIGIN}/auth/confirm${query}`));
const session = { data: { session: { access_token: "x" }, user: { id: "u1" } }, error: null };

const logs = ["log", "info", "warn", "error", "debug"] as const;

beforeEach(() => {
  verifyOtp.mockReset();
  createServerSupabase.mockClear();
  for (const level of logs) vi.spyOn(console, level).mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("‎/auth/confirm: קישור תקין", () => {
  it.each(["invite", "recovery"] as const)("%s: מאמת מול Supabase ומפנה לקביעת הסיסמה", async (type) => {
    verifyOtp.mockResolvedValue(session);
    const response = await call(`?token_hash=${TOKEN}&type=${type}`);

    expect(verifyOtp).toHaveBeenCalledExactlyOnceWith({ type, token_hash: TOKEN });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/set-password`);
  });

  it("התגובה לא נשמרת במטמון, והכתובת עם האסימון לא נשלחת הלאה כ-Referer", async () => {
    verifyOtp.mockResolvedValue(session);
    const response = await call(`?token_hash=${TOKEN}&type=recovery`);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("האסימון לא מופיע בכתובת היעד, בכותרות או בגוף התגובה", async () => {
    verifyOtp.mockResolvedValue(session);
    const response = await call(`?token_hash=${TOKEN}&type=invite`);
    const headers = [...response.headers.entries()].flat().join("\n");
    expect(headers).not.toContain(TOKEN);
    expect(await response.text()).not.toContain(TOKEN);
  });
});

describe("‎/auth/confirm: אין הפניה פתוחה", () => {
  it.each([
    "next=https://evil.example/steal",
    "next=//evil.example",
    "next=/finance",
    "redirect_to=https://evil.example",
    "redirectTo=https://evil.example",
    "returnTo=%2F%2Fevil.example",
  ])("מתעלם מ-%s", async (extra) => {
    verifyOtp.mockResolvedValue(session);
    const ok = await call(`?token_hash=${TOKEN}&type=invite&${extra}`);
    expect(ok.headers.get("location")).toBe(`${ORIGIN}/set-password`);

    verifyOtp.mockResolvedValue({ data: { session: null, user: null }, error: { code: "otp_expired" } });
    const failed = await call(`?token_hash=${TOKEN}&type=invite&${extra}`);
    expect(failed.headers.get("location")).toBe(REJECTED);
  });
});

describe("‎/auth/confirm: כל כישלון מקבל אותה הפניה כללית", () => {
  it.each(["magiclink", "signup", "email", "email_change", "sms", "INVITE", ""])(
    "סוג שאינו invite או recovery (%s) נדחה בלי לפנות ל-Supabase",
    async (type) => {
      const response = await call(`?token_hash=${TOKEN}&type=${type}`);
      expect(response.headers.get("location")).toBe(REJECTED);
      expect(createServerSupabase).not.toHaveBeenCalled();
      expect(verifyOtp).not.toHaveBeenCalled();
    },
  );

  it.each(["", "?type=invite", "?type=recovery&token_hash=", "?token_hash=short&type=invite", `?token_hash=${TOKEN}`])(
    "אסימון או סוג חסרים (%s)",
    async (query) => {
      const response = await call(query);
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe(REJECTED);
      expect(verifyOtp).not.toHaveBeenCalled();
    },
  );

  it("אסימון עם תווים שאינם חלק מגיבוב נדחה בלי לפנות ל-Supabase", async () => {
    const response = await call(`?token_hash=${encodeURIComponent(`${TOKEN}<script>`)}&type=invite`);
    expect(response.headers.get("location")).toBe(REJECTED);
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it.each([
    ["פג תוקף", { data: { session: null, user: null }, error: { code: "otp_expired", message: `token ${TOKEN} expired` } }],
    ["כבר נוצל", { data: { session: null, user: null }, error: { code: "otp_expired", message: "Email link is invalid" } }],
    ["תשובה בלי session", { data: { session: null, user: null }, error: null }],
    ["תשובה ריקה", { data: null, error: null }],
  ])("verifyOtp נכשל (%s)", async (_name, result) => {
    verifyOtp.mockResolvedValue(result);
    const response = await call(`?token_hash=${TOKEN}&type=recovery`);
    expect(response.headers.get("location")).toBe(REJECTED);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("verifyOtp זורק (רשת, תקלה): אותה הפניה, בלי 500", async () => {
    verifyOtp.mockRejectedValue(new Error(`fetch failed for ${TOKEN}`));
    const response = await call(`?token_hash=${TOKEN}&type=invite`);
    expect(response.headers.get("location")).toBe(REJECTED);
  });

  it("ההודעה אינה חושפת את הסיבה, והאסימון לא חוזר בתגובה ולא נכתב ליומן", async () => {
    verifyOtp.mockResolvedValue({ data: { session: null, user: null }, error: { code: "otp_expired", message: `bad ${TOKEN}` } });
    const response = await call(`?token_hash=${TOKEN}&type=invite`);

    const location = response.headers.get("location") ?? "";
    expect(location).toBe(REJECTED);
    expect(location).not.toContain("expired");
    expect([...response.headers.entries()].flat().join("\n")).not.toContain(TOKEN);
    expect(await response.text()).not.toContain(TOKEN);

    for (const level of logs) {
      const printed = vi.mocked(console[level]).mock.calls.flat().map(String).join("\n");
      expect(printed).not.toContain(TOKEN);
    }
  });
});
