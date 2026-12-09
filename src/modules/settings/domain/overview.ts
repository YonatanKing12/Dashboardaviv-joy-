/**
 * עמוד הכניסה להגדרות: מה דורש טיפול, ומשפט מצב לכל אזור.
 *
 * הכללים, ומאיפה הם באים:
 * 1. פעולה לפני מידע (ARCHITECTURE 9): מה שדורש החלטה מוצג ראשון, והרשימה ריקה כשהכול תקין.
 * 2. מחסן שלא סווג לא נספר בשום חישוב (DATA_MODEL סעיף 8, הנחה 2), ולכן הוא תמיד דורש טיפול.
 * 3. ריצה שנכשלה או נתונים בפיגור דורשים טיפול (ARCHITECTURE 6.2).
 */
import type { DataStatusSummary } from "./data-status";
import { needsClassification, type StoreLike } from "./stores";

export type AttentionItem = {
  key: "stores" | "data";
  tone: "warning" | "danger";
  title: string;
  detail: string;
  /** הנתיב היחסי בתוך ההגדרות. */
  path: string;
  action: string;
};

export function countLabel(count: number, one: string, many: string): string {
  return count === 1 ? one : `${count} ${many}`;
}

export function buildAttention(stores: readonly StoreLike[] | null, status: DataStatusSummary | null): AttentionItem[] {
  const items: AttentionItem[] = [];

  if (status && (status.tone === "danger" || status.tone === "warning")) {
    items.push({
      key: "data",
      tone: status.tone,
      title: status.headline,
      detail: status.detail,
      path: "/data",
      action: "למצב הנתונים",
    });
  }

  const waiting = stores?.filter(needsClassification).length ?? 0;
  if (waiting > 0) {
    items.push({
      key: "stores",
      tone: "warning",
      title: countLabel(waiting, "מחסן אחד מחכה לסיווג", "מחסנים מחכים לסיווג"),
      detail: "הם הגיעו מקומקס ועוד לא נבחר להם סוג. עד אז המלאי שלהם לא נספר.",
      path: "/stores",
      action: "לסיווג",
    });
  }
  return items.sort((a, b) => Number(b.tone === "danger") - Number(a.tone === "danger"));
}

export function usersSummary(users: ReadonlyArray<{ is_active: boolean }> | null): string {
  if (!users) return "מי נכנס למערכת ובאיזה תפקיד";
  const active = users.filter((u) => u.is_active).length;
  const inactive = users.length - active;
  const base = countLabel(active, "משתמש פעיל אחד", "משתמשים פעילים");
  return inactive > 0 ? `${base}, ${countLabel(inactive, "אחד מושבת", "מושבתים")}` : base;
}

export function storesSummary(stores: readonly StoreLike[] | null): string {
  if (!stores) return "סוג כל מחסן, ומה נספר במלאי";
  const active = stores.filter((s) => s.is_active).length;
  const counted = stores.filter((s) => s.is_active && s.counts_in_inventory).length;
  return `${countLabel(active, "מחסן פעיל אחד", "מחסנים פעילים")}, ${counted} נספרים במלאי`;
}

export type SettingsArea = { path: string; title: string; summary: string };

/** ששת האזורים של ההגדרות, עם משפט מצב לכל אחד. הסדר: מה שנוגעים בו הכי הרבה קודם. */
export function buildAreas(input: {
  users: ReadonlyArray<{ is_active: boolean }> | null;
  stores: readonly StoreLike[] | null;
  status: DataStatusSummary | null;
}): SettingsArea[] {
  return [
    { path: "/users", title: "משתמשים", summary: usersSummary(input.users) },
    { path: "/employees", title: "עובדים", summary: "סניף ותפקיד לכל עובד, ומי כבר לא עובד" },
    { path: "/stores", title: "סניפים ומחסנים", summary: storesSummary(input.stores) },
    { path: "/data", title: "מצב הנתונים", summary: input.status?.headline ?? "מתי נטענו הנתונים מקומקס" },
    { path: "/audit", title: "יומן פעולות", summary: "מי עשה מה ומתי" },
    { path: "/general", title: "הגדרות כלליות", summary: "יעדים וערכים שכל המערכת משתמשת בהם" },
  ];
}
