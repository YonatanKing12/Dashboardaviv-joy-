import { describe, expect, it } from "vitest";
import { transfersEmptyReason } from "./empty-reason";

const ready = { stockDate: "2026-12-08", hasParticipating: true, hasDefaults: true, hasCentral: true };

describe("transfersEmptyReason", () => {
  it("בלי מלאי, זו הסיבה הראשונה", () => {
    expect(transfersEmptyReason({ ...ready, stockDate: null, hasParticipating: false })).toBe("no-stock");
  });

  it("כשאף מחסן לא מסווג, אומרים את זה ולא שולחים להגדיר מינימום ומקסימום", () => {
    expect(transfersEmptyReason({ ...ready, hasParticipating: false, hasDefaults: false, hasCentral: false })).toBe("no-stores");
  });

  it("אחר כך הגדרות חסרות, ואז מחסן מרכזי חסר", () => {
    expect(transfersEmptyReason({ ...ready, hasDefaults: false, hasCentral: false })).toBe("no-defaults");
    expect(transfersEmptyReason({ ...ready, hasCentral: false })).toBe("no-central");
  });

  it("רק כשהכול מוגדר, אין מה להעביר היא תשובה אמיתית", () => {
    expect(transfersEmptyReason(ready)).toBe("nothing-to-move");
  });
});
