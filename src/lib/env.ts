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

// ה-SFTP של קומקס, לצינור הלילי בלבד. סכמה נפרדת: המשתנים האלה נדרשים רק בנתיב
// ‎/api/cron/ingest, והוא מאמת אותם בתחילת כל ריצה (getFtpEnv). שם אחד לסיסמה,
// כאן וב-‎.env.example: במערכת הישנה הקוד קרא שם אחד והרשימה תיעדה שם אחר.
const ftpSchema = z.object({
  COMAX_SFTP_HOST: z.string().min(1, { error: "חסר" }),
  COMAX_SFTP_PORT: z.coerce
    .number({ error: "חייב להיות מספר פורט" })
    .int({ error: "חייב להיות מספר פורט" })
    .min(1, { error: "חייב להיות מספר פורט" })
    .max(65535, { error: "חייב להיות מספר פורט" }),
  COMAX_SFTP_USER: z.string().min(1, { error: "חסר" }),
  COMAX_SFTP_PASSWORD: z.string().min(1, { error: "חסר" }),
  // רשות: טביעת האצבע של מפתח השרת ("SHA256:..."). כשמוגדרת, חיבור לשרת אחר נדחה.
  COMAX_SFTP_HOST_FINGERPRINT: z
    .string()
    .regex(/^SHA256:[A-Za-z0-9+/]{43}=?$/, { error: 'חייב להיות בצורה "SHA256:..." כפי ש-ssh-keygen מציג' })
    .optional(),
});

export type PublicEnv = z.infer<typeof publicSchema>;
export type ServerEnv = z.infer<typeof serverSchema>;
export type FtpEnv = z.infer<typeof ftpSchema>;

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

export function parseFtpEnv(source: EnvSource): FtpEnv {
  return parse(ftpSchema, source);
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

let cachedFtpEnv: FtpEnv | undefined;

/** שרת בלבד. פרטי ה-SFTP של קומקס; זורק EnvError עם שמות המשתנים החסרים. */
export function getFtpEnv(): FtpEnv {
  if (typeof window !== "undefined") {
    throw new Error("getFtpEnv נקרא בדפדפן. סודות זמינים בשרת בלבד.");
  }
  cachedFtpEnv ??= parseFtpEnv(process.env);
  return cachedFtpEnv;
}
