import { describe, expect, it } from "vitest";
import type { ReceiptAlertRow } from "../types";
import {
  compareUrgency,
  daysBetween,
  daysLeftText,
  isExemptBySales,
  lineStatus,
  linesCountText,
  soldFraction,
  sortByUrgency,
  sortStuck,
  summarizeToday,
  toReceiptLine,
  urgencyTone,
  type LineFacts,
} from "./receipt-status";

/** שורה שנכנסה לפני 12 יום בחלון של 14, התראה 3 ימים לפני: נשארו יומיים. */
function facts(over: Partial<LineFacts> = {}): LineFacts {
  return {
    qtyReceived: 4,
    qtySold: 1,
    qtyRemaining: 3,
    returnDeadline: "2026-12-11",
    alertFrom: "2026-12-08",
    daysLeft: 2,
    aboveCostThreshold: true,
    decision: null,
    ...over,
  };
}
const ALL = { minSoldPct: 100 };

describe("lineStatus", () => {
  it("הדוגמה של בעל המערכת: 4 רמקולים, נמכר אחד, יומיים לסוף החלון", () => {
    expect(lineStatus(facts(), ALL)).toBe("needs_decision");
  });

  it("לפני ימי ההתראה השורה רק במעקב", () => {
    expect(lineStatus(facts({ daysLeft: 4 }), ALL)).toBe("watching");
    expect(lineStatus(facts({ daysLeft: 14 }), ALL)).toBe("watching");
  });

  it("ההתראה מתחילה בדיוק 3 ימים לפני סוף החלון", () => {
    expect(lineStatus(facts({ daysLeft: 3 }), ALL)).toBe("needs_decision");
  });

  it("היום האחרון עדיין בתוך החלון; למחרת החלון סגור", () => {
    expect(lineStatus(facts({ daysLeft: 0 }), ALL)).toBe("needs_decision");
    expect(lineStatus(facts({ daysLeft: -1 }), ALL)).toBe("window_closed");
    expect(lineStatus(facts({ daysLeft: -60 }), ALL)).toBe("window_closed");
  });

  it("מספר ימי ההתראה נגזר מהתאריכים של המסד, לא מקבוע", () => {
    const sevenDayAlert = facts({ alertFrom: "2026-12-04", daysLeft: 6 });
    expect(lineStatus(sevenDayAlert, ALL)).toBe("needs_decision");
    const noAlert = facts({ alertFrom: "2026-12-11", daysLeft: 1 });
    expect(lineStatus(noAlert, ALL)).toBe("watching");
    expect(lineStatus({ ...noAlert, daysLeft: 0 }, ALL)).toBe("needs_decision");
  });

  it("שורה שעלות היחידה בה לא מעל הסף פטורה", () => {
    expect(lineStatus(facts({ aboveCostThreshold: false }), ALL)).toBe("exempt_cost");
    expect(lineStatus(facts({ aboveCostThreshold: false, daysLeft: -30 }), ALL)).toBe("exempt_cost");
  });

  it("שורה שנמכרה כולה פטורה, גם אחרי שהחלון נסגר", () => {
    const sold = { qtySold: 4, qtyRemaining: 0 };
    expect(lineStatus(facts(sold), ALL)).toBe("exempt_sold");
    expect(lineStatus(facts({ ...sold, daysLeft: -5 }), ALL)).toBe("exempt_sold");
  });

  it("בסף 100 כל יחידה שנשארה מתריעה", () => {
    expect(lineStatus(facts({ qtySold: 3, qtyRemaining: 1 }), ALL)).toBe("needs_decision");
  });

  it("בסף 50 מתריעים רק כשנמכר פחות מחצי", () => {
    const half = { minSoldPct: 50 };
    expect(lineStatus(facts({ qtySold: 1, qtyRemaining: 3 }), half)).toBe("needs_decision");
    expect(lineStatus(facts({ qtySold: 2, qtyRemaining: 2 }), half)).toBe("exempt_sold");
    expect(lineStatus(facts({ qtySold: 3, qtyRemaining: 1 }), half)).toBe("exempt_sold");
  });

  it("החלטה שממתינה לביצוע קודמת לכול, גם אם הסחורה נמכרה בינתיים", () => {
    const pending = { decision: { execution: "pending" as const } };
    expect(lineStatus(facts(pending), ALL)).toBe("decided_pending");
    expect(lineStatus(facts({ ...pending, qtySold: 4, qtyRemaining: 0 }), ALL)).toBe("decided_pending");
    expect(lineStatus(facts({ ...pending, daysLeft: -10 }), ALL)).toBe("decided_pending");
  });

  it("החלטה שבוצעה סוגרת את השורה", () => {
    expect(lineStatus(facts({ decision: { execution: "done" } }), ALL)).toBe("closed");
  });

  it("החלטה שבוטלה לא נחשבת", () => {
    expect(lineStatus(facts({ decision: { execution: "canceled" } }), ALL)).toBe("needs_decision");
  });

  it("כשהגדרה חסרה במסד לא מנחשים", () => {
    expect(lineStatus(facts({ aboveCostThreshold: null }), ALL)).toBe("missing_settings");
    expect(lineStatus(facts({ daysLeft: null }), ALL)).toBe("missing_settings");
    expect(lineStatus(facts({ returnDeadline: null }), ALL)).toBe("missing_settings");
    expect(lineStatus(facts({ alertFrom: null }), ALL)).toBe("missing_settings");
  });
});

describe("isExemptBySales, soldFraction", () => {
  it("אחוז המכירה חתוך בין 0 ל-1", () => {
    expect(soldFraction({ qtyReceived: 4, qtySold: 1 })).toBe(0.25);
    expect(soldFraction({ qtyReceived: 4, qtySold: 9 })).toBe(1);
    expect(soldFraction({ qtyReceived: 0, qtySold: 0 })).toBeNull();
  });
  it("סף 0 פוטר הכול; שורה בלי כמות פטורה", () => {
    expect(isExemptBySales({ qtyReceived: 4, qtySold: 0, qtyRemaining: 4 }, 0)).toBe(true);
    expect(isExemptBySales({ qtyReceived: 0, qtySold: 0, qtyRemaining: 0 }, 100)).toBe(true);
  });
});

describe("daysBetween", () => {
  it("סופר ימי לוח, גם מעבר לחודש ולשנה", () => {
    expect(daysBetween("2026-12-08", "2026-12-11")).toBe(3);
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
    expect(daysBetween("2026-12-11", "2026-12-08")).toBe(-3);
    expect(daysBetween("לא תאריך", "2026-12-08")).toBeNull();
  });
});

describe("מיון", () => {
  const line = (lineId: number, daysLeft: number | null, remainingValue: number) => ({ lineId, daysLeft, remainingValue });

  it("מה שנסגר קודם ראשון; באותו יום, הכסף הגדול קודם", () => {
    const sorted = sortByUrgency([line(1, 3, 9000), line(2, 0, 1200), line(3, 0, 5000), line(4, null, 99999), line(5, 1, 100)]);
    expect(sorted.map((l) => l.lineId)).toEqual([3, 2, 5, 1, 4]);
  });
  it("יציב כשהכול שווה, ולא משנה את המערך המקורי", () => {
    const input = [line(2, 1, 100), line(1, 1, 100)];
    expect(sortByUrgency(input).map((l) => l.lineId)).toEqual([1, 2]);
    expect(input[0]?.lineId).toBe(2);
    expect(compareUrgency(line(1, 1, 100), line(1, 1, 100))).toBe(0);
  });
  it("תקועים: הכסף הגדול קודם, ואז מי שתקוע יותר זמן", () => {
    const sorted = sortStuck([line(1, -5, 2000), line(2, -60, 2000), line(3, -1, 8000)]);
    expect(sorted.map((l) => l.lineId)).toEqual([3, 2, 1]);
  });
});

describe("ניסוח", () => {
  it("ימים שנשארו", () => {
    expect(daysLeftText(0)).toBe("היום היום האחרון להחזרה");
    expect(daysLeftText(1)).toBe("מחר היום האחרון להחזרה");
    expect(daysLeftText(2)).toBe("נשארו יומיים להחזרה");
    expect(daysLeftText(3)).toBe("נשארו 3 ימים להחזרה");
    expect(daysLeftText(-1)).toBe("החלון נסגר אתמול");
    expect(daysLeftText(-2)).toBe("החלון נסגר לפני יומיים");
    expect(daysLeftText(-61)).toBe("החלון נסגר לפני 61 ימים");
    expect(daysLeftText(null)).toBe("אין תאריך");
  });
  it("צבע הדחיפות", () => {
    expect(urgencyTone(0)).toBe("danger");
    expect(urgencyTone(1)).toBe("danger");
    expect(urgencyTone(3)).toBe("warning");
    expect(urgencyTone(null)).toBe("neutral");
  });
  it("ספירת שורות", () => {
    expect(linesCountText(1)).toBe("שורה אחת");
    expect(linesCountText(5)).toBe("5 שורות");
  });
});

describe("summarizeToday", () => {
  it("סופר, מסכם כסף ומוצא את הקרובה ביותר", () => {
    expect(
      summarizeToday([
        { remainingValue: 5400, daysLeft: 2 },
        { remainingValue: 2600.5, daysLeft: 0 },
      ]),
    ).toEqual({ count: 2, stuckValue: 8000.5, nearestDaysLeft: 0 });
  });
  it("רשימה ריקה", () => {
    expect(summarizeToday([])).toEqual({ count: 0, stuckValue: 0, nearestDaysLeft: null });
  });
});

describe("toReceiptLine", () => {
  const row: ReceiptAlertRow = {
    receipt_line_id: 7,
    receipt_id: 3,
    doc_number: "1001",
    supplier_id: 1,
    supplier_name: "ספק לדוגמה",
    store_id: 2,
    store_name: "סניף א",
    product_id: 9,
    product_name: "רמקול לדוגמה",
    item_code: "A-1",
    received_on: "2026-11-27",
    unit_cost: 1800,
    qty_received: 4,
    qty_sold: 1,
    qty_remaining: 3,
    remaining_value: 5400,
    last_sale_date: null,
    as_of_date: "2026-12-08",
    deadline_overridden: false,
    return_deadline: "2026-12-11",
    alert_from: "2026-12-08",
    days_left: 2,
    above_cost_threshold: true,
    decision_id: null,
    decision_action: null,
    decision_execution: null,
    decision_by: null,
    decision_at: null,
    decision_target_store_id: null,
    decision_note: null,
    decision_qty: null,
    decision_discount_pct: null,
  };

  it("ממפה שורה מהמסד וקובע מצב", () => {
    const line = toReceiptLine(row, ALL);
    expect(line).toMatchObject({ lineId: 7, receiptId: 3, productName: "רמקול לדוגמה", remainingValue: 5400, decision: null });
    expect(line.status).toBe("needs_decision");
  });
  it("מספרים שחזרו כמחרוזת הופכים למספרים", () => {
    const line = toReceiptLine({ ...row, remaining_value: "5400.00" as unknown as number }, ALL);
    expect(line.remainingValue).toBe(5400);
  });
  it("כולל את ההחלטה הקיימת", () => {
    const line = toReceiptLine(
      {
        ...row,
        decision_id: 11,
        decision_action: "discount",
        decision_execution: "pending",
        decision_by: "u1",
        decision_at: "2026-12-08T10:00:00Z",
        decision_note: "עד סוף החודש",
        // numeric חוזר מהמסד כמחרוזת
        decision_discount_pct: "15.00" as unknown as number,
      },
      ALL,
    );
    expect(line.decision).toEqual({
      id: 11,
      action: "discount",
      execution: "pending",
      by: "u1",
      at: "2026-12-08T10:00:00Z",
      targetStoreId: null,
      note: "עד סוף החודש",
      qty: null,
      discountPct: 15,
    });
    expect(line.status).toBe("decided_pending");
  });
  it("העברה: סניף היעד מגיע מה-view", () => {
    const line = toReceiptLine(
      { ...row, decision_id: 12, decision_action: "transfer", decision_execution: "pending", decision_target_store_id: 4 },
      ALL,
    );
    expect(line.decision).toMatchObject({ targetStoreId: 4, discountPct: null, note: null });
  });
});
