import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EXEMPT, GUARDS, LINK_SESSION_FILES, checkActionsSource, checkRepo } from "./check-actions.mjs";

const ok = (source) => expect(checkActionsSource(source)).toEqual([]);
const bad = (source) => expect(checkActionsSource(source).length).toBeGreaterThan(0);

describe("check-actions", () => {
  it("מקבל פעולה שמתחילה בשומר", () => {
    ok(`"use server";\nexport async function save() { const user = await requireRole("owner"); return user.id; }`);
    ok(`export async function save() { await requireUser(); }`);
    ok(`export const save = async () => { await requireModule("finance"); };`);
    ok(`async function save() { await requireUser(); }\nexport { save };`);
  });

  it("requireLinkSession מתקבל רק בקובץ של קביעת הסיסמה, ולא כשומר של פעולה אחרת", () => {
    const action = `export async function setPassword() { const session = await requireLinkSession(); return session.userId; }`;
    for (const file of LINK_SESSION_FILES) expect(checkActionsSource(action, file)).toEqual([]);
    // השומר הזה אינו בודק תפקיד ואינו דורש משתמש מאושר. פעולה במודול שמתחילה בו הייתה פתוחה
    // לכל מי שנכנס מקישור הזמנה, גם לפני שהבעלים אישר אותו.
    expect(checkActionsSource(action, "src/modules/finance/actions.ts")).toHaveLength(1);
    expect(checkActionsSource(action, "src/app/(auth)/login/mfa/actions.ts")).toHaveLength(1);
    bad(action);
    expect([...LINK_SESSION_FILES]).toEqual(["src/app/(auth)/set-password/actions.ts"]);
    expect(GUARDS).not.toContain("requireLinkSession");
  });

  it("מתעלם מפונקציות עזר שלא מיוצאות ומייצוא של טיפוסים", () => {
    ok(`function helper() { return 1; }\nexport type State = { error: string };\nexport async function save() { await requireUser(); return helper(); }`);
  });

  it("נכשל על פעולה בלי שומר", () => {
    bad(`export async function save() { return 1; }`);
    bad(`export const save = async () => 1;`);
    bad(`export default async function () { return 1; }`);
    bad(`async function save() { return 1; }\nexport { save };`);
  });

  it("נכשל כשהשומר אינו הפקודה הראשונה", () => {
    bad(`export async function save(input) { const data = parse(input); await requireUser(); return data; }`);
    bad(`export async function save(skip) { if (skip) return; await requireUser(); }`);
    bad(`export async function save(skip) { if (!skip) { await requireUser(); } }`);
  });

  it("נכשל כשקוראים לשומר בלי await, או רק מזכירים אותו", () => {
    bad(`export async function save() { requireUser(); }`);
    bad(`export async function save() { const check = requireUser; }`);
    bad(`export async function save() { /* await requireUser() */ return 1; }`);
    bad(`export async function save() { await other.requireUser(); }`);
  });

  it("נכשל על ייצוא שעוקף את הבדיקה", () => {
    bad(`export { save } from "./elsewhere";`);
    bad(`export * from "./elsewhere";`);
    bad(`import { save as inner } from "./elsewhere";\nexport const save = inner;`);
  });

  it("הריפו עצמו תקין, והפטור היחיד הוא מסך הכניסה", () => {
    const root = join(fileURLToPath(import.meta.url), "..", "..");
    const result = checkRepo(root);
    expect(result.problems).toEqual([]);
    expect(result.checked).toBeGreaterThan(0);
    expect([...EXEMPT.keys()]).toEqual(["src/app/(auth)/login/actions.ts"]);
  });
});
