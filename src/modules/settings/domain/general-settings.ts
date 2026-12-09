/**
 * הגדרות כלליות (app.settings): אילו נערכות כאן, ואיך בודקים ערך.
 *
 * הכללים העסקיים, ומאיפה הם באים:
 * 1. app.settings היא מפתח וערך עם טיפוס: מספר, טקסט עד 500 תווים, או כן/לא. למספר יש
 *    טווח מותר (הגירה 0007). אין כאן נתונים עסקיים.
 * 2. המפתח בצורת module.name. הגדרות הקליטות (receipts.*) והרכש (procurement.*) נערכות
 *    במסכים שלהן, ולא כאן, כדי שלא יהיו שני מקומות לאותו ערך.
 * 3. בחירה של המודול: כל מפתח אחר, כולל יעד הרווח הגולמי של המצפן, נערך כאן.
 */
export type SettingLike = {
  key: string;
  value_type: "number" | "text" | "boolean";
  value_number: number | null;
  value_text: string | null;
  value_bool: boolean | null;
  label: string;
  unit: string | null;
  min_value: number | null;
  max_value: number | null;
};

/** מודולים שעורכים את ההגדרות שלהם בעצמם. */
export const SETTINGS_OWNED_ELSEWHERE: ReadonlyArray<{ prefix: string; label: string; path: string }> = [
  { prefix: "receipts.", label: "קליטות", path: "/receipts" },
  { prefix: "procurement.", label: "רכש", path: "/procurement" },
];

export function isEditedHere(key: string): boolean {
  return !SETTINGS_OWNED_ELSEWHERE.some((owner) => key.startsWith(owner.prefix));
}

export function splitSettings<T extends SettingLike>(settings: readonly T[]): { here: T[]; elsewhere: number } {
  const here = settings.filter((s) => isEditedHere(s.key)).sort((a, b) => a.key.localeCompare(b.key));
  return { here, elsewhere: settings.length - here.length };
}

export type SettingValue =
  | { value_number: number; value_text: null; value_bool: null }
  | { value_number: null; value_text: string; value_bool: null }
  | { value_number: null; value_text: null; value_bool: boolean };

export type SettingCheck = { ok: true; value: SettingValue } | { ok: false; message: string };

export function rangeHint(setting: SettingLike): string | undefined {
  const { min_value: min, max_value: max } = setting;
  if (setting.value_type !== "number") return undefined;
  if (min !== null && max !== null) return `בין ${min} ל-${max}`;
  if (min !== null) return `${min} ומעלה`;
  if (max !== null) return `עד ${max}`;
  return undefined;
}

/** בודק ערך שהוקלד מול הטיפוס והטווח של ההגדרה. */
export function checkSettingValue(setting: SettingLike, raw: string | boolean): SettingCheck {
  if (setting.value_type === "boolean") {
    if (typeof raw !== "boolean") return { ok: false, message: "צריך לבחור כן או לא." };
    return { ok: true, value: { value_number: null, value_text: null, value_bool: raw } };
  }
  if (typeof raw !== "string") return { ok: false, message: "הערך לא תקין." };

  if (setting.value_type === "text") {
    const text = raw.trim();
    if (text === "") return { ok: false, message: "צריך להקליד ערך." };
    if (text.length > 500) return { ok: false, message: "הטקסט ארוך מדי. עד 500 תווים." };
    return { ok: true, value: { value_number: null, value_text: text, value_bool: null } };
  }

  const text = raw.trim().replace(",", ".");
  if (text === "" || !/^-?\d+(\.\d+)?$/.test(text)) return { ok: false, message: "צריך להקליד מספר." };
  const value = Number(text);
  if (setting.min_value !== null && value < setting.min_value) {
    return { ok: false, message: `הערך הקטן ביותר שמותר הוא ${setting.min_value}.` };
  }
  if (setting.max_value !== null && value > setting.max_value) {
    return { ok: false, message: `הערך הגדול ביותר שמותר הוא ${setting.max_value}.` };
  }
  return { ok: true, value: { value_number: value, value_text: null, value_bool: null } };
}

/** הערך הנוכחי כטקסט לשדה. */
export function settingInputValue(setting: SettingLike): string {
  if (setting.value_type === "number") return setting.value_number === null ? "" : String(setting.value_number);
  if (setting.value_type === "text") return setting.value_text ?? "";
  return setting.value_bool ? "true" : "false";
}
