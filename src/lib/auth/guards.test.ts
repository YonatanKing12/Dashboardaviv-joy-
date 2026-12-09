/**
 * השומרים מול session שנפתח מקישור באימייל (הזמנה או איפוס סיסמה).
 *
 * מה שנבדק כאן הוא שכבת האפליקציה. הכלל במסד (app.session_is_trusted, הגירה 0003)
 * נבדק בנפרד: בעלים או מנהל שה-JWT שלהם אינו aal2 לא מקבלים שורה אחת.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
}));

type Claims = Record<string, unknown> | null;
type Row = Record<string, unknown> | null;
const state: { claims: Claims; claimsThrow: boolean; row: Row } = { claims: null, claimsThrow: false, row: null };

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    auth: {
      getClaims: async () => {
        if (state.claimsThrow) throw new Error("jwks unreachable");
        return state.claims ? { data: { claims: state.claims }, error: null } : { data: null, error: null };
      },
    },
    schema: () => ({
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.row, error: null }) }) }),
      }),
    }),
  }),
}));

import { requireLinkSession, requireModule, requireUser } from "./guards";

const USER = "00000000-0000-4000-8000-000000000001";
const now = () => Math.floor(Date.now() / 1000);
const redirected = (promise: Promise<unknown>, path: string) =>
  expect(promise).rejects.toMatchObject({ message: `REDIRECT:${path}` });

/** ה-JWT ש-Supabase מנפיק אחרי verifyOtp: רמת aal1, ושיטת הכניסה otp. */
const linkClaims = (over: Record<string, unknown> = {}) => ({
  sub: USER,
  email: "dana@example.com",
  aal: "aal1",
  amr: [{ method: "otp", timestamp: now() - 30 }],
  ...over,
});

const row = (role: string, over: Record<string, unknown> = {}) => ({
  user_id: USER,
  role,
  store_id: role === "manager" || role === "agent" ? 3 : null,
  employee_id: role === "agent" ? 17 : null,
  display_name: "דנה לדוגמה",
  is_active: true,
  ...over,
});

beforeEach(() => {
  state.claims = null;
  state.claimsThrow = false;
  state.row = null;
});

describe("requireLinkSession", () => {
  it("עובר: session שנפתח מקישור לפני רגע, גם בלי שורה ב-app_users", async () => {
    state.claims = linkClaims();
    await expect(requireLinkSession()).resolves.toEqual({
      userId: USER,
      email: "dana@example.com",
      assuranceLevel: "aal1",
    });
  });

  it("עובר: אותו session אחרי אימות דו-שלבי (aal2)", async () => {
    state.claims = linkClaims({
      aal: "aal2",
      amr: [
        { method: "totp", timestamp: now() - 5 },
        { method: "otp", timestamp: now() - 90 },
      ],
    });
    await expect(requireLinkSession()).resolves.toMatchObject({ assuranceLevel: "aal2" });
  });

  it("בלי session: לכניסה", async () => {
    await redirected(requireLinkSession(), "/login");
  });

  it("אימות ה-JWT נכשל: חוסם, לא פותח", async () => {
    state.claimsThrow = true;
    await redirected(requireLinkSession(), "/login");
  });

  it("כניסה רגילה בסיסמה לא עוברת, גם לבעלים אחרי אימות דו-שלבי", async () => {
    state.claims = linkClaims({ amr: [{ method: "password", timestamp: now() - 30 }] });
    await redirected(requireLinkSession(), "/");

    state.claims = linkClaims({
      aal: "aal2",
      amr: [
        { method: "totp", timestamp: now() - 10 },
        { method: "password", timestamp: now() - 30 },
      ],
    });
    await redirected(requireLinkSession(), "/");
  });

  it("קישור שנפתח מזמן לא עובר", async () => {
    state.claims = linkClaims({ amr: [{ method: "otp", timestamp: now() - 31 * 60 }] });
    await redirected(requireLinkSession(), "/");
  });

  it("JWT בלי amr, או עם amr בלי זמנים, לא עובר", async () => {
    state.claims = linkClaims({ amr: undefined });
    await redirected(requireLinkSession(), "/");
    state.claims = linkClaims({ amr: ["otp"] });
    await redirected(requireLinkSession(), "/");
  });
});

describe("איפוס סיסמה לא עוקף אימות דו-שלבי", () => {
  it.each(["owner", "manager"])("%s עם session מקישור (aal1) נשלח לאימות דו-שלבי, לא לנתונים", async (role) => {
    state.claims = linkClaims();
    state.row = row(role);
    await redirected(requireUser(), "/login/mfa");
    await redirected(requireModule("dashboard"), "/login/mfa");
  });

  it("רמת האימות נקראת מה-JWT בלבד: כל ערך שאינו aal2 נחשב aal1", async () => {
    state.row = row("owner");
    for (const aal of [undefined, "", "aal3", "AAL2", true]) {
      state.claims = linkClaims({ aal });
      await redirected(requireUser(), "/login/mfa");
    }
  });

  it("בעלים עובר רק אחרי קוד (aal2)", async () => {
    state.claims = linkClaims({ aal: "aal2" });
    state.row = row("owner");
    await expect(requireUser()).resolves.toMatchObject({ role: "owner", assuranceLevel: "aal2" });
  });

  it("מסך הקוד עצמו נפתח ל-session מקישור (allowPendingMfa), ורק הוא", async () => {
    state.claims = linkClaims();
    state.row = row("manager");
    await expect(requireUser({ allowPendingMfa: true })).resolves.toMatchObject({ assuranceLevel: "aal1" });
  });

  it("תפקיד בלי חובת אימות דו-שלבי ממשיך למסך שלו", async () => {
    state.claims = linkClaims();
    state.row = row("agent");
    await expect(requireUser()).resolves.toMatchObject({ role: "agent" });
  });

  it("מוזמן שעוד לא אושר (אין שורה), או משתמש מושבת: ל'אין הרשאה', לא לשגיאה", async () => {
    state.claims = linkClaims();
    state.row = null;
    await redirected(requireUser(), "/forbidden");
    state.row = row("owner", { is_active: false });
    await redirected(requireUser(), "/forbidden");
  });
});
