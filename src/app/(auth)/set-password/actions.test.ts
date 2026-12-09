import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
}));

const USER = "00000000-0000-4000-8000-000000000001";
const EMAIL = "dana@example.com";
const GOOD = "correct horse battery";

type Factor = { id: string; factor_type: string; status: string };
type AppUser = { role: string; is_active: boolean } | null;

const world = {
  claims: null as Record<string, unknown> | null,
  factors: [] as Factor[],
  factorsError: false,
  appUser: null as AppUser,
};
const calls: string[] = [];

const updateUser = vi.fn();
const signOut = vi.fn();
const rpc = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    auth: {
      getClaims: async () => (world.claims ? { data: { claims: world.claims }, error: null } : { data: null, error: null }),
      updateUser: (...args: unknown[]) => {
        calls.push("updateUser");
        return updateUser(...args);
      },
      signOut: (...args: unknown[]) => {
        calls.push("signOut");
        return signOut(...args);
      },
      mfa: {
        listFactors: async () =>
          world.factorsError
            ? { data: null, error: { message: "unreachable" } }
            : { data: { all: world.factors, totp: world.factors.filter((f) => f.factor_type === "totp") }, error: null },
      },
    },
    schema: () => ({
      rpc: (...args: unknown[]) => {
        calls.push("audit");
        return rpc(...args);
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: world.appUser
                ? { user_id: USER, store_id: null, employee_id: null, display_name: "דנה", ...world.appUser }
                : null,
              error: null,
            }),
          }),
        }),
      }),
    }),
  }),
}));

import { setPassword, type SetPasswordState } from "./actions";

const now = () => Math.floor(Date.now() / 1000);
const INITIAL: SetPasswordState = { error: null };
const VERIFIED: Factor = { id: "f1", factor_type: "totp", status: "verified" };
const MFA_FIRST = "/login/mfa?next=set-password";

const form = (password: string | null = GOOD, confirm: string | null = password) => {
  const data = new FormData();
  if (password !== null) data.set("password", password);
  if (confirm !== null) data.set("confirm", confirm);
  return data;
};
const submit = (data: FormData = form()) => setPassword(INITIAL, data);
const redirected = (promise: Promise<unknown>, path: string) =>
  expect(promise).rejects.toMatchObject({ message: `REDIRECT:${path}` });

/** ה-session אחרי ‎/auth/confirm: נפתח ב-verifyOtp לפני רגע, ברמת aal1. */
const linkSession = (over: Record<string, unknown> = {}) => ({
  sub: USER,
  email: EMAIL,
  aal: "aal1",
  amr: [{ method: "otp", timestamp: now() - 20 }],
  ...over,
});
const afterMfa = () =>
  linkSession({
    aal: "aal2",
    amr: [
      { method: "totp", timestamp: now() - 5 },
      { method: "otp", timestamp: now() - 60 },
    ],
  });

beforeEach(() => {
  world.claims = linkSession();
  world.factors = [];
  world.factorsError = false;
  world.appUser = null;
  calls.length = 0;
  updateUser.mockReset().mockResolvedValue({ data: { user: { id: USER } }, error: null });
  signOut.mockReset().mockResolvedValue({ error: null });
  rpc.mockReset().mockResolvedValue({ data: 1, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("setPassword: מי רשאי", () => {
  it("בלי session: לכניסה, והסיסמה לא נשמרת", async () => {
    world.claims = null;
    await redirected(submit(), "/login");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("משתמש שנכנס בסיסמה (בלי קישור) נדחה, גם בעלים אחרי אימות דו-שלבי", async () => {
    world.claims = linkSession({ amr: [{ method: "password", timestamp: now() - 20 }] });
    await redirected(submit(), "/");

    world.appUser = { role: "owner", is_active: true };
    world.claims = linkSession({
      aal: "aal2",
      amr: [
        { method: "totp", timestamp: now() - 5 },
        { method: "password", timestamp: now() - 20 },
      ],
    });
    await redirected(submit(), "/");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("קישור שנפתח לפני יותר מחצי שעה נדחה", async () => {
    world.claims = linkSession({ amr: [{ method: "otp", timestamp: now() - 31 * 60 }] });
    await redirected(submit(), "/");
    expect(updateUser).not.toHaveBeenCalled();
  });
});

describe("setPassword: כללי הסיסמה נאכפים בשרת", () => {
  it.each([
    ["קצרה מ-12 תווים", "short pass", "password"],
    ["ספרות בלבד", "123456789012345", "password"],
    ["כתובת האימייל", "Dana@Example.com", "password"],
    ["ארוכה מ-72 בתים", "a".repeat(73), "password"],
  ])("%s", async (_name, password, field) => {
    const result = await submit(form(password));
    expect(result.field?.name).toBe(field);
    expect(result.field?.message).toBeTruthy();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("שתי ההקלדות לא זהות", async () => {
    const result = await submit(form(GOOD, `${GOOD}!`));
    expect(result.field?.name).toBe("confirm");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("שדות חסרים", async () => {
    expect((await submit(form(null, null))).field?.name).toBe("password");
    expect((await submit(form(GOOD, null))).field?.name).toBe("confirm");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("הסיסמה לא חוזרת בתשובה", async () => {
    const result = await submit(form("123456789012345"));
    expect(JSON.stringify(result)).not.toContain("123456789012345");
  });
});

describe("setPassword: הצלחה", () => {
  it("מוזמן שעוד לא אושר: שומר, מנתק sessions אחרים, וממשיך למסלול הרגיל", async () => {
    await redirected(submit(), "/");

    expect(updateUser).toHaveBeenCalledExactlyOnceWith({ password: GOOD });
    expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: "others" });
    expect(calls).toEqual(["updateUser", "signOut"]);
    // בלי שורה ב-app_users המסד דוחה כתיבה ליומן, ולכן לא מנסים.
    expect(rpc).not.toHaveBeenCalled();
  });

  it("סוכן (תפקיד בלי חובת אימות דו-שלבי): נרשם ביומן, בלי הסיסמה", async () => {
    world.appUser = { role: "agent", is_active: true };
    await redirected(submit(), "/");

    expect(calls).toEqual(["updateUser", "signOut", "audit"]);
    expect(rpc).toHaveBeenCalledExactlyOnceWith(
      "write_audit",
      expect.objectContaining({ p_action: "password.set", p_entity: "auth.users", p_entity_id: USER }),
    );
    expect(JSON.stringify(rpc.mock.calls)).not.toContain(GOOD);
  });

  it("בעלים חדש בלי אפליקציית אימות (aal1): שומר וממשיך ל-'/', שם requireUser שולח להגדרת האימות", async () => {
    world.appUser = { role: "owner", is_active: true };
    await redirected(submit(), "/");
    expect(updateUser).toHaveBeenCalledOnce();
    // ב-aal1 המסד לא מזהה את הבעלים כבעל תפקיד, ולכן אין רישום ביומן של המערכת.
    expect(rpc).not.toHaveBeenCalled();
  });

  it("רישום ביומן שנכשל לא מבטל סיסמה שכבר נשמרה", async () => {
    world.appUser = { role: "buyer", is_active: true };
    rpc.mockResolvedValue({ data: null, error: { message: "no active role" } });
    await redirected(submit(), "/");
    expect(updateUser).toHaveBeenCalledOnce();
  });

  it("ניתוק שאר ה-sessions שנכשל לא מבטל סיסמה שכבר נשמרה", async () => {
    signOut.mockRejectedValue(new Error("network"));
    await redirected(submit(), "/");
  });
});

describe("setPassword: אימות דו-שלבי קודם לסיסמה", () => {
  it("מי שהפעיל אפליקציית אימות ועוד לא הקליד קוד נשלח למסך הקוד, והסיסמה לא נשמרת", async () => {
    world.appUser = { role: "owner", is_active: true };
    world.factors = [VERIFIED];
    await redirected(submit(), MFA_FIRST);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("אותו משתמש אחרי הקוד (aal2): שומר, נרשם ביומן, וממשיך", async () => {
    world.appUser = { role: "owner", is_active: true };
    world.factors = [VERIFIED];
    world.claims = afterMfa();
    await redirected(submit(), "/");
    expect(updateUser).toHaveBeenCalledExactlyOnceWith({ password: GOOD });
    expect(rpc).toHaveBeenCalledOnce();
  });

  it("גורם שעוד לא אומת (רישום שלא הושלם) לא חוסם", async () => {
    world.factors = [{ id: "f2", factor_type: "totp", status: "unverified" }];
    await redirected(submit(), "/");
    expect(updateUser).toHaveBeenCalledOnce();
  });

  it("אי אפשר לקרוא את רשימת הגורמים: לא שומרים", async () => {
    world.factorsError = true;
    const result = await submit();
    expect(result.error).toBeTruthy();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("Supabase דוחה בגלל רמת אימות (insufficient_aal): למסך הקוד", async () => {
    updateUser.mockResolvedValue({ data: { user: null }, error: { code: "insufficient_aal", message: "AAL2 required" } });
    await redirected(submit(), MFA_FIRST);
    expect(signOut).not.toHaveBeenCalled();
  });
});

describe("setPassword: שגיאות מ-Supabase", () => {
  it.each([
    ["same_password", "password"],
    ["weak_password", "password"],
  ])("%s: הודעה ליד השדה", async (code, field) => {
    updateUser.mockResolvedValue({ data: { user: null }, error: { code, message: "raw server text" } });
    const result = await submit();
    expect(result.field?.name).toBe(field);
    expect(JSON.stringify(result)).not.toContain("raw server text");
    expect(signOut).not.toHaveBeenCalled();
  });

  it.each(["reauthentication_needed", "session_not_found", "unexpected_failure", undefined])(
    "%s: הודעה כללית, בלי הטקסט של השרת ובלי להמשיך",
    async (code) => {
      updateUser.mockResolvedValue({ data: { user: null }, error: { code, message: "raw server text" } });
      const result = await submit();
      expect(result.error).toBeTruthy();
      expect(JSON.stringify(result)).not.toContain("raw server text");
      expect(signOut).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
    },
  );
});
