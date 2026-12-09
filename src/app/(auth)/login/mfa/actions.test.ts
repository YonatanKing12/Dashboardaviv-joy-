import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
}));

const challengeAndVerify = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({ auth: { mfa: { challengeAndVerify } } }),
}));

const requireUser = vi.fn();
vi.mock("@/lib/auth/guards", () => ({ requireUser: (...args: unknown[]) => requireUser(...args) }));

import { verifyCode } from "./actions";

const form = (next?: string) => {
  const data = new FormData();
  data.set("factorId", "factor-1");
  data.set("code", "123 456");
  if (next !== undefined) data.set("next", next);
  return data;
};
const redirected = (promise: Promise<unknown>, path: string) =>
  expect(promise).rejects.toMatchObject({ message: `REDIRECT:${path}` });

beforeEach(() => {
  requireUser.mockReset().mockResolvedValue({ id: "u1", role: "owner", assuranceLevel: "aal1" });
  challengeAndVerify.mockReset().mockResolvedValue({ data: {}, error: null });
});

describe("verifyCode: לאן ממשיכים אחרי הקוד", () => {
  it("כניסה רגילה: למסך הבית של התפקיד", async () => {
    await redirected(verifyCode({ error: null }, form()), "/");
    expect(requireUser).toHaveBeenCalledWith({ allowPendingMfa: true });
    expect(challengeAndVerify).toHaveBeenCalledExactlyOnceWith({ factorId: "factor-1", code: "123456" });
  });

  it("באמצע איפוס סיסמה: חזרה לקביעת הסיסמה", async () => {
    await redirected(verifyCode({ error: null }, form("set-password")), "/set-password");
  });

  it.each(["https://evil.example", "//evil.example", "/finance", "/set-password", "SET-PASSWORD", ""])(
    "ערך אחר ב-next (%s) לא משנה את היעד",
    async (next) => {
      await redirected(verifyCode({ error: null }, form(next)), "/");
    },
  );

  it("קוד שגוי: נשארים במסך, בלי הפניה", async () => {
    challengeAndVerify.mockResolvedValue({ data: null, error: { message: "invalid" } });
    await expect(verifyCode({ error: null }, form("set-password"))).resolves.toMatchObject({
      error: expect.any(String),
    });
  });
});
