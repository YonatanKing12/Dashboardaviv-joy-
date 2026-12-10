import { describe, expect, it } from "vitest";
import { chunkIds, ID_CHUNK, IncompleteReadError, readAll, readAllByIds } from "./read-all";
import { fakeSupabase, type FakeRow } from "./test-postgrest";

type Db = { schema(name: string): { from(table: string): Builder } };
type Builder = {
  select(columns: string, options?: { count?: "exact" }): Builder;
  in(column: string, values: readonly unknown[]): Builder;
  order(column: string): Builder;
  range(from: number, to: number): PromiseLike<{ data: unknown; error: { message: string } | null; count: number | null }>;
  limit(count: number): PromiseLike<{ data: unknown; error: { message: string } | null; count: number | null }>;
};

const rows = (n: number): FakeRow[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, group_id: (i % 50) + 1, qty: 1 }));
const db = (n: number, maxRows = 1000) => fakeSupabase({ "app.things": rows(n) }, { maxRows });
const things = (fake: ReturnType<typeof db>) => (fake.client as Db).schema("app").from("things");

describe("התחליף ל-PostgREST חותך כמו האמיתי", () => {
  it("limit גדול מ-1,000 מחזיר 1,000 שורות בלי שגיאה", async () => {
    const result = await things(db(2500)).select("id").limit(10_000);
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(1000);
  });
});

describe("readAll", () => {
  it("קורא את כל השורות מעבר לתקרת 1,000 השורות", async () => {
    const fake = db(2500);
    const all = await readAll<{ id: number }>("הדברים", (from, to) => things(fake).select("id", { count: "exact" }).order("id").range(from, to));
    expect(all).toHaveLength(2500);
    expect(new Set(all.map((r) => r.id)).size).toBe(2500);
    expect(fake.requests).toHaveLength(3);
  });

  it("לא מניח שהדף הוא 1,000: גם תקרה נמוכה יותר בשרת לא חותכת", async () => {
    const fake = db(1200, 500);
    const all = await readAll<{ id: number }>("הדברים", (from, to) => things(fake).select("id", { count: "exact" }).order("id").range(from, to));
    expect(all.map((r) => r.id)).toEqual(rows(1200).map((r) => r.id));
  });

  it("בדיוק 1,000 שורות, ואפס שורות: בקשה אחת", async () => {
    for (const n of [0, 1000]) {
      const fake = db(n);
      const all = await readAll("הדברים", (from, to) => things(fake).select("id", { count: "exact" }).order("id").range(from, to));
      expect(all).toHaveLength(n);
      expect(fake.requests).toHaveLength(1);
    }
  });

  it("מעל התקרה של המסך: שגיאה גלויה, לא חיתוך", async () => {
    const fake = db(2500);
    const read = readAll("הדברים", (from, to) => things(fake).select("id", { count: "exact" }).order("id").range(from, to), { maxRows: 2000 });
    await expect(read).rejects.toBeInstanceOf(IncompleteReadError);
    await expect(read).rejects.toThrow("2500");
  });

  it("שאילתה בלי count נכשלת, כי אי אפשר לדעת אם התוצאה שלמה", async () => {
    const fake = db(10);
    await expect(readAll("הדברים", (from, to) => things(fake).select("id").order("id").range(from, to))).rejects.toThrow("ספירה");
  });

  it("שגיאת מסד עוברת הלאה עם שם הקריאה", async () => {
    const fake = fakeSupabase({});
    await expect(
      readAll("הדברים", (from, to) => things(fake).select("id", { count: "exact" }).order("id").range(from, to)),
    ).rejects.toThrow(/הדברים.*does not exist/);
  });

  it("דף ריק לפני הסוף: שגיאה", async () => {
    let call = 0;
    const read = readAll("הדברים", () => {
      call += 1;
      return Promise.resolve({ data: call === 1 ? rows(1000) : [], error: null, count: 1500 });
    });
    await expect(read).rejects.toThrow("1000 שורות מתוך 1500");
  });
});

describe("readAll: הטבלה משתנה בין דף לדף", () => {
  /** שאילתה ממוינת לפי id מעל מערך שאפשר לשנות בין בקשה לבקשה. */
  const paged = (table: { id: number }[], onRequest: (n: number) => void) => {
    let n = 0;
    return (from: number, to: number) => {
      n += 1;
      onRequest(n);
      const sorted = [...table].sort((a, b) => a.id - b.id);
      return Promise.resolve({ data: sorted.slice(from, to + 1), error: null, count: sorted.length });
    };
  };

  it("שורה שנוספה בתחילת המיון בין הדפים: הקריאה מתחילה מחדש, בלי שורה כפולה ובלי שורה חסרה", async () => {
    const table = Array.from({ length: 1500 }, (_, i) => ({ id: i + 1 }));
    const all = await readAll<{ id: number }>(
      "הדברים",
      paged(table, (n) => {
        if (n === 2) table.push({ id: 0 });
      }),
    );
    expect(all).toHaveLength(1501);
    expect(new Set(all.map((r) => r.id)).size).toBe(1501);
  });

  it("שורה שנמחקה בין הדפים: הקריאה מתחילה מחדש ומחזירה את המצב העדכני", async () => {
    const table = Array.from({ length: 1500 }, (_, i) => ({ id: i + 1 }));
    const all = await readAll<{ id: number }>(
      "הדברים",
      paged(table, (n) => {
        if (n === 2) table.shift();
      }),
    );
    expect(all.map((r) => r.id)).toEqual(Array.from({ length: 1499 }, (_, i) => i + 2));
  });

  it("טבלה שמשתנה בכל בקשה: שגיאה גלויה אחרי כמה ניסיונות, לא תוצאה חלקית", async () => {
    const table = Array.from({ length: 1500 }, (_, i) => ({ id: i + 1 }));
    let next = 0;
    const read = readAll<{ id: number }>(
      "הדברים",
      paged(table, () => {
        table.push({ id: (next -= 1) });
      }),
    );
    await expect(read).rejects.toBeInstanceOf(IncompleteReadError);
    await expect(read).rejects.toThrow("השתנ");
  });
});

describe("readAllByIds", () => {
  it("רשימת מזהים ארוכה נכשלת בבקשה אחת, ועוברת בקבוצות", async () => {
    const fake = fakeSupabase({ "app.things": rows(4000) }, { maxFilterChars: 2000 });
    const ids = rows(4000).map((r) => r.id as number);
    const direct = await things(fake).select("id", { count: "exact" }).in("id", ids).order("id").range(0, 999);
    expect(direct.error?.message).toBe("URI too long");

    const all = await readAllByIds<{ id: number }, number>("הדברים", ids, (part, from, to) =>
      things(fake).select("id", { count: "exact" }).in("id", part).order("id").range(from, to),
    );
    expect(all).toHaveLength(4000);
  });

  it("קבוצת מזהים אחת שמחזירה יותר מ-1,000 שורות נקראת עד הסוף", async () => {
    const fake = db(2500);
    const all = await readAllByIds<{ id: number }, number>("הדברים", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25], (part, from, to) =>
      things(fake).select("id", { count: "exact" }).in("group_id", part).order("id").range(from, to),
    );
    expect(all).toHaveLength(1250);
  });

  it("התקרה חלה על הסך של כל הקבוצות", async () => {
    const fake = db(2500);
    const ids = Array.from({ length: ID_CHUNK * 3 }, (_, i) => i + 1);
    await expect(
      readAllByIds("הדברים", ids, (part, from, to) => things(fake).select("id", { count: "exact" }).in("id", part).order("id").range(from, to), {
        maxRows: 500,
      }),
    ).rejects.toThrow("יותר מ-500");
  });

  it("chunkIds מסיר כפילויות ואינו מחזיר קבוצה ריקה", () => {
    expect(chunkIds([1, 1, 2, 3], 2)).toEqual([[1, 2], [3]]);
    expect(chunkIds([])).toEqual([]);
  });
});
