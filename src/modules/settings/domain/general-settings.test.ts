import { describe, expect, it } from "vitest";
import {
  checkSettingValue,
  isEditedHere,
  rangeHint,
  settingInputValue,
  splitSettings,
  type SettingLike,
} from "./general-settings";

const setting = (over: Partial<SettingLike> = {}): SettingLike => ({
  key: "dashboard.gross_profit_target_pct",
  value_type: "number",
  value_number: 13,
  value_text: null,
  value_bool: null,
  label: "יעד רווח גולמי",
  unit: "%",
  min_value: 0,
  max_value: 100,
  ...over,
});

describe("אילו הגדרות נערכות כאן", () => {
  it("קליטות ורכש נערכות במסכים שלהן", () => {
    expect(isEditedHere("receipts.return_window_days")).toBe(false);
    expect(isEditedHere("procurement.horizon_days")).toBe(false);
    expect(isEditedHere("dashboard.gross_profit_target_pct")).toBe(true);
  });

  it("מפצל ומונה את מה שנערך במקום אחר", () => {
    const result = splitSettings([setting(), setting({ key: "receipts.min_unit_cost" }), setting({ key: "app.name" })]);
    expect(result.here.map((s) => s.key)).toEqual(["app.name", "dashboard.gross_profit_target_pct"]);
    expect(result.elsewhere).toBe(1);
  });
});

describe("checkSettingValue", () => {
  it("מספר בטווח, גם עם פסיק עשרוני", () => {
    expect(checkSettingValue(setting(), " 12,5 ")).toEqual({
      ok: true,
      value: { value_number: 12.5, value_text: null, value_bool: null },
    });
    expect(checkSettingValue(setting(), "0").ok).toBe(true);
    expect(checkSettingValue(setting(), "100").ok).toBe(true);
  });

  it("דוחה מספר מחוץ לטווח, עם הגבול בהודעה", () => {
    const low = checkSettingValue(setting(), "-1");
    const high = checkSettingValue(setting(), "101");
    expect(!low.ok && low.message).toContain("0");
    expect(!high.ok && high.message).toContain("100");
  });

  it("בלי גבול עליון אין תקרה", () => {
    expect(checkSettingValue(setting({ max_value: null }), "999999").ok).toBe(true);
  });

  it("דוחה מה שאינו מספר", () => {
    for (const raw of ["", "abc", "1e5", "12..3", "₪10"]) {
      expect(checkSettingValue(setting(), raw).ok).toBe(false);
    }
    expect(checkSettingValue(setting(), true).ok).toBe(false);
  });

  it("טקסט: חובה, ועד 500 תווים", () => {
    const text = setting({ value_type: "text", value_number: null, value_text: "x", min_value: null, max_value: null });
    expect(checkSettingValue(text, "  שלום ")).toEqual({
      ok: true,
      value: { value_number: null, value_text: "שלום", value_bool: null },
    });
    expect(checkSettingValue(text, "  ").ok).toBe(false);
    expect(checkSettingValue(text, "א".repeat(501)).ok).toBe(false);
  });

  it("כן או לא", () => {
    const bool = setting({ value_type: "boolean", value_number: null, value_bool: true });
    expect(checkSettingValue(bool, false)).toEqual({
      ok: true,
      value: { value_number: null, value_text: null, value_bool: false },
    });
    expect(checkSettingValue(bool, "true").ok).toBe(false);
  });
});

describe("תצוגה", () => {
  it("רמז טווח", () => {
    expect(rangeHint(setting())).toBe("בין 0 ל-100");
    expect(rangeHint(setting({ max_value: null }))).toBe("0 ומעלה");
    expect(rangeHint(setting({ min_value: null }))).toBe("עד 100");
    expect(rangeHint(setting({ min_value: null, max_value: null }))).toBeUndefined();
  });

  it("ערך לשדה", () => {
    expect(settingInputValue(setting())).toBe("13");
    expect(settingInputValue(setting({ value_type: "text", value_number: null, value_text: "א" }))).toBe("א");
    expect(settingInputValue(setting({ value_type: "boolean", value_number: null, value_bool: false }))).toBe("false");
  });
});
