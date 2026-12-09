/**
 * בדיקות התזמור מול FTP בזיכרון ומסד בזיכרון. שום דבר כאן לא נוגע ב-FTP או במסד אמיתיים.
 */
import { describe, expect, it } from "vitest";
import { MemoryDb } from "./db/memory";
import { MemoryFtp } from "./ftp/client";
import { runIngest, type IngestOptions } from "./run";
import {
  DEPARTMENTS,
  file,
  headerRow,
  lineRow,
  PRT,
  PRT_GROUPS,
  PRT_SPK,
  prtSpkRow,
  salesRow,
  SNIF,
  SOCHEN,
  stockRow,
  STORE,
  supplierRow,
  SUPPLIERS,
} from "./test-fixtures";

const TODAY = "2026-11-08";
const D = "08.11.26";

const SALES = file(
  salesRow(3, TODAY, 1001, "1.00", "180.00"),
  salesRow(3, TODAY, 1002, "2.00", "140.00"),
  salesRow(12, TODAY, 1001, "1.00", "175.00"),
  salesRow(12, TODAY, 1001, "-1.00", "-175.00"),
  salesRow(12, TODAY, 1002, "1.00", "70.00"),
);
const HEADERS = file(headerRow(70001, 3, TODAY, "320.00", 501), headerRow(70002, 12, TODAY, "70.00", 502));
const LINES = file(
  lineRow(1, 70001, 1001, "1.00", "180.00"),
  lineRow(2, 70001, 1002, "2.00", "140.00"),
  lineRow(1, 70002, 1002, "1.00", "70.00"),
);

function masters(): Record<string, string> {
  return {
    "Departments.txt": DEPARTMENTS,
    "PrtGroups.txt": PRT_GROUPS,
    "Prt.txt": PRT,
    "Store.txt": STORE,
    "Sochen.txt": SOCHEN,
    "Snif.txt": SNIF,
  };
}

function fullDay(): Record<string, string> {
  return {
    ...masters(),
    [`DailySales_${D}.txt`]: SALES,
    [`KupaDoc_Header_${D}.txt`]: HEADERS,
    [`KupaDoc_Lines_${D}.txt`]: LINES,
    [`Doc270_Lines_${D}.txt`]: file([2701801, 3, 1001, "2.0", "65.0000", ".0000", "130.0000", 2, ".0000", "", 152714]),
    [`Htnu_${D}.txt`]: file(["לא", "ידוע", "1"]),
  };
}

function setup(files: Record<string, string> = fullDay()) {
  const ftp = new MemoryFtp(files);
  const db = new MemoryDb();
  const run = (options: Partial<IngestOptions> = {}) =>
    runIngest({ db, connectFtp: async () => ftp }, { trigger: "cron", today: TODAY, lookbackDays: 0, ...options });
  return { ftp, db, run };
}

const storeId = (db: MemoryDb, comaxStoreId: number) => db.stores.find((s) => s.comaxStoreId === comaxStoreId)?.id;
const productId = (db: MemoryDb, comaxItemId: number) => db.products.find((p) => p.comaxItemId === comaxItemId)?.id;

describe("ריצה תקינה", () => {
  it("נוחתת ב-raw, מעדכנת את core, מרעננת את mart ורושמת את הריצה", async () => {
    const { db, ftp, run } = setup();
    const summary = await run();

    expect(summary).toMatchObject({ status: "success", failedStep: null, error: null, rowsFailed: 0, missing: [] });
    expect(summary.filesExpected).toBe(11);
    expect(summary.filesPulled).toBe(11);

    // ישויות אב
    expect(db.departments.size).toBe(2);
    expect(db.products.map((p) => [p.comaxItemId, p.isPseudo])).toEqual([
      [1001, false],
      [1002, false],
      [1003, true],
    ]);
    expect(db.stores.map((s) => [s.comaxCode, s.comaxStoreId, s.kind])).toEqual([
      [1, 3, "unclassified"],
      [5, 12, "unclassified"],
      [100, 16, "unclassified"],
    ]);
    expect(db.employees.map((e) => e.comaxAgentId)).toEqual([501, 502]);

    // מכר יומי: מסוכם לפי מחסן ופריט, החזרה מקוזזת, עלות ריקה
    const sales = db.salesOn(TODAY).map((r) => [r.store_id, r.product_id, r.qty, r.revenue, r.cost]);
    expect(sales).toEqual([
      [storeId(db, 3), productId(db, 1001), 1, 180, null],
      [storeId(db, 3), productId(db, 1002), 2, 140, null],
      [storeId(db, 12), productId(db, 1001), 0, 0, null],
      [storeId(db, 12), productId(db, 1002), 1, 70, null],
    ]);

    // שורות קופה עם סוכן
    expect(db.saleLinesOn(TODAY)).toHaveLength(3);
    expect(db.saleLinesOn(TODAY)[2]).toMatchObject({
      comax_doc_id: 70002,
      store_id: storeId(db, 12),
      employee_id: db.employees.find((e) => e.comaxAgentId === 502)?.id,
    });

    // raw: השורות כפי שהגיעו, וקבצים בלי מפענח נוחתים בלי פענוח
    expect(db.file("daily_sales", TODAY)).toMatchObject({ outcome: { parseStatus: "parsed", rowsParsed: 4, rowsFailed: 0, lineCount: 5 } });
    expect(db.file("daily_sales", TODAY)?.lines[0]?.fields).toHaveLength(10);
    expect(db.file("doc270_lines", TODAY)).toMatchObject({ outcome: { parseStatus: "landed", rowsParsed: null } });
    expect(db.file("htnu", TODAY)?.lines).toHaveLength(1);
    expect(db.file("snif", TODAY)?.outcome?.parseStatus).toBe("landed");

    // mart והרישום
    expect(db.martRefreshes).toEqual([TODAY]);
    expect(db.dataStatusRefreshes).toBe(1);
    expect(db.purges).toBe(1);
    const run1 = db.lastRun();
    expect(run1.status).toBe("success");
    expect(run1.outcome).toMatchObject({ filesPulled: 11, rowsCore: 2 + 2 + 3 + 3 + 2 + 4 + 3, rowsFailed: 0, failedStep: null });
    expect(run1.outcome?.rowsRaw).toBeGreaterThan(0);
    expect(run1.outcome?.steps.length).toBeGreaterThan(3);
    expect(ftp.closed).toBe(true);
  });

  it("קבצים חסומים (לקוחות, משתמשים) לא יורדים לעולם; כותרות 270 ו-470 והחזרות לספק נוחתות ב-raw", async () => {
    const { db, ftp, run } = setup({
      ...fullDay(),
      "Customers.txt": "1\tלקוח לדוגמה\r\n",
      "Users.txt": "1\tמשתמש לדוגמה\r\n",
      [`Header_270Doc_${D}.txt`]: "1\t2\r\n",
      [`Header_470Doc_${D}.txt`]: "1\t2\r\n",
      [`Header_HechzerSpk_${D}.txt`]: "1\t2\r\n",
      [`Lines_HechzerSpk_${D}.txt`]: "1\t2\t3\r\n",
    });
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(ftp.downloads).not.toContain("Customers.txt");
    expect(ftp.downloads).not.toContain("Users.txt");
    expect(db.files.some((f) => f.kind === "customers" || f.kind === "users")).toBe(false);
    for (const kind of ["doc270_header", "doc470_header", "hechzer_spk_header", "hechzer_spk_lines"] as const) {
      expect(db.file(kind, TODAY)).toMatchObject({ outcome: { parseStatus: "landed", rowsParsed: null }, lines: [{ lineNo: 1 }] });
    }
    expect(summary.notes.join("\n")).not.toContain("רשום");
  });

  it("כשיש עלות ידועה למוצר היא נכתבת; למוצר בלי עלות היא נשארת ריקה", async () => {
    const { db, run } = setup();
    await run();
    db.productCosts.push({ productId: productId(db, 1002) ?? 0, kind: "last_purchase", validFrom: "2026-10-01", unitCost: 40 });
    const { ftp } = { ftp: new MemoryFtp({ ...masters(), [`DailySales_${D}.txt`]: SALES + salesRow(16, TODAY, 1002, "1.00", "75.00").join("\t") + "\r\n" }) };
    await runIngest({ db, connectFtp: async () => ftp }, { trigger: "cron", today: TODAY, lookbackDays: 0 });
    const rows = db.salesOn(TODAY);
    expect(rows.find((r) => r.store_id === storeId(db, 3) && r.product_id === productId(db, 1002))).toMatchObject({ cost: 80, cost_kind: "last_purchase" });
    expect(rows.find((r) => r.product_id === productId(db, 1001) && r.store_id === storeId(db, 3))).toMatchObject({ cost: null, cost_kind: null });
  });
});

describe("הרצה חוזרת על אותו יום", () => {
  it("אותם קבצים: שום דבר לא מוכפל, והקבצים שלא השתנו מדולגים", async () => {
    const { db, run } = setup();
    await run();
    const before = { sales: db.salesOn(TODAY).length, lines: db.saleLinesOn(TODAY).length, files: db.files.length };
    const second = await run();

    expect(second.status).toBe("success");
    expect(second.filesUnchanged).toBe(5); // מכר, שתי פתקיות, 270, Htnu
    expect(db.salesOn(TODAY)).toHaveLength(before.sales);
    expect(db.saleLinesOn(TODAY)).toHaveLength(before.lines);
    expect(db.files).toHaveLength(before.files);
    expect(db.products).toHaveLength(3);
    expect(db.stores).toHaveLength(3);
    expect(db.employees).toHaveLength(2);
    // קובצי אב שתוכנם זהה לא נשמרים שוב שורה שורה... אבל כאן זה אותו תאריך, ולכן הוחלפו
    expect(db.runs.map((r) => r.status)).toEqual(["success", "success"]);
  });

  it("קומקס שכתב את היום: שורה שהשתנתה מתעדכנת, ושורה שנעלמה נמחקת מ-core", async () => {
    const { db, ftp, run } = setup();
    await run();
    ftp.put(`DailySales_${D}.txt`, file(salesRow(3, TODAY, 1001, "3.00", "540.00")));
    ftp.put(`KupaDoc_Lines_${D}.txt`, file(lineRow(1, 70001, 1001, "3.00", "540.00")));
    const second = await run();

    expect(second.status).toBe("success");
    expect(db.salesOn(TODAY).map((r) => [r.store_id, r.qty, r.revenue])).toEqual([[storeId(db, 3), 3, 540]]);
    expect(db.saleLinesOn(TODAY).map((r) => [r.comax_doc_id, r.comax_line_id, r.revenue])).toEqual([[70001, 1, 540]]);
    expect(db.files.filter((f) => f.kind === "daily_sales")).toHaveLength(1);
    expect(db.file("daily_sales", TODAY)?.lines).toHaveLength(1);
  });

  it("קובץ אב שלא השתנה מיום ליום: השורות לא נשמרות שוב ב-raw, וה-core עדיין מתעדכן", async () => {
    const { db, ftp } = setup(masters());
    const deps = { db, connectFtp: async () => ftp };
    await runIngest(deps, { trigger: "cron", today: "2026-11-07", lookbackDays: 0 });
    const next = await runIngest(deps, { trigger: "cron", today: TODAY, lookbackDays: 0 });
    expect(next.rowsRaw).toBe(0);
    expect(db.file("prt", TODAY)).toMatchObject({ sameAsFileId: db.file("prt", "2026-11-07")?.id, lines: [], outcome: { parseStatus: "skipped" } });
    expect(db.products).toHaveLength(3);
  });

  it("קובץ ריק (קומקס עוד לא מילא אותו) לא מוחק יום שכבר נטען", async () => {
    const { db, ftp, run } = setup();
    await run();
    ftp.put(`DailySales_${D}.txt`, "");
    const second = await run();
    expect(db.salesOn(TODAY)).toHaveLength(4);
    expect(second.notes.join("\n")).toContain("ריק");
    expect(second.status).toBe("success"); // היום עצמו: ייתכן שעוד לא יוצא
  });

  it("ריצה אחרת פעילה: לא נפתחת ריצה שנייה", async () => {
    const { db, run } = setup();
    await db.startRun({ trigger: "cron", from: TODAY, to: TODAY, staleAfterMinutes: 20 });
    const summary = await run();
    expect(summary.status).toBe("busy");
    expect(db.runs).toHaveLength(1);
    expect(db.files).toHaveLength(0);
  });

  it("ריצה שנקטעה לפני יותר מ-20 דקות נסגרת כנכשלת, והריצה החדשה מתחילה", async () => {
    const { db, run } = setup();
    await db.startRun({ trigger: "cron", from: TODAY, to: TODAY, staleAfterMinutes: 20 });
    const startedAt = Date.now();
    db.now = () => startedAt + 21 * 60_000;
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(db.runs.map((r) => r.status)).toEqual(["failed", "success"]);
  });
});

describe("קובץ חסר", () => {
  it("יום שעבר בלי קובצי מכירות: הריצה חלקית, והיום שיש לו קבצים נטען", async () => {
    const { db, run } = setup();
    const summary = await run({ lookbackDays: 1 });
    expect(summary.status).toBe("partial");
    expect(summary.missing).toEqual(["daily_sales 2026-11-07", "kupa_doc_header 2026-11-07", "kupa_doc_lines 2026-11-07"]);
    expect(db.salesOn(TODAY)).toHaveLength(4);
    expect(db.lastRun().status).toBe("partial");
    expect(db.martRefreshes).toEqual(["2026-11-07"]);
  });

  it("קובצי היום עוד לא יוצאו: לא נחשב חסר", async () => {
    const { run } = setup(masters());
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(summary.missing).toEqual([]);
  });

  it("כותרות קופה בלי קובץ השורות: שורות הקופה לא נטענות, המכר היומי כן", async () => {
    const files = fullDay();
    delete files[`KupaDoc_Lines_${D}.txt`];
    const { db, run } = setup(files);
    const summary = await run();
    expect(summary.status).toBe("partial");
    expect(db.saleLinesOn(TODAY)).toEqual([]);
    expect(db.salesOn(TODAY)).toHaveLength(4);
    expect(db.file("kupa_doc_header", TODAY)?.outcome).toMatchObject({ parseStatus: "failed", errorMessage: "הקובץ התאום חסר" });
  });

  it("קובץ אב חסר (Store.txt): ממשיכים עם המחסנים שכבר רשומים", async () => {
    const files = fullDay();
    delete files["Store.txt"];
    const { db, run } = setup(files);
    db.addStore(1, 3, "סניף א");
    db.addStore(5, 12, "סניף ב");
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(db.salesOn(TODAY)).toHaveLength(4);
  });

  it("FTP ריק לגמרי: הריצה חלקית עם הסבר, לא הצלחה שקטה", async () => {
    const { run } = setup({});
    const summary = await run();
    expect(summary.status).toBe("partial");
    expect(summary.notes.join("\n")).toContain("אף קובץ מוכר");
  });

  it("קובץ ישן שנשאר בשרת ועוד לא נאסף נאסף גם בריצה רגילה", async () => {
    const { db, run } = setup({ ...fullDay(), "DailySales_02.11.26.txt": file(salesRow(3, "2026-11-02", 1001, "1.00", "99.00")) });
    await run();
    expect(db.salesOn("2026-11-02").map((r) => r.revenue)).toEqual([99]);
    expect(db.martRefreshes).toEqual(["2026-11-02"]);
  });
});

describe("שורה פגומה", () => {
  it("נדחית ונרשמת ב-parse_errors עם מספר השורה; שאר הקובץ נטען והריצה חלקית", async () => {
    const files = fullDay();
    files[`DailySales_${D}.txt`] = SALES + salesRow(3, TODAY, 1001, "שתיים", "50.00").join("\t") + "\r\n";
    const { db, run } = setup(files);
    const summary = await run();

    expect(summary.status).toBe("partial");
    expect(summary.rowsFailed).toBe(1);
    expect(db.salesOn(TODAY)).toHaveLength(4);
    const landed = db.file("daily_sales", TODAY);
    expect(landed?.outcome).toMatchObject({ parseStatus: "parsed", rowsFailed: 1 });
    expect(landed?.issues).toEqual([{ lineNo: 6, severity: "rejected", reason: expect.stringContaining("כמות") }]);
    expect(landed?.lines).toHaveLength(6); // ב-raw השורה הפגומה נשמרת כפי שהגיעה
    expect(db.lastRun().outcome?.rowsFailed).toBe(1);
  });

  it("קובץ עם שורות דחויות נבדק שוב בריצה הבאה גם אם לא השתנה", async () => {
    const files = fullDay();
    files[`DailySales_${D}.txt`] = SALES + salesRow(77, TODAY, 1001, "1.00", "50.00").join("\t") + "\r\n";
    const { db, ftp, run } = setup(files);
    expect((await run()).status).toBe("partial");
    ftp.put("Store.txt", STORE + [77, 7, "סניף ד"].join("\t") + "\r\n");
    const second = await run();
    expect(second.status).toBe("success");
    expect(db.salesOn(TODAY)).toHaveLength(5);
  });

  it("קובץ מכר שכל שורותיו פגומות לא מחליף את היום הקיים", async () => {
    const { db, ftp, run } = setup();
    await run();
    ftp.put(`DailySales_${D}.txt`, file(["3", "לא תאריך", "1001", "1.00", "1.00"], ["3", "גם לא", "1002", "1.00", "1.00"]));
    const second = await run();
    expect(second.status).toBe("partial");
    expect(db.salesOn(TODAY)).toHaveLength(4);
    expect(db.file("daily_sales", TODAY)?.outcome).toMatchObject({ parseStatus: "failed", rowsFailed: 2 });
  });

  it("שורה פגומה בקובץ אב נספרת ונרשמת, ולא מורידה את הריצה לחלקית", async () => {
    const files = fullDay();
    files["Prt.txt"] = PRT + ["12x", "קוד", "שם פגום", "", "2", "147"].join("\t") + "\r\n";
    const { db, run } = setup(files);
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(summary.rowsFailed).toBe(1);
    expect(db.file("prt", TODAY)?.issues[0]).toMatchObject({ lineNo: 4, severity: "rejected" });
  });

  it("קובץ אב שאף שורה בו לא פוענחה (מבנה שונה מהמתועד) מסומן כנכשל", async () => {
    const files = fullDay();
    files["Departments.txt"] = file(["2"], ["3"]);
    const { db, run } = setup(files);
    const summary = await run();
    expect(summary.status).toBe("partial");
    expect(db.file("departments", TODAY)?.outcome?.parseStatus).toBe("failed");
    // הפריטים נטענו בכל זאת, בלי מחלקה
    expect(db.products.map((p) => p.departmentId)).toEqual([null, null, null]);
  });
});

describe("מחסן לא מוכר", () => {
  it("המספר קיים ב-Snif.txt אבל לא ב-Store.txt: המכירה נדחית ולא נכתבת לסניף אחר", async () => {
    const files = fullDay();
    // 4 הוא מספר סניף ב-Snif.txt בלבד. זה הבאג של המערכת הישנה.
    files[`DailySales_${D}.txt`] = SALES + salesRow(4, TODAY, 1001, "1.00", "999.00").join("\t") + "\r\n";
    files[`KupaDoc_Header_${D}.txt`] = HEADERS + headerRow(70003, 4, TODAY, "999.00", 501).join("\t") + "\r\n";
    files[`KupaDoc_Lines_${D}.txt`] = LINES + lineRow(1, 70003, 1001, "1.00", "999.00").join("\t") + "\r\n";
    const { db, run } = setup(files);
    const summary = await run();

    expect(summary.status).toBe("partial");
    expect(summary.rowsFailed).toBe(3);
    expect(db.salesOn(TODAY).some((r) => r.revenue === 999)).toBe(false);
    expect(db.salesOn(TODAY).reduce((sum, r) => sum + r.revenue, 0)).toBe(390);
    expect(db.saleLinesOn(TODAY).some((r) => r.comax_doc_id === 70003)).toBe(false);
    expect(db.stores).toHaveLength(3); // לא נוצר מחסן מהמכירה
    expect(db.file("daily_sales", TODAY)?.issues[0]?.reason).toContain("מחסן לא מוכר");
    expect(db.file("kupa_doc_header", TODAY)?.issues[0]?.reason).toContain("מחסן לא מוכר");
    expect(db.file("kupa_doc_lines", TODAY)?.outcome?.rowsFailed).toBe(1);
  });

  it("Store.txt שסותר מיפוי קיים לא משנה אותו, והמכירות ממשיכות לפי המיפוי הרשום", async () => {
    const { db, run } = setup();
    const a = db.addStore(1, 12, "סניף א"); // במסד: קוד 1 ↔ מספר פנימי 12. בקובץ: קוד 1 ↔ 3
    const summary = await run();
    expect(db.stores.find((s) => s.id === a)).toMatchObject({ comaxCode: 1, comaxStoreId: 12 });
    expect(db.file("store", TODAY)?.outcome?.rowsFailed).toBe(2);
    // מכירות של 3 נדחות (אין מחסן כזה), מכירות של 12 נכתבות למחסן הרשום
    expect(db.salesOn(TODAY).every((r) => r.store_id === a)).toBe(true);
    expect(summary.status).toBe("partial");
  });

  it("פריט שנמכר ואינו ב-Prt.txt מקבל מוצר זמני, כדי שהסכום לא ייחסר", async () => {
    const files = fullDay();
    files[`DailySales_${D}.txt`] = SALES + salesRow(3, TODAY, 5555, "1.00", "10.00").join("\t") + "\r\n";
    const { db, run } = setup(files);
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(db.products.find((p) => p.comaxItemId === 5555)?.name).toContain("לא בקובץ הפריטים");
    expect(db.salesOn(TODAY)).toHaveLength(5);
    expect(db.file("daily_sales", TODAY)?.issues[0]).toMatchObject({ severity: "warning" });
  });
});

describe("כישלון בשלב", () => {
  it("FTP לא מתחבר: נכשל בשלב המשיכה, ושום דבר לא נכתב", async () => {
    const db = new MemoryDb();
    const summary = await runIngest(
      { db, connectFtp: async () => Promise.reject(new Error("auth failed")) },
      { trigger: "cron", today: TODAY },
    );
    expect(summary).toMatchObject({ status: "failed", failedStep: "pull", error: "auth failed" });
    expect(db.lastRun()).toMatchObject({ status: "failed", outcome: { failedStep: "pull", errorMessage: "auth failed" } });
    expect(db.files).toEqual([]);
    expect(db.martRefreshes).toEqual([]);
    expect(db.dataStatusRefreshes).toBe(1); // כדי שהמסכים יראו שהריצה האחרונה נכשלה
  });

  it("תקלת תקשורת בהורדת קובץ: נכשל בשלב המשיכה", async () => {
    const { db, ftp, run } = setup();
    ftp.failing.add(`DailySales_${D}.txt`);
    const summary = await run();
    expect(summary).toMatchObject({ status: "failed", failedStep: "pull" });
    expect(db.salesOn(TODAY)).toEqual([]);
    expect(ftp.closed).toBe(true);
  });

  it("כתיבה ל-raw נכשלת: נכשל בשלב raw ולא ממשיך ל-core", async () => {
    const { db, run } = setup();
    db.failOn.add("insertFileLines");
    const summary = await run();
    expect(summary).toMatchObject({ status: "failed", failedStep: "raw" });
    expect(db.products).toEqual([]);
    expect(db.salesOn(TODAY)).toEqual([]);
  });

  it("כתיבה ל-core נכשלת באמצע: הריצה נכשלת, הקובץ מסומן כנכשל, ו-mart מרוענן על מה שכבר נכתב", async () => {
    const { db, run } = setup({
      ...fullDay(),
      "DailySales_07.11.26.txt": file(salesRow(3, "2026-11-07", 1001, "1.00", "100.00")),
    });
    db.failOn.add(`replaceSalesDay:${TODAY}`);
    const summary = await run();

    expect(summary).toMatchObject({ status: "failed", failedStep: "core" });
    expect(db.lastRun().status).toBe("failed");
    expect(db.file("daily_sales", TODAY)?.outcome).toMatchObject({ parseStatus: "failed" });
    expect(db.salesOn(TODAY)).toEqual([]);
    expect(db.saleLinesOn(TODAY)).toEqual([]); // הריצה נעצרה; לא המשיכה לקבצים הבאים
    expect(db.salesOn("2026-11-07")).toHaveLength(1);
    expect(db.martRefreshes).toEqual(["2026-11-07"]);

    // הריצה הבאה משלימה את היום שנכשל
    db.failOn.clear();
    const retry = await run();
    expect(retry.status).toBe("success");
    expect(db.salesOn(TODAY)).toHaveLength(4);
    expect(db.saleLinesOn(TODAY)).toHaveLength(3);
  });

  it("ריענון mart נכשל: הריצה נכשלת בשלב mart, גם אם כל השאר עבר", async () => {
    const { db, run } = setup();
    db.failOn.add("refreshMart");
    const summary = await run();
    expect(summary).toMatchObject({ status: "failed", failedStep: "mart" });
    expect(db.lastRun().outcome).toMatchObject({ status: "failed", failedStep: "mart" });
    expect(db.purges).toBe(0);
  });

  it("נגמר הזמן באמצע השלמת טווח: הריצה חלקית עם רשימת הימים שנותרו, והרצה נוספת משלימה", async () => {
    const files = { ...masters() };
    for (const day of ["05", "06", "07"]) {
      files[`DailySales_${day}.11.26.txt`] = file(salesRow(3, `2026-11-${day}`, 1001, "1.00", "100.00"));
    }
    const ftp = new MemoryFtp(files);
    const db = new MemoryDb();
    let t = 0;
    const deps = { db, connectFtp: async () => ftp, clock: () => (t += 1000) };
    const options: IngestOptions = { trigger: "backfill", today: TODAY, range: { from: "2026-11-05", to: "2026-11-07" } };

    const first = await runIngest(deps, { ...options, budgetMs: 6_000 });
    expect(first.status).toBe("partial");
    expect(first.remainingDates.length).toBeGreaterThan(0);
    const done = ["2026-11-05", "2026-11-06", "2026-11-07"].filter((d) => db.salesOn(d).length > 0);
    expect(done).toEqual(["2026-11-05"]);
    expect(first.remainingDates).toEqual(["2026-11-06", "2026-11-07"]);

    const second = await runIngest({ db, connectFtp: async () => ftp }, options);
    expect(second.remainingDates).toEqual([]);
    expect(["2026-11-05", "2026-11-06", "2026-11-07"].every((d) => db.salesOn(d).length === 1)).toBe(true);
    expect(db.runs.map((r) => r.trigger)).toEqual(["backfill", "backfill"]);
  });
});

describe("ספקים וקישור פריט-ספק", () => {
  const withSuppliers = () => ({ ...masters(), "Suppliers.txt": SUPPLIERS, "Prt_Spk.txt": PRT_SPK });
  const supplier = (db: MemoryDb, code: number) => db.suppliers.find((s) => s.comaxCode === code);
  const links = (db: MemoryDb) =>
    [...db.productSuppliers.values()]
      .map((l) => [
        db.products.find((p) => p.id === l.product_id)?.comaxItemId,
        db.suppliers.find((s) => s.id === l.supplier_id)?.comaxCode,
        l.is_primary,
      ])
      .sort();

  it("ספקים נכתבים לפי המספר המוצג, והקישור מתורגם לפי המזהה הפנימי", async () => {
    const { db, run } = setup(withSuppliers());
    const summary = await run();

    expect(summary).toMatchObject({ status: "success", rowsFailed: 0 });
    expect(db.suppliers.map((s) => [s.comaxCode, s.comaxSupplierId, s.name])).toEqual([
      [10031, 151, "ספק לדוגמה א"],
      [10058, 204, "ספק לדוגמה ב"],
    ]);
    expect(links(db)).toEqual([
      [1001, 10031, true],
      [1001, 10058, false],
      [1002, 10058, true],
    ]);
    expect(db.file("suppliers", TODAY)).toMatchObject({ outcome: { parseStatus: "parsed", rowsParsed: 2, rowsFailed: 0 } });
    expect(db.file("prt_spk", TODAY)).toMatchObject({ outcome: { parseStatus: "parsed", rowsParsed: 3, rowsFailed: 0 } });
  });

  it("הרצה חוזרת לא מכפילה, ומה שהצינור לא כותב (ספק כללי) לא נדרס", async () => {
    const { db, ftp, run } = setup(withSuppliers());
    await run();
    const first = supplier(db, 10031);
    if (first) first.isPlaceholder = true;
    ftp.put("Suppliers.txt", file(supplierRow(151, 10031, "ספק א בשם חדש"), supplierRow(204, 10058, "ספק לדוגמה ב")));
    const second = await run();

    expect(second.status).toBe("success");
    expect(db.suppliers).toHaveLength(2);
    expect(supplier(db, 10031)).toMatchObject({ id: first?.id, name: "ספק א בשם חדש", isPlaceholder: true });
    expect(db.productSuppliers.size).toBe(3);
  });

  it("הספק הראשי של פריט עובר לספק אחר, ונשאר אחד בלבד", async () => {
    const { db, ftp, run } = setup(withSuppliers());
    await run();
    ftp.put("Prt_Spk.txt", file(prtSpkRow(1001, 151, false), prtSpkRow(1001, 204, true), prtSpkRow(1002, 204, true)));
    const second = await run();

    expect(second.status).toBe("success");
    expect(links(db)).toEqual([
      [1001, 10031, false],
      [1001, 10058, true],
      [1002, 10058, true],
    ]);
  });

  it("קישור לספק או לפריט שאינם רשומים נדחה ונרשם, והריצה לא נכשלת", async () => {
    const { db, run } = setup({
      ...withSuppliers(),
      "Prt_Spk.txt": file(prtSpkRow(1001, 151, true), prtSpkRow(1002, 999, true), prtSpkRow(8888, 151, false)),
    });
    const summary = await run();

    expect(summary.status).toBe("success"); // קובץ אב: שורות שנדחו נספרות, והריצה אינה חלקית
    expect(summary.rowsFailed).toBe(2);
    expect(links(db)).toEqual([[1001, 10031, true]]);
    expect(db.file("prt_spk", TODAY)).toMatchObject({ outcome: { parseStatus: "parsed", rowsParsed: 3, rowsFailed: 2 } });
    expect(db.file("prt_spk", TODAY)?.issues.map((i) => i.lineNo)).toEqual([2, 3]);
  });

  it("קובץ ספקים שמבנהו אינו כמתועד: אף שורה לא נכתבת, והריצה מסומנת חלקית", async () => {
    const { db, run } = setup({ ...masters(), "Suppliers.txt": file(["ספק", "בלי", "מספרים"], ["x1", "y2", "שם"]) });
    const summary = await run();
    expect(summary.status).toBe("partial");
    expect(db.suppliers).toEqual([]);
    expect(db.file("suppliers", TODAY)).toMatchObject({ outcome: { parseStatus: "failed", rowsParsed: 0 } });
  });

  it("קובץ ספקים ריק לא נקלט ולא מוחק ספקים קיימים", async () => {
    const { db, ftp, run } = setup(withSuppliers());
    await run();
    ftp.put("Suppliers.txt", "");
    ftp.put("Prt_Spk.txt", "\r\n");
    await run();
    expect(db.suppliers).toHaveLength(2);
    expect(db.productSuppliers.size).toBe(3);
  });
});

describe("תמונת מלאי מקובץ היתרות", () => {
  const STOCK_FILE = "Prt_ItrotStore_01.11.26.txt";
  const YM = "2026-11";
  const at = (iso: string) => new Date(iso);
  const EVENING = at("2026-11-08T20:00:00Z"); // 22:00 בישראל, ביום הריצה
  const SNAPSHOT = file(
    stockRow(1001, 3, YM, "4.0", "-512.8200", "4.0"),
    stockRow(1002, 3, YM, "0.0", "48747.5200", "-120.0"),
    stockRow(1002, 12, YM, "-2.0", "-590.0000", "-4.0"),
    stockRow(1001, 16, YM, "7.0"),
  );
  /** modifiedAt = null: שרת שאינו מדווח מתי הקובץ נכתב. */
  function stockSetup(content = SNAPSHOT, modifiedAt: Date | null = EVENING) {
    const ctx = setup(masters());
    ctx.ftp.put(STOCK_FILE, content, modifiedAt ?? undefined);
    return ctx;
  }
  const stock = (db: MemoryDb, date: string) =>
    db
      .stockOn(date)
      .map((r) => [
        db.stores.find((s) => s.id === r.store_id)?.comaxStoreId,
        db.products.find((p) => p.id === r.product_id)?.comaxItemId,
        r.qty,
      ])
      .sort();

  it("נכתבת ליום שבו קומקס כתב את הקובץ, בלי שורות אפס ובלי עלות", async () => {
    const { db, run } = stockSetup();
    const summary = await run();

    expect(summary).toMatchObject({ status: "success", rowsFailed: 0 });
    expect(db.stockDates()).toEqual([TODAY]);
    expect(stock(db, TODAY)).toEqual([
      [12, 1002, -2],
      [16, 1001, 7],
      [3, 1001, 4],
    ]);
    expect(db.stockOn(TODAY).every((r) => r.unit_cost === null && r.stock_value === null)).toBe(true);
    // ב-raw הקובץ רשום תחת התאריך שבשמו, והשורות כפי שהגיעו (כולל שורת האפס)
    expect(db.file("prt_itrot_store", "2026-11-01")).toMatchObject({ outcome: { parseStatus: "parsed", rowsParsed: 3, rowsFailed: 0, lineCount: 4 } });
    expect(db.lastRun().outcome?.steps).toContainEqual({
      step: "stock",
      file: STOCK_FILE,
      modifiedAt: "2026-11-08T20:00:00.000Z",
      stockDate: TODAY,
      rows: 3,
      zeroRows: 1,
    });
    expect(db.martRefreshes).toHaveLength(1);
  });

  it("אותו קובץ שוב: לא יורד פעמיים ל-core ולא מוכפל", async () => {
    const { db, run } = stockSetup();
    await run();
    const second = await run();
    expect(second.status).toBe("success");
    expect(second.filesUnchanged).toBe(1);
    expect(db.stockOn(TODAY)).toHaveLength(3);
    expect(db.files.filter((f) => f.kind === "prt_itrot_store")).toHaveLength(1);
  });

  it("קומקס כתב את הקובץ מחדש למחרת: נוסף יום חדש, והיום הקודם נשאר כפי שהיה", async () => {
    const { db, ftp, run } = stockSetup();
    await run();
    ftp.put(STOCK_FILE, file(stockRow(1001, 3, YM, "3.0"), stockRow(1002, 12, YM, "-2.0")), at("2026-11-09T20:00:00Z"));
    const next = await run({ today: "2026-11-09" });

    expect(next.status).toBe("success");
    expect(db.stockDates()).toEqual([TODAY, "2026-11-09"]);
    expect(stock(db, TODAY)).toHaveLength(3);
    expect(stock(db, "2026-11-09")).toEqual([
      [12, 1002, -2],
      [3, 1001, 3],
    ]);
    // הקובץ כבר מחוץ לימים האחרונים (שמו נושא את ה-1 בחודש), ובכל זאת נבדק שוב
    expect(db.files.filter((f) => f.kind === "prt_itrot_store")).toHaveLength(1);
  });

  it("קובץ שנכתב שוב באותו יום מחליף את היום: שורה שנעלמה נמחקת", async () => {
    const { db, ftp, run } = stockSetup();
    await run();
    ftp.put(STOCK_FILE, file(stockRow(1001, 3, YM, "5.0")), at("2026-11-08T21:30:00Z"));
    await run();
    expect(db.stockDates()).toEqual([TODAY]);
    expect(stock(db, TODAY)).toEqual([[3, 1001, 5]]);
  });

  it("השרת לא מדווח מתי הקובץ נכתב: נוחת ב-raw, שום מלאי לא נכתב, והריצה חלקית", async () => {
    const { db, run } = stockSetup(SNAPSHOT, null);
    const summary = await run();
    expect(summary.status).toBe("partial");
    expect(summary.notes.join("\n")).toContain("המלאי לא עודכן");
    expect(db.stockDaily.size).toBe(0);
    expect(db.file("prt_itrot_store", "2026-11-01")).toMatchObject({ lines: { length: 4 }, outcome: { parseStatus: "landed", rowsParsed: null } });
    // בריצה הבאה אותו קובץ לא נוחת שוב
    const second = await run();
    expect(second.filesUnchanged).toBe(1);
  });

  it("קובץ של חודש שעבר שנכתב אחרי סוף החודש: נוחת בלבד, והריצה אינה חלקית בגללו", async () => {
    const { db, ftp, run } = setup(masters());
    ftp.put("Prt_ItrotStore_01.10.26.txt", file(stockRow(1001, 3, "2026-10", "9.0")), EVENING);
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(db.stockDaily.size).toBe(0);
    expect(db.file("prt_itrot_store", "2026-10-01")?.outcome).toMatchObject({ parseStatus: "landed", errorMessage: expect.stringContaining("2026-10") });
  });

  it("קובץ של חודש שעבר שנכתב ביום האחרון שלו נטען ליום ההוא", async () => {
    const { db, ftp, run } = setup(masters());
    ftp.put("Prt_ItrotStore_01.10.26.txt", file(stockRow(1001, 3, "2026-10", "9.0")), at("2026-10-31T20:00:00Z"));
    await run();
    expect(db.stockDates()).toEqual(["2026-10-31"]);
  });

  it("מחסן לא מוכר: השורה נדחית, שאר התמונה נכתבת, והריצה חלקית", async () => {
    const { db, run } = stockSetup(file(stockRow(1001, 3, YM, "4.0"), stockRow(1001, 77, YM, "2.0")));
    const summary = await run();
    expect(summary.status).toBe("partial");
    expect(summary.rowsFailed).toBe(1);
    expect(stock(db, TODAY)).toEqual([[3, 1001, 4]]);
    expect(db.file("prt_itrot_store", "2026-11-01")?.issues[0]?.reason).toContain("מחסן לא מוכר");
  });

  it("פריט שאינו ב-Prt מקבל מוצר זמני, והיתרה שלו נכתבת", async () => {
    const { db, run } = stockSetup(file(stockRow(5555, 3, YM, "2.0")));
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(stock(db, TODAY)).toEqual([[3, 5555, 2]]);
  });

  it("קובץ שכל שורותיו אפס או פגומות לא מוחק תמונה קיימת", async () => {
    const { db, ftp, run } = stockSetup();
    await run();
    ftp.put(STOCK_FILE, file(stockRow(1001, 3, YM, "0.0"), stockRow(1002, 3, YM, "לא מספר")), at("2026-11-08T21:00:00Z"));
    const second = await run();
    expect(second.status).toBe("partial");
    expect(second.notes.join("\n")).toContain("לא הוחלף");
    expect(db.stockOn(TODAY)).toHaveLength(3);
    expect(db.file("prt_itrot_store", "2026-11-01")?.outcome?.parseStatus).toBe("failed");
  });

  it("קובץ ריק (קומקס עוד לא מילא אותו) לא נוחת ולא מוחק", async () => {
    const { db, ftp, run } = stockSetup();
    await run();
    ftp.put(STOCK_FILE, "", at("2026-11-08T21:00:00Z"));
    const second = await run();
    expect(second.status).toBe("success");
    expect(db.stockOn(TODAY)).toHaveLength(3);
  });

  it("כישלון בכתיבת המלאי: הריצה נכשלת בשלב core, הקובץ מסומן, והתמונה הקודמת נשארת", async () => {
    const { db, ftp, run } = stockSetup();
    await run();
    ftp.put(STOCK_FILE, file(stockRow(1001, 3, YM, "1.0")), at("2026-11-08T21:00:00Z"));
    db.failOn.add("replaceStockDay");
    const second = await run();
    expect(second).toMatchObject({ status: "failed", failedStep: "core" });
    expect(db.stockOn(TODAY)).toHaveLength(3);
    expect(db.file("prt_itrot_store", "2026-11-01")?.outcome?.parseStatus).toBe("failed");
  });

  it("DailyInventory אינו תמונת מלאי: נוחת ב-raw בלבד", async () => {
    const { db, run } = setup({
      ...masters(),
      [`DailyInventory_${D}.txt`]: file([12, 3, 1001, "1.0", ".0000", 2, `${TODAY} 18:36:00`], [3, 12, 1001, "-1.0", ".0000", 2, `${TODAY} 18:36:00`]),
    });
    await run();
    expect(db.file("daily_inventory", TODAY)).toMatchObject({ outcome: { parseStatus: "landed", rowsParsed: null } });
    expect(db.stockDaily.size).toBe(0);
  });
});
