import { describe, expect, it } from "vitest";
import { fromComaxFileDate, israelDate, toComaxFileDate } from "./dates";
import type { LandedFile } from "./db/port";
import { FILE_KINDS, identifyFile } from "./file-kinds";
import { earliestRelevantDate, firstOfPreviousMonth, planWork } from "./plan";
import { parseIngestRequest } from "./request";

const f = (name: string, size = 10) => ({ name, size, modifiedAt: null });
const landed = (kind: LandedFile["kind"], businessDate: string): LandedFile => ({
  kind,
  businessDate,
  sha256: "a".repeat(64),
  sizeBytes: 10,
  parseStatus: "parsed",
  rowsFailed: 0,
});
const TODAY = "2026-11-08";

describe("תאריכים", () => {
  it("היום לפי ישראל, גם כשב-UTC עוד אתמול", () => {
    expect(israelDate(new Date("2026-11-08T22:30:00Z"))).toBe("2026-11-09");
    expect(israelDate(new Date("2026-07-08T20:59:00Z"))).toBe("2026-07-08");
    expect(israelDate(new Date("2026-07-08T21:00:00Z"))).toBe("2026-07-09");
  });

  it("תבנית התאריך בשמות הקבצים", () => {
    expect(toComaxFileDate("2026-07-12")).toBe("12.07.26");
    expect(fromComaxFileDate("12.07.26")).toBe("2026-07-12");
    expect(fromComaxFileDate("12.07.2026")).toBe("2026-07-12");
    expect(fromComaxFileDate("31.02.26")).toBeNull();
  });
});

describe("identifyFile", () => {
  it("מזהה קובצי אב וקובצי תנועות", () => {
    expect(identifyFile("Store.txt")).toMatchObject({ kind: "store", date: null });
    expect(identifyFile("DailySales_08.11.26.txt")).toMatchObject({ kind: "daily_sales", date: "2026-11-08" });
    expect(identifyFile("KupaDoc_Header_08.11.26.txt")).toMatchObject({ kind: "kupa_doc_header", date: "2026-11-08" });
  });

  it("מקבל גם את סדר המילים שבהזמנה מול קומקס, ובלי תלות באותיות גדולות", () => {
    expect(identifyFile("Header_KupaDoc_08.11.26.txt")?.kind).toBe("kupa_doc_header");
    expect(identifyFile("lines_kupadoc_08.11.26.TXT")?.kind).toBe("kupa_doc_lines");
    expect(identifyFile("Sochens.txt")?.kind).toBe("sochen");
    expect(identifyFile("ItrotStore_Prt_01.11.26.txt")?.kind).toBe("prt_itrot_store");
  });

  it("270 הן תעודות כניסה ו-470 תעודות העברה; הכול מפוענח חוץ מכותרות 270, שמבנן לא ידוע", () => {
    expect(identifyFile("Lines_270Doc_08.11.26.txt")).toMatchObject({ kind: "doc270_lines", date: "2026-11-08" });
    expect(identifyFile("Doc270_Lines_08.11.26.txt")?.def.registered).toBe(true);
    expect(identifyFile("Header_270Doc_08.11.26.txt")).toMatchObject({ kind: "doc270_header", def: { handling: "land", registered: true } });
    expect(identifyFile("Header_470Doc_08.11.26.txt")).toMatchObject({ kind: "doc470_header", def: { handling: "parse", registered: true } });
    expect(identifyFile("DailyBuy_08.11.26.txt")?.def.handling).toBe("parse");
    expect(identifyFile("Doc270_Lines_08.11.26.txt")?.def.handling).toBe("parse");
    expect(identifyFile("Lines_470Doc_08.11.26.txt")?.kind).toBe("doc470_lines");
    expect(identifyFile("Header_HechzerSpk_08.11.26.txt")).toMatchObject({ kind: "hechzer_spk_header", def: { registered: true } });
    expect(identifyFile("Lines_HechzerSpk_08.11.26.txt")?.def).toMatchObject({ handling: "parse", registered: true });
  });

  it("קובץ לא מוכר, תאריך פגום וקבצים אסורים", () => {
    expect(identifyFile("Mivza_Prt.txt")).toBeNull();
    expect(identifyFile("Reward_For_Prt.txt")?.def.handling).toBe("land");
    expect(identifyFile("Hr_Work_08.11.26.txt")?.def.handling).toBe("land");
    expect(identifyFile("KupaDocLk_Header_08.11.26.txt")?.kind).toBe("kupa_doc_lk_header");
    expect(identifyFile("KupaDocLk_Lines_08.11.26.txt")?.kind).toBe("kupa_doc_lk_lines");
    expect(identifyFile("KupaDoc_Lines_08.11.26.txt")?.kind).toBe("kupa_doc_lines");
    expect(identifyFile("Prt_ItrotStore_Yomi_08.11.26.txt")?.kind).toBe("prt_itrot_store_yomi");
    expect(identifyFile("Prt_ItrotStore_08.11.26.txt")?.kind).toBe("prt_itrot_store");
    expect(identifyFile("DailySales_99.99.26.txt")).toBeNull();
    expect(identifyFile("DailySales_08.11.26.txt.bak")).toBeNull();
    expect(identifyFile("Customers.txt")?.def.handling).toBe("blocked");
    expect(identifyFile("Users.txt")?.def.handling).toBe("blocked");
  });
});

describe("planWork", () => {
  const options = { today: TODAY, lookbackDays: 3 };

  it("ריצה רגילה: קובצי אב בסדר הטעינה, וימים מהישן לחדש", () => {
    const plan = planWork(
      [f("Prt.txt"), f("Store.txt"), f("Departments.txt"), f("DailySales_08.11.26.txt"), f("DailySales_07.11.26.txt"), f("Mivza.txt")],
      [],
      options,
    );
    expect(plan.masters.map((m) => m.kind)).toEqual(["departments", "prt", "store"]);
    expect(plan.days.map((d) => d.date)).toEqual(["2026-11-07", "2026-11-08"]);
    expect(plan.ignored).toBe(1);
    expect(plan.window).toEqual({ from: "2026-11-05", to: "2026-11-08" });
  });

  it("אוסף קובץ ישן שעוד לא נחת, ולא חוזר לקובץ ישן שכבר נחת", () => {
    const listing = [f("DailySales_01.11.26.txt"), f("DailySales_02.11.26.txt"), f("DailySales_08.11.26.txt")];
    const plan = planWork(listing, [landed("daily_sales", "2026-11-02")], options);
    expect(plan.days.map((d) => d.date)).toEqual(["2026-11-01", "2026-11-08"]);
    expect(earliestRelevantDate(listing, options)).toBe("2026-11-01");
  });

  it("ימים אחרונים נבדקים שוב גם אם נחתו, כי קומקס משכתב אותם", () => {
    const plan = planWork([f("DailySales_06.11.26.txt")], [landed("daily_sales", "2026-11-06")], options);
    expect(plan.days.map((d) => d.date)).toEqual(["2026-11-06"]);
  });

  it("קבצים חסומים לא מתוכננים להורדה, ותאריך עתידי לא נלקח", () => {
    const plan = planWork([f("Customers.txt"), f("Users.txt"), f("DailySales_09.11.26.txt")], [], options);
    expect(plan.masters).toEqual([]);
    expect(plan.days).toEqual([]);
    expect(plan.blocked).toEqual(["Customers.txt", "Users.txt"]);
  });

  it("קובצי הכותרת של 270 ו-470 וההחזרות לספק מתוכננים לנחיתה, ואין סוג שממתין למרשם", () => {
    const plan = planWork(
      [
        f("Header_270Doc_08.11.26.txt"),
        f("Lines_270Doc_08.11.26.txt"),
        f("Header_470Doc_08.11.26.txt"),
        f("Header_HechzerSpk_08.11.26.txt"),
        f("Lines_HechzerSpk_08.11.26.txt"),
      ],
      [],
      options,
    );
    expect(plan.unregistered).toEqual([]);
    expect(plan.days[0]?.files.map((x) => x.kind)).toEqual([
      "doc270_lines",
      "doc270_header",
      "doc470_header",
      "hechzer_spk_header",
      "hechzer_spk_lines",
    ]);
    expect(FILE_KINDS.every((d) => d.registered)).toBe(true);
  });

  it("יום שעבר בלי קובצי מכירות, לא בשרת ולא ב-raw, מדווח כחסר; היום עצמו לא", () => {
    const plan = planWork(
      [f("DailySales_07.11.26.txt"), f("KupaDoc_Header_07.11.26.txt"), f("KupaDoc_Lines_07.11.26.txt")],
      [landed("daily_sales", "2026-11-06"), landed("kupa_doc_header", "2026-11-06"), landed("kupa_doc_lines", "2026-11-06")],
      { today: TODAY, lookbackDays: 2 },
    );
    expect(plan.missing).toEqual([]);
    const gap = planWork([f("DailySales_07.11.26.txt")], [], { today: TODAY, lookbackDays: 1 });
    expect(gap.missing).toEqual([
      { kind: "kupa_doc_header", date: "2026-11-07" },
      { kind: "kupa_doc_lines", date: "2026-11-07" },
    ]);
  });

  it("השלמת טווח: רק הקבצים שבטווח", () => {
    const range = { from: "2026-11-02", to: "2026-11-03" };
    const plan = planWork(
      [f("DailySales_01.11.26.txt"), f("DailySales_02.11.26.txt"), f("DailySales_08.11.26.txt")],
      [],
      { today: TODAY, lookbackDays: 3, range },
    );
    expect(plan.days.map((d) => d.date)).toEqual(["2026-11-02"]);
    expect(plan.missing.filter((m) => m.kind === "daily_sales")).toEqual([{ kind: "daily_sales", date: "2026-11-03" }]);
  });
});

describe("planWork: קובץ היתרות", () => {
  const NOV = "Prt_ItrotStore_01.11.26.txt";
  const OCT = "Prt_ItrotStore_01.10.26.txt";
  const SEP = "ItrotStore_Prt_01.09.26.txt";
  const written = new Date("2026-11-08T20:00:00Z");

  it("ה-1 בחודש הקודם, גם בינואר", () => {
    expect(firstOfPreviousMonth("2026-11-08")).toBe("2026-10-01");
    expect(firstOfPreviousMonth("2027-01-01")).toBe("2026-12-01");
    expect(firstOfPreviousMonth("2026-03-31")).toBe("2026-02-01");
  });

  it("הקובץ של החודש הנוכחי ושל הקודם נבדק שוב בכל ריצה, גם כשכבר נחת והתאריך שבשמו ישן", () => {
    const plan = planWork(
      [{ name: NOV, size: 10, modifiedAt: written }, f(OCT), f(SEP), f("DailyInventory_01.11.26.txt")],
      [
        landed("prt_itrot_store", "2026-11-01"),
        landed("prt_itrot_store", "2026-10-01"),
        landed("prt_itrot_store", "2026-09-01"),
        landed("daily_inventory", "2026-11-01"),
      ],
      { today: TODAY, lookbackDays: 3 },
    );
    expect(plan.days.map((d) => [d.date, d.files.map((x) => x.kind)])).toEqual([
      ["2026-10-01", ["prt_itrot_store"]],
      ["2026-11-01", ["prt_itrot_store"]],
    ]);
    // מועד הכתיבה בשרת עובר לתכנון: לפיו נקבע היום של תמונת המלאי.
    expect(plan.days[1]?.files[0]).toEqual({ kind: "prt_itrot_store", name: NOV, size: 10, date: "2026-11-01", modifiedAt: written });
    expect(plan.days[0]?.files[0]?.modifiedAt).toBeNull();
  });

  it("קובץ ישן יותר נאסף רק אם עוד לא נחת, כמו כל קובץ מתוארך", () => {
    const plan = planWork([f(SEP)], [], { today: TODAY, lookbackDays: 3 });
    expect(plan.days.map((d) => d.date)).toEqual(["2026-09-01"]);
    expect(earliestRelevantDate([f(SEP)], { today: TODAY, lookbackDays: 3 })).toBe("2026-09-01");
  });

  it("בהשלמת טווח הקובץ נלקח רק כשה-1 בחודש בתוך הטווח", () => {
    const files = [f(NOV), f("DailySales_05.11.26.txt")];
    const outside = planWork(files, [], { today: TODAY, lookbackDays: 3, range: { from: "2026-11-05", to: "2026-11-05" } });
    expect(outside.days.flatMap((d) => d.files.map((x) => x.kind))).toEqual(["daily_sales"]);
    const inside = planWork(files, [], { today: TODAY, lookbackDays: 3, range: { from: "2026-11-01", to: "2026-11-05" } });
    expect(inside.days.map((d) => d.date)).toEqual(["2026-11-01", "2026-11-05"]);
  });
});

describe("קובצי תעודות שנחתו ולא פוענחו", () => {
  const OLD = "Doc270_Lines_02.11.26.txt";
  const OLD_BUY = "DailyBuy_02.11.26.txt";
  const options = { today: TODAY, lookbackDays: 3 };

  it("נמשכים שוב כל עוד הם בשרת, גם מחוץ לימים האחרונים", () => {
    const files = [f(OLD), f(OLD_BUY), f("DailySales_02.11.26.txt")];
    const landedOnly: LandedFile[] = [
      { ...landed("doc270_lines", "2026-11-02"), parseStatus: "landed" },
      { ...landed("daily_buy", "2026-11-02"), parseStatus: "failed" },
      landed("daily_sales", "2026-11-02"),
    ];
    const plan = planWork(files, landedOnly, options);
    expect(plan.days).toHaveLength(1);
    expect(plan.days[0]?.files.map((x) => x.kind)).toEqual(["daily_buy", "doc270_lines"]);
  });

  it("קובץ שפוענח אינו נמשך שוב, וקובץ אחר שנחת בלבד (אין לו מפענח) אינו נמשך שוב", () => {
    const files = [f(OLD), f("DailyInventory_02.11.26.txt")];
    const done: LandedFile[] = [landed("doc270_lines", "2026-11-02"), { ...landed("daily_inventory", "2026-11-02"), parseStatus: "landed" }];
    expect(planWork(files, done, options).days).toEqual([]);
  });

  it("מחירון שנחת לפני שהיה לו מפענח נמשך שוב כל עוד הוא בשרת; מחירון שפוענח לא", () => {
    const files = [f("PriceListsItems_01.11.26.txt"), f("PriceListsItems_02.11.26.txt")];
    const done: LandedFile[] = [
      { ...landed("price_lists_items", "2026-11-01"), parseStatus: "landed" },
      landed("price_lists_items", "2026-11-02"),
    ];
    const plan = planWork(files, done, options);
    expect(plan.days.map((d) => [d.date, d.files.map((x) => x.kind)])).toEqual([["2026-11-01", ["price_lists_items"]]]);
  });

  it("Htnu (יומן הנהלת החשבונות) חסום: לא מתוכנן למשיכה, גם כשלא נחת מעולם, ושמו מדווח", () => {
    expect(identifyFile("Htnu_08.11.26.txt")?.def.handling).toBe("blocked");
    const plan = planWork([f("Htnu_08.11.26.txt"), f("Htnu_02.11.26.txt")], [], options);
    expect(plan.days).toEqual([]);
    expect(plan.blocked).toEqual(["Htnu_08.11.26.txt", "Htnu_02.11.26.txt"]);
  });

  it("שמות הקבצים שאינם ברשימת הסוגים מוחזרים ממוינים", () => {
    const plan = planWork([f("Zzz.txt"), f("Idx.txt"), f("Store.txt")], [], options);
    expect(plan.ignored).toBe(2);
    expect(plan.ignoredNames).toEqual(["Idx.txt", "Zzz.txt"]);
  });
});

describe("parseIngestRequest", () => {
  const parse = (query: string) => parseIngestRequest(new URLSearchParams(query), TODAY);

  it("בלי פרמטרים: ריצה מתוזמנת רגילה", () => {
    expect(parse("")).toEqual({ ok: true, trigger: "cron", range: undefined });
  });

  it("יום אחד וטווח", () => {
    expect(parse("date=2026-11-05")).toEqual({ ok: true, trigger: "backfill", range: { from: "2026-11-05", to: "2026-11-05" } });
    expect(parse("from=2026-11-01&to=2026-11-08")).toMatchObject({ ok: true, range: { from: "2026-11-01", to: "2026-11-08" } });
  });

  it.each(["date=5/11/2026", "date=2026-02-31", "from=2026-11-01", "from=2026-11-05&to=2026-11-01", "date=2026-11-09", "date=2026-11-01&from=2026-11-01&to=2026-11-02", "from=2026-08-01&to=2026-11-08", "date=2014-12-31"])(
    "דוחה %s",
    (query) => expect(parse(query).ok).toBe(false),
  );
});
