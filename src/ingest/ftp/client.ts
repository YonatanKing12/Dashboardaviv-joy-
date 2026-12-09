/**
 * הממשק הקטן שהצינור צריך מה-FTP: רשימת קבצים והורדת קובץ לזיכרון.
 * המימוש האמיתי ב-sftp.ts; הבדיקות רצות מול MemoryFtp שכאן.
 * ה-FTP של קומקס שטוח: כל הקבצים בתיקיית השורש, בלי תיקיות.
 */

export type FtpFileInfo = {
  name: string;
  size: number;
  /** מתי הקובץ שונה לאחרונה בשרת, אם השרת מדווח. */
  modifiedAt: Date | null;
};

export interface FtpClient {
  list(): Promise<FtpFileInfo[]>;
  /** מוריד קובץ שלם לזיכרון. שום דבר לא נכתב לדיסק. */
  download(name: string): Promise<Uint8Array>;
  close(): Promise<void>;
}

/** הקובץ אינו בשרת (עוד לא יוצא, או כבר נמחק). להבדיל מתקלת תקשורת. */
export class FtpFileMissingError extends Error {
  constructor(public readonly fileName: string) {
    super(`הקובץ ${fileName} אינו בשרת`);
    this.name = "FtpFileMissingError";
  }
}

/** שם קובץ בשורש בלבד: בלי נתיב, בלי קפיצה לתיקייה אחרת. */
export function assertPlainFileName(name: string): void {
  if (name === "" || name.includes("/") || name.includes("\\") || name === "." || name === "..") {
    throw new Error(`שם קובץ לא תקין: ${JSON.stringify(name)}`);
  }
}

/** FTP בזיכרון, לבדיקות. */
export class MemoryFtp implements FtpClient {
  private readonly files = new Map<string, Uint8Array>();
  private readonly modified = new Map<string, Date>();
  readonly downloads: string[] = [];
  closed = false;
  /** שמות קבצים שההורדה שלהם תיכשל בתקלת תקשורת. */
  readonly failing = new Set<string>();
  failList = false;

  constructor(files: Record<string, string | Uint8Array> = {}) {
    for (const [name, content] of Object.entries(files)) this.put(name, content);
  }

  /** modifiedAt: מתי הקובץ "נכתב בשרת". בלי ערך, הרשימה מדווחת null כמו שרת שאינו מדווח. */
  put(name: string, content: string | Uint8Array, modifiedAt?: Date): void {
    this.files.set(name, typeof content === "string" ? new TextEncoder().encode(content) : content);
    if (modifiedAt) this.modified.set(name, modifiedAt);
    else this.modified.delete(name);
  }

  remove(name: string): void {
    this.files.delete(name);
    this.modified.delete(name);
  }

  async list(): Promise<FtpFileInfo[]> {
    if (this.failList) throw new Error("connection lost");
    return [...this.files.entries()].map(([name, bytes]) => ({
      name,
      size: bytes.length,
      modifiedAt: this.modified.get(name) ?? null,
    }));
  }

  async download(name: string): Promise<Uint8Array> {
    assertPlainFileName(name);
    if (this.failing.has(name)) throw new Error("connection reset");
    const bytes = this.files.get(name);
    if (!bytes) throw new FtpFileMissingError(name);
    this.downloads.push(name);
    return bytes;
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}
