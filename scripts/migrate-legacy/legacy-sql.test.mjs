import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { STAGES, checkEnv, clientConfig, parseArgs, redact } from "./config.mjs";
import {
  FORBIDDEN_LEGACY_WORDS,
  LEGACY_SESSION_SQL,
  LEGACY_SQL,
  createLegacyReader,
  forbiddenWordsIn,
  isReadOnlySelect,
} from "./legacy-sql.mjs";
import { renderReport, renderTable, salesMonthlyTable, salesStoreTable } from "./report.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));

describe("המסד הישן נקרא בלבד", () => {
  it("כל שאילתה מול המסד הישן היא SELECT אחד, בלי פקודת כתיבה ובלי DDL", () => {
    expect(Object.keys(LEGACY_SQL).length).toBeGreaterThan(0);
    for (const [name, sql] of Object.entries(LEGACY_SQL)) {
      expect(forbiddenWordsIn(sql), name).toEqual([]);
      expect(isReadOnlySelect(sql), name).toBe(true);
      expect(sql, name).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE)\b/i);
    }
  });

  it("גם פקודות ההכנה של החיבור אינן כותבות, והן פותחות טרנזקציה לקריאה בלבד", () => {
    for (const [name, sql] of Object.entries(LEGACY_SESSION_SQL)) {
      expect(forbiddenWordsIn(sql), name).toEqual([]);
      expect(sql, name).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE)\b/i);
    }
    expect(LEGACY_SESSION_SQL.readOnlyDefault).toBe("set default_transaction_read_only = on");
    expect(LEGACY_SESSION_SQL.begin).toMatch(/read only$/);
    expect(LEGACY_SESSION_SQL.end).toBe("rollback");
  });

  it("הבודק עצמו תופס כתיבה", () => {
    for (const word of ["insert", "update", "delete", "truncate", "alter", "drop", "create"]) {
      expect(FORBIDDEN_LEGACY_WORDS).toContain(word);
    }
    expect(isReadOnlySelect("select 1")).toBe(true);
    expect(isReadOnlySelect("select 1; delete from t")).toBe(false);
    expect(isReadOnlySelect("with x as (delete from t returning 1) select * from x")).toBe(false);
    expect(isReadOnlySelect("select * into copy_t from t")).toBe(false);
    expect(isReadOnlySelect("UPDATE t set a = 1")).toBe(false);
    expect(isReadOnlySelect("select nextval('s')")).toBe(false);
    expect(forbiddenWordsIn("select updated_at, created_at from t")).toEqual([]);
  });

  it("שאר הקוד לא מדבר עם המסד הישן אלא דרך הקורא", () => {
    for (const file of readdirSync(here).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs") && f !== "legacy-sql.mjs")) {
      const source = readFileSync(here + file, "utf8");
      expect(source, file).not.toMatch(/legacyClient\s*\.\s*query/);
      expect(source, file).not.toMatch(/legacy\s*\.\s*query/);
    }
  });

  it("הקורא מכין את החיבור, מסרב לשם שאינו ברשימה, ועוצר אם החיבור אינו לקריאה בלבד", async () => {
    const sent = [];
    const fake = (state) => ({
      query: async (sql) => {
        sent.push(sql);
        if (sql === LEGACY_SQL.readOnlyState) return { rows: [state] };
        return { rows: [{ n: 1 }] };
      },
    });
    const reader = await createLegacyReader(fake({ tx_read_only: "on", default_read_only: "on" }));
    expect(sent.slice(0, 3)).toEqual([LEGACY_SESSION_SQL.readOnlyDefault, LEGACY_SESSION_SQL.begin, LEGACY_SQL.readOnlyState]);
    await expect(reader.read("delete from public.agents")).rejects.toThrow();
    await expect(reader.read("toString")).rejects.toThrow();
    expect(await reader.read("warehouses")).toEqual([{ n: 1 }]);
    await reader.read("warehouses");
    expect(sent.filter((s) => s === LEGACY_SQL.warehouses).length).toBe(1);
    for (const sql of sent) expect(forbiddenWordsIn(sql)).toEqual([]);

    await expect(createLegacyReader(fake({ tx_read_only: "off", default_read_only: "on" }))).rejects.toThrow(/קריאה בלבד/);
    await expect(createLegacyReader(fake({ tx_read_only: "on", default_read_only: "off" }))).rejects.toThrow(/קריאה בלבד/);
  });
});

describe("פרמטרים ומשתני סביבה", () => {
  it("ברירת המחדל היא dry-run על כל השלבים", () => {
    expect(parseArgs([])).toEqual({ mode: "dry-run", stages: STAGES, reportPath: "./legacy-migration-report.md", help: false });
    expect(parseArgs(["--apply", "--stage", "sales", "--report", "/tmp/r.md"])).toMatchObject({
      mode: "apply",
      stages: ["sales"],
      reportPath: "/tmp/r.md",
    });
    expect(STAGES).toEqual(["stores", "employees", "products", "sales", "reported"]);
  });

  it("פרמטר שגוי נדחה", () => {
    expect(() => parseArgs(["--stage", "payroll"])).toThrow();
    expect(() => parseArgs(["--stage"])).toThrow();
    expect(() => parseArgs(["--dry-run", "--apply"])).toThrow();
    expect(() => parseArgs(["--force"])).toThrow();
  });

  it("מסרב לרוץ בלי שתי מחרוזות חיבור שונות, ולא מדפיס אותן", () => {
    const a = "postgresql://user:s3cretpass@db.old.example:5432/postgres";
    const b = "postgresql://user:otherpass@db.new.example:5432/postgres";
    expect(checkEnv({ LEGACY_DATABASE_URL: a, COMPASS_DATABASE_URL: b })).toEqual({ legacyUrl: a, compassUrl: b });
    expect(() => checkEnv({})).toThrow(/LEGACY_DATABASE_URL, COMPASS_DATABASE_URL/);
    expect(() => checkEnv({ LEGACY_DATABASE_URL: a })).toThrow(/COMPASS_DATABASE_URL/);
    expect(() => checkEnv({ LEGACY_DATABASE_URL: a, COMPASS_DATABASE_URL: " " })).toThrow();
    for (const same of [a, "postgresql://someone:else@db.old.example/postgres", "postgres://x@DB.OLD.EXAMPLE:5432/postgres?sslmode=require"]) {
      let message = "";
      try {
        checkEnv({ LEGACY_DATABASE_URL: a, COMPASS_DATABASE_URL: same });
      } catch (error) {
        message = error.message;
      }
      expect(message).toMatch(/אותו מסד/);
      expect(message).not.toContain("s3cretpass");
      expect(message).not.toContain("db.old.example");
    }
    expect(() => checkEnv({ LEGACY_DATABASE_URL: "https://x", COMPASS_DATABASE_URL: b })).toThrow(/LEGACY_DATABASE_URL/);
  });

  it("הצפנה מול שרת מרוחק, בלי הצפנה מול מסד מקומי", () => {
    expect(clientConfig("postgresql://u:p@db.example.com:5432/postgres").ssl).toEqual({ rejectUnauthorized: false });
    expect(clientConfig("postgresql://u:p@db.example.com/postgres?sslmode=verify-full").ssl).toBeUndefined();
    expect(clientConfig("postgresql://postgres@localhost/compass?host=/tmp&port=54329").ssl).toBeUndefined();
    expect(clientConfig("postgresql://postgres@%2Ftmp:54329/compass").ssl).toBeUndefined();
    expect(clientConfig("postgresql://postgres@127.0.0.1:5432/x").ssl).toBeUndefined();
  });

  it("הודעת שגיאה מנוקה מכל פרט של החיבור", () => {
    const url = "postgresql://dbuser:s3cret%21pass@db.project.example:5432/postgres";
    const message = `getaddrinfo ENOTFOUND db.project.example; auth failed for dbuser with s3cret!pass (${url})`;
    const clean = redact(message, [url, ""]);
    for (const leak of ["s3cret", "db.project.example", "dbuser", "postgresql://"]) expect(clean).not.toContain(leak);
  });
});

describe("דוח ההשוואה", () => {
  it("טבלה מיושרת", () => {
    expect(renderTable(["א", "ב"], [["1", "22222"]])).toBe("| א   | ב     |\n| --- | ----- |\n| 1   | 22222 |");
  });

  it("חודש זהה לא מסומן; הפרש שהדילוגים מסבירים מסומן; הפרש לא מוסבר מודגש", () => {
    const legacy = [
      { month: "2026-06", rows: 2, qty: "3", revenue: "300.00" },
      { month: "2026-07", rows: 2, qty: "2", revenue: "200.00" },
      { month: "2026-08", rows: 1, qty: "1", revenue: "100.00" },
    ];
    const fresh = new Map([
      ["2026-06", { rows: 2, qty: 3, revenue: 300 }],
      ["2026-07", { rows: 1, qty: 1, revenue: 150 }],
      ["2026-08", { rows: 1, qty: 1, revenue: 60 }],
    ]);
    const skipped = new Map([["2026-07", { rows: 1, qty: 1, revenue: 50 }]]);
    const t = salesMonthlyTable(legacy, fresh, skipped);
    const mark = (month) => t.rows.find((r) => r[0] === month).at(-1);
    expect(mark("2026-06")).toBe("");
    expect(mark("2026-07")).toBe("≠ דילוגים");
    expect(mark("2026-08")).toBe("⚠ לא מוסבר");
    expect(t.flagged).toBe(2);
    expect(t.unexplained).toBe(1);
    expect(t.rows.at(-1)[0]).toBe("סך הכול");
    expect(t.rows.at(-1)[5]).toBe("600.00");
  });

  it("לפי מחסן: רק 12 החודשים האחרונים, עם סימון הפרש", () => {
    const legacy = new Map();
    const fresh = new Map();
    for (let m = 1; m <= 14; m += 1) {
      const month = m <= 12 ? `2025-${String(m).padStart(2, "0")}` : `2026-${String(m - 12).padStart(2, "0")}`;
      legacy.set(`1|${month}`, { rows: 1, qty: 1, revenue: 100 });
      fresh.set(`1|${month}`, { rows: 1, qty: 1, revenue: month === "2026-02" ? 90 : 100 });
    }
    legacy.set("unknown|2026-02", { rows: 1, qty: 1, revenue: 5 });
    const t = salesStoreTable(legacy, fresh, new Map([[1, "סניף א"]]));
    expect(t.rows.length).toBe(13);
    expect(t.rows.some((r) => r[1] === "2025-02")).toBe(false);
    expect(t.rows.filter((r) => r.at(-1) === "≠").map((r) => `${r[0]} ${r[1]}`)).toEqual(["(מחסן לא מזוהה) 2026-02", "סניף א 2026-02"]);
    expect(t.flagged).toBe(2);
  });

  it("הדוח המלא נבנה גם בלי ריענון", () => {
    const text = renderReport({
      mode: "dry-run",
      generatedAt: "2026-12-09T00:00:00.000Z",
      stages: [{ name: "stores", title: "מחסנים", lines: [["שורות", "3"]], skipped: [{ label: "סיבה", rows: 1 }], tables: [], notes: ["הערה"] }],
      refresh: null,
    });
    expect(text).toContain("dry-run");
    expect(text).toContain("## מחסנים (`stores`)");
    expect(text).toContain("לא רץ ב-dry-run");
  });
});
