import { describe, expect, it } from "vitest";
import {
  auditArea,
  auditHref,
  auditKind,
  auditWhat,
  auditWho,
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
    expect(parseAuditFilters({})).toEqual({ actor: null, action: "all", page: 1 });
  });

  it("קורא מבצע, סוג ועמוד", () => {
    expect(parseAuditFilters({ who: ID.toUpperCase(), kind: "delete", page: "4" })).toEqual({
      actor: ID,
      action: "delete",
      page: 4,
    });
    expect(parseAuditFilters({ who: SYSTEM_ACTOR }).actor).toBe(SYSTEM_ACTOR);
  });

  it("מתעלם מערכים לא תקינים", () => {
    expect(parseAuditFilters({ who: "1 or 1=1", kind: "drop", page: "-3" })).toEqual({
      actor: null,
      action: "all",
      page: 1,
    });
  });
});

describe("auditHref", () => {
  it("שומר את הסינון בין עמודים ומשמיט ברירות מחדל", () => {
    expect(auditHref("/settings/audit", { actor: null, action: "all", page: 1 }, 1)).toBe("/settings/audit");
    expect(auditHref("/settings/audit", { actor: ID, action: "update", page: 1 }, 2)).toBe(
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
