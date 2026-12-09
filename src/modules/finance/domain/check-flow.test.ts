import { describe, expect, it } from "vitest";
import { buildCheckFlow, checkState, groupByWeek, summarizeUpcoming, type FlowCheck } from "./check-flow";

const TODAY = "2026-12-09";
const check = (id: string, dueDate: string, amount: number, direction: FlowCheck["direction"] = "outgoing"): FlowCheck => ({ id, dueDate, amount, direction });

describe("checkState", () => {
  it("שיק ממתין שעבר תאריכו נחשב ששולם", () => {
    expect(checkState("pending", "2026-12-08", TODAY)).toBe("paid");
  });
  it("שיק ממתין שתאריכו היום עדיין פתוח", () => {
    expect(checkState("pending", TODAY, TODAY)).toBe("open");
  });
  it("שיק שסומן כנפרע שולם גם אם תאריכו בעתיד; מבוטל נשאר מבוטל", () => {
    expect(checkState("cleared", "2027-03-01", TODAY)).toBe("paid");
    expect(checkState("canceled", "2027-03-01", TODAY)).toBe("canceled");
    expect(checkState("pending_approval", "2027-03-01", TODAY)).toBe("awaiting_approval");
  });
});

describe("summarizeUpcoming", () => {
  const checks = [
    check("a", "2026-12-09", 1000),
    check("b", "2026-12-15", 2000),
    check("c", "2026-12-16", 4000),
    check("d", "2027-01-07", 8000),
    check("e", "2027-01-08", 16000),
    check("f", "2026-12-10", 99999, "incoming"),
  ];
  it("השבוע = היום ועוד שישה ימים", () => {
    expect(summarizeUpcoming(checks, TODAY).week).toEqual({ total: 3000, count: 2 });
  });
  it("שלושים ימים = היום ועוד 29, בלי שיקים נכנסים", () => {
    expect(summarizeUpcoming(checks, TODAY).month).toEqual({ total: 15000, count: 4 });
  });
  it("בלי שיקים: אפסים ואין תאריך קרוב", () => {
    expect(summarizeUpcoming([], TODAY)).toEqual({ week: { total: 0, count: 0 }, month: { total: 0, count: 0 }, nextDueDate: null });
  });
  it("מחזיר את יום הפירעון הקרוב", () => {
    expect(summarizeUpcoming([check("x", "2026-12-20", 5), check("y", "2026-12-12", 5)], TODAY).nextDueDate).toBe("2026-12-12");
  });
});

describe("groupByWeek", () => {
  it("מקבץ לחלונות של שבעה ימים מהיום, ומדלג על שבוע ריק", () => {
    const groups = groupByWeek([check("a", "2026-12-15", 100), check("b", "2026-12-09", 50), check("c", "2026-12-30", 10)], TODAY);
    expect(groups.map((g) => [g.index, g.start, g.end, g.total])).toEqual([
      [0, "2026-12-09", "2026-12-15", 150],
      [3, "2026-12-30", "2027-01-05", 10],
    ]);
    expect(groups[0]?.checks.map((c) => c.id)).toEqual(["b", "a"]);
  });
  it("מתעלם משיק שתאריכו עבר", () => {
    expect(groupByWeek([check("old", "2026-12-01", 100)], TODAY)).toEqual([]);
  });
});

describe("buildCheckFlow", () => {
  const flow = buildCheckFlow(
    [check("a", "2026-12-09", 1000.1), check("b", "2026-12-09", 0.2), check("c", "2026-12-31", 7000), check("d", "2027-01-07", 300), check("e", "2027-01-08", 1), check("in", "2026-12-10", 400, "incoming")],
    TODAY,
  );
  it("שלושים שורות, מהיום", () => {
    expect(flow.days).toHaveLength(30);
    expect(flow.from).toBe(TODAY);
    expect(flow.to).toBe("2027-01-07");
  });
  it("מסכם יום מדויק לאגורה, ומפריד נכנס מיוצא", () => {
    expect(flow.days[0]).toEqual({ date: TODAY, out: 1000.3, in: 0, count: 2 });
    expect(flow.days[1]?.in).toBe(400);
    expect(flow.totalOut).toBe(8300.3);
    expect(flow.totalIn).toBe(400);
  });
  it("שיק שמחוץ לחלון לא נספר", () => {
    expect(flow.count).toBe(5);
  });
  it("ארבעה שבועות, והאחרון כולל את הימים שנשארו", () => {
    expect(flow.weeks.map((w) => w.days.length)).toEqual([7, 7, 7, 9]);
    expect(flow.weeks[3]?.out).toBe(7300);
    expect(flow.weeks.reduce((s, w) => s + w.out, 0)).toBeCloseTo(flow.totalOut, 2);
  });
  it("היום הכבד ביותר", () => {
    expect(flow.peakDay?.date).toBe("2026-12-31");
    expect(buildCheckFlow([], TODAY).peakDay).toBeNull();
  });
});
