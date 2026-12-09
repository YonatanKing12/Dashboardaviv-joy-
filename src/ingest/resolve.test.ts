import { describe, expect, it } from "vitest";
import { parseFtpEnv, EnvError } from "@/lib/env";
import {
  pickUnitCost,
  planEmployeeUpserts,
  planProductUpserts,
  planStoreUpserts,
  resolveDailySales,
  resolveSaleLines,
  unitCostsOn,
  unknownItemIds,
  type ProductCostRow,
} from "./resolve";
import type { DailySaleRow, KupaHeaderRow, KupaLineRow, UnitCost } from "./types";

const DATE = "2026-11-08";
// מספר פנימי מ-Store.txt → מזהה במסד. המספר 4 קיים רק ב-Snif.txt, ולכן אינו כאן.
const storeIds = new Map([
  [3, 10],
  [12, 11],
]);
const productIds = new Map([
  [1001, 100],
  [1002, 101],
]);
const employeeIds = new Map([[501, 50]]);
const noCosts = new Map<number, UnitCost>();
const sale = (lineNo: number, store: number, item: number, qty: number, revenue: number, saleDate = DATE): DailySaleRow => ({
  lineNo,
  comaxStoreId: store,
  saleDate,
  comaxItemId: item,
  qty,
  revenue,
});

describe("resolveDailySales", () => {
  it("מתרגם מחסן ופריט, ומסכם שורות של אותו מחסן ופריט עם הסימן", () => {
    const { rows, issues } = resolveDailySales(
      [sale(1, 3, 1001, 1, 180), sale(2, 3, 1001, 2, 360.1), sale(3, 3, 1001, -1, -180), sale(4, 12, 1002, 1, 70)],
      { fileDate: DATE, storeIds, productIds, unitCosts: noCosts },
    );
    expect(issues).toEqual([]);
    expect(rows).toEqual([
      { sale_date: DATE, store_id: 10, product_id: 100, qty: 2, revenue: 360.1, cost: null, cost_kind: null },
      { sale_date: DATE, store_id: 11, product_id: 101, qty: 1, revenue: 70, cost: null, cost_kind: null },
    ]);
  });

  it("מחסן לא מוכר: השורה נדחית כשגיאה ולא נכתבת לאף מחסן אחר", () => {
    const { rows, issues } = resolveDailySales([sale(1, 4, 1001, 1, 500), sale(2, 3, 1001, 1, 180)], {
      fileDate: DATE,
      storeIds,
      productIds,
      unitCosts: noCosts,
    });
    expect(rows).toEqual([expect.objectContaining({ store_id: 10, revenue: 180 })]);
    expect(issues).toEqual([{ lineNo: 1, severity: "rejected", reason: expect.stringContaining("מחסן לא מוכר") }]);
  });

  it("בלי עלות ידועה העלות ריקה, לא אפס; עם עלות היא כמות כפול עלות יחידה", () => {
    const unitCosts = new Map<number, UnitCost>([[100, { unitCost: 120.5, kind: "moving_avg" }]]);
    const { rows } = resolveDailySales([sale(1, 3, 1001, 2, 360), sale(2, 3, 1002, 1, 70)], {
      fileDate: DATE,
      storeIds,
      productIds,
      unitCosts,
    });
    expect(rows[0]).toMatchObject({ cost: 241, cost_kind: "moving_avg" });
    expect(rows[1]).toMatchObject({ cost: null, cost_kind: null });
  });

  it("שורה מתאריך אחר ופריט לא רשום נדחים", () => {
    const { rows, issues } = resolveDailySales([sale(1, 3, 1001, 1, 180, "2026-11-07"), sale(2, 3, 9999, 1, 50)], {
      fileDate: DATE,
      storeIds,
      productIds,
      unitCosts: noCosts,
    });
    expect(rows).toEqual([]);
    expect(issues.map((i) => i.lineNo)).toEqual([1, 2]);
    expect(unknownItemIds([sale(1, 3, 9999, 1, 1), sale(2, 3, 1001, 1, 1), sale(3, 3, 9999, 1, 1)], productIds)).toEqual([9999]);
  });
});

describe("resolveSaleLines", () => {
  const header = (lineNo: number, docId: number, store: number, agent: number | null, saleDate = DATE): KupaHeaderRow => ({
    lineNo,
    docId,
    comaxStoreId: store,
    saleDate,
    netAmount: 1,
    comaxAgentId: agent,
  });
  const line = (lineNo: number, lineId: number, docId: number, item: number, qty: number, revenue: number): KupaLineRow => ({
    lineNo,
    lineId,
    docId,
    comaxItemId: item,
    qty,
    revenue,
    discountPct: 0,
    listPrice: revenue,
  });
  const ctx = { fileDate: DATE, storeIds, productIds, employeeIds, unitCosts: noCosts };

  it("משייך שורה למחסן ולסוכן של המסמך שלה, כולל החזרה", () => {
    const { rows, headerIssues, lineIssues } = resolveSaleLines(
      [header(1, 70001, 3, 501)],
      [line(1, 1, 70001, 1001, 1, 180), line(2, 2, 70001, 1002, -1, -70)],
      ctx,
    );
    expect(headerIssues).toEqual([]);
    expect(lineIssues).toEqual([]);
    expect(rows).toEqual([
      expect.objectContaining({ comax_doc_id: 70001, comax_line_id: 1, store_id: 10, product_id: 100, employee_id: 50, qty: 1, revenue: 180, cost: null }),
      expect.objectContaining({ comax_line_id: 2, product_id: 101, qty: -1, revenue: -70 }),
    ]);
  });

  it("מסמך ממחסן לא מוכר: המסמך וכל שורותיו נדחים, ולא נכתבים לשום מחסן", () => {
    const { rows, headerIssues, lineIssues } = resolveSaleLines(
      [header(1, 70001, 4, 501), header(2, 70002, 12, 501)],
      [line(1, 1, 70001, 1001, 1, 180), line(2, 1, 70002, 1001, 1, 180)],
      ctx,
    );
    expect(rows.map((r) => [r.comax_doc_id, r.store_id])).toEqual([[70002, 11]]);
    expect(headerIssues).toEqual([{ lineNo: 1, severity: "rejected", reason: expect.stringContaining("מחסן לא מוכר") }]);
    expect(lineIssues).toEqual([{ lineNo: 1, severity: "rejected", reason: expect.stringContaining("מחסן לא מוכר") }]);
  });

  it("סוכן לא רשום: השורה נכתבת בלי סוכן, עם אזהרה", () => {
    const { rows, headerIssues } = resolveSaleLines([header(1, 70001, 3, 777)], [line(1, 1, 70001, 1001, 1, 180)], ctx);
    expect(rows[0]?.employee_id).toBeNull();
    expect(headerIssues[0]?.severity).toBe("warning");
  });

  it("שורה בלי מסמך, ומסמך מתאריך אחר, נדחים", () => {
    const { rows, lineIssues } = resolveSaleLines(
      [header(1, 70001, 3, 501, "2026-11-07")],
      [line(1, 1, 70001, 1001, 1, 180), line(2, 1, 79999, 1001, 1, 180)],
      ctx,
    );
    expect(rows).toEqual([]);
    expect(lineIssues).toHaveLength(2);
    expect(lineIssues[1]?.reason).toContain("אינו בקובץ הכותרות");
  });
});

describe("עלות יחידה (כמו core.unit_cost_on)", () => {
  const c = (kind: ProductCostRow["kind"], validFrom: string, unitCost: number, productId = 100): ProductCostRow => ({
    productId,
    kind,
    validFrom,
    unitCost,
  });

  it("ממוצע נע גובר על קנייה אחרונה, גם אם הוא ישן יותר", () => {
    expect(pickUnitCost([c("last_purchase", "2026-11-01", 90), c("moving_avg", "2026-10-01", 80)], DATE)).toEqual({ unitCost: 80, kind: "moving_avg" });
  });

  it("בתוך אותו סוג: המחיר האחרון שבתוקף ביום המכירה; מחיר עתידי לא נלקח", () => {
    expect(pickUnitCost([c("moving_avg", "2026-10-01", 80), c("moving_avg", "2026-11-05", 85), c("moving_avg", "2026-11-09", 99)], DATE)).toEqual({
      unitCost: 85,
      kind: "moving_avg",
    });
  });

  it("אין עלות: null, ומוצר בלי עלות לא נכנס למפה", () => {
    expect(pickUnitCost([c("moving_avg", "2026-12-01", 80)], DATE)).toBeNull();
    const map = unitCostsOn([c("supplier_list", "2026-01-01", 50, 100), c("moving_avg", "2026-12-01", 80, 101)], DATE);
    expect([...map.entries()]).toEqual([[100, { unitCost: 50, kind: "supplier_list" }]]);
  });
});

describe("planStoreUpserts", () => {
  const row = (lineNo: number, comaxStoreId: number, comaxCode: number, name = "סניף") => ({ lineNo, comaxStoreId, comaxCode, name });

  it("מחסן חדש נוצר, ולמחסן קיים בלי מספר פנימי המספר מושלם", () => {
    const plan = planStoreUpserts([row(1, 3, 1), row(2, 12, 5)], [{ id: 10, comaxCode: 1, comaxStoreId: null }]);
    expect(plan.issues).toEqual([]);
    expect(plan.upserts).toEqual([
      { comax_code: 1, comax_store_id: 3, name: "סניף" },
      { comax_code: 5, comax_store_id: 12, name: "סניף" },
    ]);
  });

  it("מיפוי קיים אינו משתנה: קובץ שסותר אותו נדחה", () => {
    const existing = [
      { id: 10, comaxCode: 1, comaxStoreId: 3 },
      { id: 11, comaxCode: 5, comaxStoreId: 12 },
    ];
    const plan = planStoreUpserts([row(1, 4, 1), row(2, 3, 2), row(3, 12, 5)], existing);
    expect(plan.upserts).toEqual([{ comax_code: 5, comax_store_id: 12, name: "סניף" }]);
    expect(plan.issues.map((i) => [i.lineNo, i.severity])).toEqual([
      [1, "rejected"],
      [2, "rejected"],
    ]);
  });
});

describe("planEmployeeUpserts", () => {
  const agent = (lineNo: number, comaxAgentId: number, comaxAgentCode: string | null, fullName = "עובד") => ({
    lineNo,
    comaxAgentId,
    comaxAgentCode,
    fullName,
  });

  it("עובד שהועבר מהמסד הישן לפי מספר מוצג מקבל את המזהה הפנימי; חדש נוצר; מקושר בלי שינוי לא נכתב", () => {
    const plan = planEmployeeUpserts(
      [agent(1, 501, "45"), agent(2, 502, "26"), agent(3, 503, "7")],
      [
        { id: 50, comaxAgentId: null, comaxAgentCode: "45" },
        { id: 51, comaxAgentId: 503, comaxAgentCode: "7" },
      ],
    );
    expect(plan.links).toEqual([{ id: 50, comax_agent_id: 501, comax_agent_code: "45" }]);
    expect(plan.inserts).toEqual([{ comax_agent_id: 502, comax_agent_code: "26", full_name: "עובד" }]);
    expect(plan.issues).toEqual([]);
  });

  it("מספר מוצג שתפוס אצל עובד אחר לא נלקח ממנו", () => {
    const plan = planEmployeeUpserts(
      [agent(1, 504, "45"), agent(2, 505, "9"), agent(3, 506, "9")],
      [{ id: 50, comaxAgentId: 501, comaxAgentCode: "45" }],
    );
    expect(plan.inserts).toEqual([
      { comax_agent_id: 504, comax_agent_code: null, full_name: "עובד" },
      { comax_agent_id: 505, comax_agent_code: "9", full_name: "עובד" },
      { comax_agent_id: 506, comax_agent_code: null, full_name: "עובד" },
    ]);
    expect(plan.issues.map((i) => i.severity)).toEqual(["warning", "warning"]);
  });
});

describe("planProductUpserts", () => {
  const p = (comaxItemId: number, itemCode: string | null, departmentId: number | null, groupId: number | null) => ({
    lineNo: comaxItemId,
    comaxItemId,
    itemCode,
    name: `מוצר לדוגמה ${comaxItemId}`,
    departmentId,
    groupId,
  });

  it("מפריד פריט חשבונאי, ומשאיר ריקה מחלקה או קבוצה שאינן רשומות, עם אזהרה אחת לכל ערך", () => {
    const plan = planProductUpserts([p(1, "111", 2, 147), p(2, "777777777", null, null), p(3, "333", 99, 147), p(4, "444", 99, 500)], {
      departments: new Set([2]),
      groups: new Set([147]),
    });
    expect(plan.pseudo.map((r) => r.comax_item_id)).toEqual([2]);
    expect(plan.regular.map((r) => [r.comax_item_id, r.department_id, r.group_id])).toEqual([
      [1, 2, 147],
      [3, null, 147],
      [4, null, null],
    ]);
    expect(plan.issues).toHaveLength(2);
    expect(plan.issues[0]?.reason).toContain("2 פריטים");
  });
});

describe("משתני ה-SFTP", () => {
  const VALID = { COMAX_SFTP_HOST: "sftp.example.test", COMAX_SFTP_PORT: "22", COMAX_SFTP_USER: "user", COMAX_SFTP_PASSWORD: "secret-value" };

  it("הגדרה תקינה; הפורט הופך למספר", () => {
    expect(parseFtpEnv(VALID)).toEqual({ ...VALID, COMAX_SFTP_PORT: 22 });
  });

  it.each(Object.keys(VALID))("נכשל כש-%s חסר, ונוקב בשמו", (name) => {
    expect(() => parseFtpEnv({ ...VALID, [name]: "" })).toThrow(`${name}: חסר`);
  });

  it("השם הישן COMAX_SFTP_PASS אינו מתקבל במקום COMAX_SFTP_PASSWORD", () => {
    const { COMAX_SFTP_PASSWORD: _unused, ...rest } = VALID;
    void _unused;
    expect(() => parseFtpEnv({ ...rest, COMAX_SFTP_PASS: "secret-value" })).toThrow(EnvError);
  });

  it("פורט או טביעת אצבע לא תקינים נדחים, והסיסמה לא מופיעה בהודעה", () => {
    expect(() => parseFtpEnv({ ...VALID, COMAX_SFTP_PORT: "abc" })).toThrow("COMAX_SFTP_PORT");
    try {
      parseFtpEnv({ ...VALID, COMAX_SFTP_HOST_FINGERPRINT: "md5:xx" });
      throw new Error("ציפינו לשגיאה");
    } catch (error) {
      expect((error as Error).message).toContain("COMAX_SFTP_HOST_FINGERPRINT");
      expect((error as Error).message).not.toContain("secret-value");
    }
    expect(parseFtpEnv({ ...VALID, COMAX_SFTP_HOST_FINGERPRINT: `SHA256:${"A".repeat(43)}` }).COMAX_SFTP_HOST_FINGERPRINT).toBeDefined();
  });
});
