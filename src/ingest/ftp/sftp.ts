/**
 * לקוח ה-SFTP האמיתי מול קומקס (ssh2-sftp-client). חיבור אחד לכל ריצה.
 *
 * פרטי החיבור מגיעים כפרמטר מהנתיב, שקורא אותם דרך getFtpEnv() ב-src/lib/env.ts.
 * אין כאן קריאה ל-process.env ואין ערכי ברירת מחדל.
 *
 * אימות השרת: כש-COMAX_SFTP_HOST_FINGERPRINT מוגדר, החיבור נדחה אם מפתח השרת
 * אינו תואם. בלי זה ssh2 מקבל כל מפתח, כמו במערכת הישנה.
 */
import "server-only";

import { createHash } from "node:crypto";
import SftpClient from "ssh2-sftp-client";
import { assertPlainFileName, FtpFileMissingError, type FtpClient, type FtpFileInfo } from "./client";

export type SftpConfig = {
  host: string;
  port: number;
  username: string;
  password: string;
  /** טביעת אצבע SHA256 של מפתח השרת, כפי ש-ssh-keygen מציג ("SHA256:..."). */
  hostFingerprint?: string;
};

const CONNECT_TIMEOUT_MS = 20_000;

function fingerprintOf(key: Buffer): string {
  return `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`;
}

export async function connectSftp(config: SftpConfig): Promise<FtpClient> {
  const sftp = new SftpClient("comax-ingest");
  const expected = config.hostFingerprint?.trim().replace(/=+$/, "");

  await sftp.connect({
    host: config.host,
    port: config.port,
    username: config.username,
    password: config.password,
    readyTimeout: CONNECT_TIMEOUT_MS,
    ...(expected ? { hostVerifier: (key: Buffer) => fingerprintOf(key) === expected } : {}),
  });

  return {
    async list(): Promise<FtpFileInfo[]> {
      const entries = await sftp.list("/");
      return entries
        .filter((entry) => entry.type === "-")
        .map((entry) => ({
          name: entry.name,
          size: entry.size,
          modifiedAt: entry.modifyTime ? new Date(entry.modifyTime) : null,
        }));
    },

    async download(name: string): Promise<Uint8Array> {
      assertPlainFileName(name);
      try {
        const data = await sftp.get(`/${name}`);
        if (Buffer.isBuffer(data)) return data;
        if (typeof data === "string") return Buffer.from(data, "utf8");
        // קובץ בגודל אפס: הספרייה אוספת את התוכן מחלקים, ובלי אף חלק היא לא מחזירה מאגר
        // (מערך ריק או undefined, לפי הגרסה). במקום לנחש את הצורה שואלים את השרת מה גודל
        // הקובץ. קומקס יוצר קבצים ריקים וממלא אותם אחר כך, וכל מי שקורא להורדה מדלג על קובץ ריק.
        const info = await sftp.stat(`/${name}`);
        if (info.size === 0) return new Uint8Array(0);
        throw new Error("ההורדה לא החזירה תוכן");
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (/no such file|not found|ENOENT/i.test(message)) throw new FtpFileMissingError(name);
        throw error;
      }
    },

    async close(): Promise<void> {
      await sftp.end();
    },
  };
}
