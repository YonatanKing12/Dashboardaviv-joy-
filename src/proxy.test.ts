import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const refreshSession = vi.fn();
vi.mock("@/lib/supabase/proxy", () => ({ refreshSession: (...args: unknown[]) => refreshSession(...args) }));

import { proxy } from "./proxy";

const ORIGIN = "https://compass.example";
const request = (path: string) => new NextRequest(`${ORIGIN}${path}`);
const session = (userId: string | null) => (req: NextRequest) => ({ userId, response: NextResponse.next({ request: req }) });
const location = (response: NextResponse) => response.headers.get("location");

beforeEach(() => {
  refreshSession.mockReset();
});

describe("proxy: הנתיבים של קישורי האימייל", () => {
  it("‎/auth/confirm עובר בלי session, בלי לרענן session קיים, ובלי שמירה במטמון", async () => {
    refreshSession.mockImplementation(session(null));
    const response = await proxy(request("/auth/confirm?token_hash=abc&type=invite"));
    expect(location(response)).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(refreshSession).not.toHaveBeenCalled();
  });

  it("רק הנתיב המדויק פתוח: נתיבים דומים מפנים לכניסה", async () => {
    refreshSession.mockImplementation(session(null));
    for (const path of ["/auth", "/auth/confirm/x", "/auth/confirmx", "/auth/callback", "/Auth/Confirm", "/x/auth/confirm"]) {
      const response = await proxy(request(path));
      expect(location(response), path).toBe(`${ORIGIN}/login`);
    }
  });

  it("‎/set-password בלי session מפנה לכניסה", async () => {
    refreshSession.mockImplementation(session(null));
    const response = await proxy(request("/set-password"));
    expect(location(response)).toBe(`${ORIGIN}/login`);
  });

  it("‎/set-password עם session עובר לעמוד, שבודק בעצמו שה-session נפתח מקישור", async () => {
    refreshSession.mockImplementation(session("user-1"));
    const response = await proxy(request("/set-password"));
    expect(location(response)).toBeNull();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("proxy: ההתנהגות הקיימת לא השתנתה", () => {
  it("בלי session: ‎/login נפתח (גם עם ההודעה על קישור שנדחה), כל השאר מפנה אליו בלי פרמטרים", async () => {
    refreshSession.mockImplementation(session(null));
    expect(location(await proxy(request("/login")))).toBeNull();
    expect(location(await proxy(request("/login?notice=link")))).toBeNull();
    expect(location(await proxy(request("/finance?x=1")))).toBe(`${ORIGIN}/login`);
    expect(location(await proxy(request("/login/mfa")))).toBe(`${ORIGIN}/login`);
  });

  it("עם session: ‎/login מפנה למסך הבית", async () => {
    refreshSession.mockImplementation(session("user-1"));
    expect(location(await proxy(request("/login")))).toBe(`${ORIGIN}/`);
  });
});
