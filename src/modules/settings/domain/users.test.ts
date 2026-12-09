import { describe, expect, it } from "vitest";
import { explainDbError, GENERIC_DB_ERROR } from "./db-errors";
import {
  checkUserDraft,
  countActiveOwners,
  diffUser,
  isAccountId,
  accountInfoById,
  mfaNote,
  pendingAccounts,
  pendingNote,
  normalizeUserDraft,
  sortUsers,
  type UserCheckContext,
  type UserDraft,
  type UserLike,
} from "./users";

const OWNER = "00000000-0000-4000-8000-000000000001";
const OWNER2 = "00000000-0000-4000-8000-000000000002";
const MANAGER = "00000000-0000-4000-8000-000000000003";
const AGENT = "00000000-0000-4000-8000-000000000004";

const user = (user_id: string, over: Partial<UserLike> = {}): UserLike => ({
  user_id,
  role: "owner",
  store_id: null,
  employee_id: null,
  display_name: "משתמש לדוגמה",
  is_active: true,
  ...over,
});

const users: UserLike[] = [
  user(OWNER, { display_name: "בעלים א" }),
  user(MANAGER, { role: "manager", store_id: 1, display_name: "מנהל א" }),
  user(AGENT, { role: "agent", store_id: 1, employee_id: 7, display_name: "סוכן א" }),
];

const ctx = (over: Partial<UserCheckContext> = {}): UserCheckContext => ({
  users,
  storeIds: [1, 2],
  employeeIds: [7, 8],
  actorId: OWNER,
  targetId: null,
  ...over,
});

const draft = (over: Partial<UserDraft> = {}): UserDraft => ({
  displayName: "עובד חדש",
  role: "buyer",
  storeId: null,
  employeeId: null,
  isActive: true,
  ...over,
});

describe("checkUserDraft", () => {
  it("מאשר רכש בלי סניף ובלי עובד", () => {
    expect(checkUserDraft(draft(), ctx())).toEqual({ ok: true });
  });

  it("דורש שם", () => {
    expect(checkUserDraft(draft({ displayName: "  " }), ctx()).ok).toBe(false);
    expect(checkUserDraft(draft({ displayName: "א".repeat(81) }), ctx()).ok).toBe(false);
  });

  it("מנהל חייב סניף", () => {
    const result = checkUserDraft(draft({ role: "manager" }), ctx());
    expect(result).toEqual({ ok: false, message: "מנהל סניף חייב סניף." });
    expect(checkUserDraft(draft({ role: "manager", storeId: 2 }), ctx()).ok).toBe(true);
  });

  it("סוכן חייב סניף וגם עובד", () => {
    expect(checkUserDraft(draft({ role: "agent", employeeId: 8 }), ctx()).ok).toBe(false);
    expect(checkUserDraft(draft({ role: "agent", storeId: 1 }), ctx()).ok).toBe(false);
    expect(checkUserDraft(draft({ role: "agent", storeId: 1, employeeId: 8 }), ctx()).ok).toBe(true);
  });

  it("דוחה סניף או עובד שלא קיימים", () => {
    expect(checkUserDraft(draft({ role: "manager", storeId: 99 }), ctx()).ok).toBe(false);
    expect(checkUserDraft(draft({ employeeId: 99 }), ctx()).ok).toBe(false);
  });

  it("עובד שכבר מקושר למשתמש אחר נדחה, עם שם המשתמש", () => {
    const result = checkUserDraft(draft({ employeeId: 7 }), ctx());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("סוכן א");
  });

  it("אותו עובד לאותו משתמש אינו התנגשות", () => {
    const result = checkUserDraft(
      draft({ role: "agent", storeId: 2, employeeId: 7, displayName: "סוכן א" }),
      ctx({ targetId: AGENT }),
    );
    expect(result.ok).toBe(true);
  });

  it("משתמש לא משנה את התפקיד של עצמו ולא משבית את עצמו", () => {
    const two = [...users, user(OWNER2, { display_name: "בעלים ב" })];
    expect(checkUserDraft(draft({ role: "buyer" }), ctx({ users: two, targetId: OWNER })).ok).toBe(false);
    expect(checkUserDraft(draft({ role: "owner", isActive: false }), ctx({ users: two, targetId: OWNER })).ok).toBe(false);
    expect(checkUserDraft(draft({ role: "owner", displayName: "שם אחר" }), ctx({ users: two, targetId: OWNER })).ok).toBe(true);
  });

  it("הבעלים הפעיל האחרון לא מורד ולא מושבת, גם על ידי אחר", () => {
    const withInactive = [...users, user(OWNER2, { is_active: false })];
    const c = ctx({ users: withInactive, actorId: OWNER2, targetId: OWNER });
    expect(checkUserDraft(draft({ role: "buyer" }), c).ok).toBe(false);
    expect(checkUserDraft(draft({ role: "owner", isActive: false }), c).ok).toBe(false);
  });

  it("כשיש שני בעלים פעילים אפשר להוריד אחד", () => {
    const two = [...users, user(OWNER2)];
    expect(checkUserDraft(draft({ role: "buyer" }), ctx({ users: two, targetId: OWNER2 })).ok).toBe(true);
    expect(countActiveOwners(two)).toBe(2);
  });

  it("משתמש שלא נמצא", () => {
    expect(checkUserDraft(draft(), ctx({ targetId: OWNER2 })).ok).toBe(false);
  });
});

describe("normalizeUserDraft, diffUser", () => {
  it("מוחק סניף למי שרואה את כל הרשת ומנקה רווחים", () => {
    expect(normalizeUserDraft(draft({ displayName: "  שם   ארוך ", storeId: 2 }))).toMatchObject({
      displayName: "שם ארוך",
      storeId: null,
    });
    expect(normalizeUserDraft(draft({ role: "manager", storeId: 2 })).storeId).toBe(2);
  });

  it("מזהה מה השתנה", () => {
    const before = users[1]!;
    expect(diffUser(before, draft({ displayName: "מנהל א", role: "manager", storeId: 1 }))).toEqual([]);
    expect(diffUser(before, draft({ displayName: "מנהל א", role: "manager", storeId: 2, isActive: false }))).toEqual([
      "store",
      "active",
    ]);
    // מעבר לרכש מוחק גם את הסניף
    expect(diffUser(before, draft({ displayName: "מנהל א", role: "buyer", storeId: 1 }))).toEqual(["role", "store"]);
  });
});

describe("sortUsers, isAccountId, mfaNote", () => {
  it("פעילים קודם, בעלים ראשון", () => {
    const list = [
      user(AGENT, { role: "agent", display_name: "ב" }),
      user(OWNER2, { is_active: false, display_name: "א" }),
      user(OWNER, { display_name: "ג" }),
    ];
    expect(sortUsers(list).map((u) => u.user_id)).toEqual([OWNER, AGENT, OWNER2]);
  });

  it("מזהה חשבון", () => {
    expect(isAccountId(` ${OWNER} `)).toBe(true);
    expect(isAccountId("user@example.com")).toBe(false);
    expect(isAccountId("")).toBe(false);
  });

  it("הערת אימות דו-שלבי", () => {
    expect(mfaNote(true)).toContain("חובה.");
    expect(mfaNote(false)).toContain("לא חובה");
  });

  it("הערת אימות דו-שלבי כשיודעים אם הופעל בפועל", () => {
    expect(mfaNote(true, true)).toContain("הופעל");
    expect(mfaNote(true, false)).toContain("עוד לא הופעל");
    expect(mfaNote(false, false)).toContain("לא חובה");
    expect(mfaNote(false, true)).toContain("הופעל");
  });

  it("ממתינים לאישור: רק מי שאין לו גישה, מהחדש לישן", () => {
    const account = (id: string, over: object) => ({
      user_id: id,
      email: `${id.slice(-1)}@example.com`,
      created_at: "2026-12-01T08:00:00Z",
      last_sign_in_at: null,
      has_verified_mfa: false,
      has_app_user: false,
      ...over,
    });
    const accounts = [
      account(OWNER, { has_app_user: true, has_verified_mfa: true, last_sign_in_at: "2026-12-09T08:00:00Z" }),
      account(AGENT, { created_at: "2026-12-05T08:00:00Z" }),
      account(OWNER2, { created_at: "2026-12-08T08:00:00Z", email: null }),
    ];
    expect(pendingAccounts(accounts).map((a) => a.user_id)).toEqual([OWNER2, AGENT]);
    expect(pendingAccounts([accounts[0]!])).toEqual([]);
    // מי שהוזמן ועוד לא פתח את הקישור מופיע ברשימה, עם "עוד לא נכנס".
    expect(pendingAccounts(accounts)[1]).toEqual({
      user_id: AGENT,
      email: `${AGENT.slice(-1)}@example.com`,
      created_at: "2026-12-05T08:00:00Z",
      last_sign_in_at: null,
    });
    expect(pendingNote("5.12.2026", false)).toBe("נוצר ב-5.12.2026. עוד לא נכנס.");
    expect(pendingNote("5.12.2026", true)).toContain("כבר נכנס");
    expect(pendingNote(null, false)).toContain("לא ידוע");
    expect(accountInfoById(accounts).get(OWNER)).toEqual({
      email: `${OWNER.slice(-1)}@example.com`,
      hasVerifiedMfa: true,
      lastSignInAt: "2026-12-09T08:00:00Z",
    });
  });
});

describe("explainDbError", () => {
  it("הבעלים האחרון", () => {
    expect(explainDbError({ code: "P0001", message: "cannot remove the last active owner" })).toContain("בעלים פעיל אחד");
  });

  it("אילוצי תפקיד", () => {
    const msg = (name: string) =>
      explainDbError({ code: "23514", message: `new row violates check constraint "${name}"` });
    expect(msg("app_users_manager_has_store")).toContain("מנהל");
    expect(msg("app_users_agent_has_store")).toContain("סניף");
    expect(msg("app_users_agent_has_employee")).toContain("עובד");
    expect(msg("settings_number_in_range")).toContain("טווח");
    expect(msg("something_else")).toContain("לא תקין");
  });

  it("כפילות ומפתח זר", () => {
    expect(explainDbError({ code: "23505", message: 'duplicate key value violates unique constraint "app_users_employee_id_key"' })).toContain("כבר מקושר");
    expect(explainDbError({ code: "23505", message: 'duplicate key value violates unique constraint "app_users_pkey"' })).toContain("כבר יש גישה");
    expect(explainDbError({ code: "23503", message: 'violates foreign key constraint "app_users_user_id_fkey"' })).toContain("לא נמצא חשבון");
  });

  it("אין הרשאה", () => {
    expect(explainDbError({ code: "42501", message: "only the owner may change employees" })).toContain("רק בעלים");
  });

  it("שגיאה לא מוכרת לא חושפת טקסט גולמי", () => {
    expect(explainDbError({ code: "XX000", message: "relation secret_table does not exist" })).toBe(GENERIC_DB_ERROR);
    expect(explainDbError({})).toBe(GENERIC_DB_ERROR);
  });
});
