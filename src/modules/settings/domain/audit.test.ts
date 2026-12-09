import { describe, expect, it } from "vitest";
import {
  auditArea,
  auditHref,
  auditKind,
  auditWhat,
  auditWho,
  hideEchoRows,
  hidesEchoes,
  isRowAction,
  parseAuditFilters,
  SYSTEM_ACTOR,
  type AuditLike,
} from "./audit";

const ID = "00000000-0000-4000-8000-00000000000a";

const row = (over: Partial<AuditLike> = {}): AuditLike => ({
  actor_id: ID,
  action: "UPDATE",
  entity: "app.app_users",
  entity_id: "x",
  summary: null,
  ...over,
});

describe("parseAuditFilters", () => {
  it("ברירת מחדל", () => {
    expect(parseAuditFilters({})).toEqual({ actor: null, action: "all", page: 1, showAll: false });
    expect(parseAuditFilters({ all: "1" }).showAll).toBe(true);
  });

  it("קורא מבצע, סוג ועמוד", () => {
    expect(parseAuditFilters({ who: ID.toUpperCase(), kind: "delete", page: "4" })).toEqual({
      actor: ID,
      action: "delete",
      page: 4,
      showAll: false,
    });
    expect(parseAuditFilters({ who: SYSTEM_ACTOR }).actor).toBe(SYSTEM_ACTOR);
  });

  it("מתעלם מערכים לא תקינים", () => {
    expect(parseAuditFilters({ who: "1 or 1=1", kind: "drop", page: "-3" })).toEqual({
      actor: null,
      action: "all",
      page: 1,
      showAll: false,
    });
  });
});

describe("auditHref", () => {
  it("שומר את הסינון בין עמודים ומשמיט ברירות מחדל", () => {
    expect(auditHref("/settings/audit", { actor: null, action: "all", page: 1, showAll: false }, 1)).toBe("/settings/audit");
    expect(auditHref("/settings/audit", { actor: null, action: "all", page: 1, showAll: true }, 2)).toBe("/settings/audit?all=1&page=2");
    expect(auditHref("/settings/audit", { actor: ID, action: "update", page: 1, showAll: false }, 2)).toBe(
      `/settings/audit?who=${ID}&kind=update&page=2`,
    );
  });
});

describe("תיאור שורה", () => {
  it("תחום במילים של המשתמש", () => {
    expect(auditArea("app.app_users")).toBe("משתמשים והרשאות");
    expect(auditArea("core.stores")).toBe("סניפים ומחסנים");
    expect(auditArea("app.payroll_results")).toBe("שכר");
    expect(auditArea("app.cellcom_commission_rates")).toBe("עמלת סלקום");
    expect(auditArea("app.cellcom_sales")).toBe("סלקום");
    expect(auditArea("app.something_new")).toBe("נתונים אחרים");
  });

  it("המשפט שנרשם גובר; בלי משפט, פועל ותחום", () => {
    expect(auditWhat(row({ action: "user.role_change", summary: " התפקיד שונה " }))).toBe("התפקיד שונה");
    expect(auditWhat(row())).toBe("שינוי של רשומה: משתמשים והרשאות");
    expect(auditWhat(row({ action: "DELETE", entity: "app.checks" }))).toBe("מחיקה של רשומה: שיקים");
    expect(auditWhat(row({ action: "payroll.close", entity: "app.payroll_periods" }))).toBe("פעולה: שכר");
  });

  it("מי עשה: שם, המערכת, או משתמש שנמחק", () => {
    const names = new Map([[ID, "בעלים א"]]);
    expect(auditWho(row(), names)).toBe("בעלים א");
    expect(auditWho(row({ actor_id: null }), names)).toBe("המערכת, אוטומטית");
    expect(auditWho(row({ actor_id: "other" }), names)).toBe("משתמש שכבר לא קיים");
  });

  it("סוג הפעולה", () => {
    expect(auditKind("DELETE")).toEqual({ label: "מחיקה", tone: "danger" });
    expect(auditKind("store.classify").label).toBe("פעולה");
    expect(isRowAction("INSERT")).toBe(true);
    expect(isRowAction("user.deactivate")).toBe(false);
  });
});

describe("hideEchoRows", () => {
  const OTHER = "00000000-0000-4000-8000-00000000000b";
  const at = (seconds: number) => new Date(Date.UTC(2026, 11, 9, 12, 0, seconds)).toISOString();
  const entry = (id: number, over: Partial<AuditLike & { occurred_at: string }> = {}) => ({ id, ...row(), occurred_at: at(0), ...over });

  it("מסתיר שורת טריגר שיש לידה שורת פעולה של אותו אדם באותה טבלה", () => {
    const rows = [
      entry(2, { action: "user.role_change", summary: "התפקיד שונה", occurred_at: at(1) }),
      entry(1, { action: "UPDATE" }),
    ];
    expect(hideEchoRows(rows)).toEqual({ rows: [rows[0]], hidden: 1 });
  });

  it("פעולה אחת שנגעה בהרבה רשומות: כל ההדים מוסתרים, גם כשמזהה הרשומה שונה", () => {
    const rows = [
      entry(9, { action: "checks.import", entity: "app.checks", entity_id: "77", summary: "ייבוא שיקים" }),
      entry(8, { action: "INSERT", entity: "app.checks", entity_id: "501" }),
      entry(7, { action: "INSERT", entity: "app.checks", entity_id: "502" }),
      entry(6, { action: "DELETE", entity: "app.checks", entity_id: "400" }),
    ];
    expect(hideEchoRows(rows).rows.map((r) => r.id)).toEqual([9]);
  });

  it("לא מסתיר שורת טריגר שאין לידה שורת פעולה", () => {
    const rows = [
      entry(5, { action: "UPDATE", entity: "app.settings" }),
      entry(4, { action: "user.deactivate", summary: "הושבת", occurred_at: at(40) }),
      entry(3, { action: "UPDATE", occurred_at: at(20) }),
      entry(2, { action: "user.activate", summary: "הופעל", actor_id: OTHER }),
      entry(1, { action: "INSERT", entity: "app.receipt_decisions" }),
    ];
    // 5: טבלה אחרת. 3: עשרים שניות לפני הפעולה של אותו אדם. 2 היא פעולה של אדם אחר, ולכן לא מכסה אף שורה.
    expect(hideEchoRows(rows)).toEqual({ rows, hidden: 0 });
  });

  it("שורה של המערכת עצמה לא מוסתרת", () => {
    const rows = [
      entry(2, { action: "checks.import", entity: "app.checks", summary: "ייבוא", actor_id: null }),
      entry(1, { action: "INSERT", entity: "app.checks", actor_id: null }),
    ];
    expect(hideEchoRows(rows).hidden).toBe(0);
  });

  it("מתי מסתירים: לא כשביקשו הכול ולא כשסיננו לשורות הטריגר", () => {
    expect(hidesEchoes({ showAll: false, action: "all" })).toBe(true);
    expect(hidesEchoes({ showAll: false, action: "business" })).toBe(true);
    expect(hidesEchoes({ showAll: true, action: "all" })).toBe(false);
    expect(hidesEchoes({ showAll: false, action: "update" })).toBe(false);
  });
});
