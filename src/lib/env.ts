/**
 * משתני סביבה: מקום אחד, עם אימות.
 *
 * - `publicEnv` נטען ומאומת עם טעינת המודול, בשרת ובדפדפן.
 * - `getServerEnv()` מאמת גם את הסודות. `src/instrumentation.ts` קורא לו
 *   בעליית השרת, כך שמשתנה חסר מפיל את השרת מיד ולא בבקשה הראשונה.
 *
 * אין כאן ערכי ברירת מחדל ואין מעקף. כישלון בהגדרה חוסם (ARCHITECTURE סעיף 2).
 */
import { z } from "zod";

const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url({ error: "חייב להיות כתובת מלאה, למשל https://xxxx.supabase.co" }),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1, { error: "חסר" }),
});

const serverSchema = publicSchema.extend({
  SUPABASE_SECRET_KEY: z.string().min(1, { error: "חסר" }),
  CRON_SECRET: z.string().min(32, { error: "חסר או קצר מ-32 תווים" }),
});

export type PublicEnv = z.infer<typeof publicSchema>;
export type ServerEnv = z.infer<typeof serverSchema>;

type EnvSource = Record<string, string | undefined>;

export class EnvError extends Error {
  constructor(problems: string[]) {
    super(
      [
        "הגדרות הסביבה לא תקינות, השרת לא עולה.",
        ...problems.map((p) => `  - ${p}`),
        "השוו מול ‎.env.example ותקנו ב-‎.env.local או בהגדרות Vercel.",
      ].join("\n"),
    );
    this.name = "EnvError";
  }
}

function parse<T>(schema: z.ZodType<T>, source: EnvSource): T {
  // מחרוזת ריקה נחשבת חסרה: כך שורה כמו `CRON_SECRET=` לא עוברת בשקט.
  const cleaned: EnvSource = {};
  for (const [key, value] of Object.entries(source)) {
    cleaned[key] = value === undefined || value.trim() === "" ? undefined : value;
  }
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    throw new EnvError(
      result.error.issues.map((issue) => {
        const name = issue.path.join(".");
        const missing = cleaned[name] === undefined;
        return `${name}: ${missing ? "חסר" : issue.message}`;
      }),
    );
  }
  return result.data;
}

export function parsePublicEnv(source: EnvSource): PublicEnv {
  return parse(publicSchema, source);
}

export function parseServerEnv(source: EnvSource): ServerEnv {
  return parse(serverSchema, source);
}

// Next מטמיע משתני NEXT_PUBLIC_ בדפדפן רק כשהם נקראים בשמם המלא, ולכן הרשימה מפורשת.
export const publicEnv: PublicEnv = parsePublicEnv({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});

let cachedServerEnv: ServerEnv | undefined;

/** שרת בלבד. זורק בדפדפן, כדי שסוד לא יתבקש בטעות מקוד לקוח. */
export function getServerEnv(): ServerEnv {
  if (typeof window !== "undefined") {
    throw new Error("getServerEnv נקרא בדפדפן. סודות זמינים בשרת בלבד.");
  }
  cachedServerEnv ??= parseServerEnv(process.env);
  return cachedServerEnv;
}
