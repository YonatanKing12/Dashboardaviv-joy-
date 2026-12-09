import { describe, expect, it } from "vitest";
import {
  MODULES,
  canAccess,
  canAccessPath,
  homePathFor,
  moduleForPath,
  modulesFor,
  phoneNavFor,
  PHONE_NAV_SLOTS,
  type ModuleKey,
} from "./permissions";
import { ROLES, requiresMfa, type Role } from "./roles";

const keysFor = (role: Role) => modulesFor(role).map((m) => m.key);

describe("מפת ההרשאות", () => {
  it("בעלים רואה את כל המודולים מלבד הפורטל האישי של הסוכנים", () => {
    expect(keysFor("owner")).toEqual([
      "dashboard",
      "warehouse",
      "procurement",
      "finance",
      "payroll",
      "cellcom",
      "receipts",
      "settings",
    ]);
  });

  it("מנהל סניף לא רואה כספים, רכש, קליטות והגדרות", () => {
    expect(keysFor("manager")).toEqual(["dashboard", "warehouse", "payroll", "cellcom"]);
  });

  it("רכש רואה מחסנים, רכש וקליטות בלבד", () => {
    expect(keysFor("buyer")).toEqual(["warehouse", "procurement", "receipts"]);
  });

  it("סוכן רואה את הפורטל האישי בלבד", () => {
    expect(keysFor("agent")).toEqual(["portal"]);
  });

  it("כספים והגדרות פתוחים לבעלים בלבד", () => {
    for (const key of ["finance", "settings"] satisfies ModuleKey[]) {
      expect(ROLES.filter((role) => canAccess(role, key))).toEqual(["owner"]);
    }
  });

  it("הניווט והשומר נגזרים מאותה מפה: אין קישור למסך אסור ואין מסך מותר בלי קישור", () => {
    for (const role of ROLES) {
      const inNav = new Set(keysFor(role));
      for (const m of MODULES) {
        expect(inNav.has(m.key)).toBe(canAccess(role, m.key));
        expect(canAccessPath(role, m.path)).toBe(canAccess(role, m.key));
      }
    }
  });

  it("בטלפון, הבעלים רואה מצפן, קליטות, כספים ושכר, והשאר מאחורי עוד", () => {
    const nav = phoneNavFor("owner");
    expect(nav.visible.map((m) => m.key)).toEqual(["dashboard", "receipts", "finance", "payroll"]);
    expect(nav.more.map((m) => m.key)).toEqual(["warehouse", "procurement", "cellcom", "settings"]);
  });

  it("בטלפון, רכש רואה קליטות, רכש ומחסנים, ומנהל סניף את ארבעת המסכים שלו, בלי עוד", () => {
    expect(phoneNavFor("buyer")).toEqual({ visible: expect.any(Array), more: [] });
    expect(phoneNavFor("buyer").visible.map((m) => m.key)).toEqual(["receipts", "procurement", "warehouse"]);
    expect(phoneNavFor("manager").visible.map((m) => m.key)).toEqual(["dashboard", "payroll", "warehouse", "cellcom"]);
    expect(phoneNavFor("manager").more).toEqual([]);
  });

  it("הניווט בטלפון הוא אותם מודולים של מפת ההרשאות, בלי כפילות ובלי חריגה מהמקום", () => {
    expect(new Set(MODULES.map((m) => m.phoneRank)).size).toBe(MODULES.length);
    for (const role of ROLES) {
      const { visible, more } = phoneNavFor(role);
      expect([...visible, ...more].map((m) => m.key).sort()).toEqual(keysFor(role).sort());
      expect(visible.length + (more.length > 0 ? 1 : 0)).toBeLessThanOrEqual(PHONE_NAV_SLOTS);
    }
  });

  it("לכל תפקיד יש מסך בית שהוא רשאי לראות", () => {
    expect(homePathFor("owner")).toBe("/");
    expect(homePathFor("manager")).toBe("/");
    expect(homePathFor("buyer")).toBe("/warehouse");
    expect(homePathFor("agent")).toBe("/portal");
    for (const role of ROLES) expect(canAccessPath(role, homePathFor(role))).toBe(true);
  });

  it("לכל מודול יש לפחות תפקיד אחד, והמפתחות והנתיבים ייחודיים", () => {
    for (const m of MODULES) expect(m.roles.length).toBeGreaterThan(0);
    expect(new Set(MODULES.map((m) => m.key)).size).toBe(MODULES.length);
    expect(new Set(MODULES.map((m) => m.path)).size).toBe(MODULES.length);
  });

  it("תת-נתיב שייך למודול שלו ויורש את ההרשאה", () => {
    expect(moduleForPath("/finance/checks/import")?.key).toBe("finance");
    expect(canAccessPath("manager", "/finance/checks/import")).toBe(false);
    expect(canAccessPath("owner", "/finance/checks/import")).toBe(true);
  });

  it("נתיב שרק מתחיל באותן אותיות אינו המודול", () => {
    expect(moduleForPath("/financeX")).toBeNull();
    expect(moduleForPath("/")?.key).toBe("dashboard");
  });

  it("נתיב שאינו של מודול חסום לכולם", () => {
    for (const role of ROLES) {
      expect(canAccessPath(role, "/unknown")).toBe(false);
      expect(canAccessPath(role, "/api/cron/nightly")).toBe(false);
    }
  });

  it("אימות דו-שלבי חובה לבעלים ולמנהלים", () => {
    expect(ROLES.filter(requiresMfa)).toEqual(["owner", "manager"]);
  });
});
