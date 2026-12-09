/**
 * כללי הסיסמה, במקום אחד. נאכפים בשרת (פעולת קביעת הסיסמה) ומוצגים במסך כלשונם.
 *
 * שלושה כללים בלבד: אורך, לא רק ספרות, לא כתובת האימייל. אין דרישה לאות גדולה,
 * ספרה או סימן: דרישות כאלה מייצרות סיסמאות צפויות, ואורך הוא מה שמגן.
 */
import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 12;
/** הגבול של Supabase (bcrypt): 72 בתים. אות עברית תופסת שניים. */
export const PASSWORD_MAX_BYTES = 72;

export const PASSWORD_RULES: readonly string[] = [
  `לפחות ${PASSWORD_MIN_LENGTH} תווים. משפט של כמה מילים הוא סיסמה טובה.`,
  "לא רק ספרות.",
  "לא כתובת האימייל שלכם.",
];

const characters = (value: string) => Array.from(value).length;
const bytes = (value: string) => new TextEncoder().encode(value).length;

const passwordSchema = z
  .string({ error: "צריך להקליד סיסמה." })
  .refine((value) => characters(value) >= PASSWORD_MIN_LENGTH, {
    error: `הסיסמה קצרה מדי. צריך לפחות ${PASSWORD_MIN_LENGTH} תווים.`,
  })
  .refine((value) => bytes(value) <= PASSWORD_MAX_BYTES, { error: "הסיסמה ארוכה מדי. עד 72 תווים באנגלית." })
  .refine((value) => !/^\d+$/.test(value), { error: "סיסמה של ספרות בלבד קלה מדי לניחוש. הוסיפו אותיות או מילים." });

const inputSchema = z.object({ password: passwordSchema, confirm: z.string({ error: "צריך להקליד את הסיסמה שוב." }) });

export type PasswordCheck =
  | { ok: true; password: string }
  | { ok: false; field: "password" | "confirm"; message: string };

/** בודק סיסמה חדשה ואת ההקלדה החוזרת. הסיסמה לא נחתכת ולא משתנה. */
export function checkNewPassword(input: { password: unknown; confirm: unknown; email: string | null }): PasswordCheck {
  const parsed = inputSchema.safeParse({ password: input.password, confirm: input.confirm });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      field: issue?.path[0] === "confirm" ? "confirm" : "password",
      message: issue?.message ?? "הסיסמה לא תקינה.",
    };
  }
  const { password, confirm } = parsed.data;
  const email = input.email?.trim().toLowerCase();
  if (email && password.trim().toLowerCase() === email) {
    return { ok: false, field: "password", message: "הסיסמה לא יכולה להיות כתובת האימייל שלכם." };
  }
  if (password !== confirm) {
    return { ok: false, field: "confirm", message: "שתי ההקלדות לא זהות. הקלידו שוב." };
  }
  return { ok: true, password };
}
