/**
 * בדיקות התזמור מול FTP בזיכרון ומסד בזיכרון. שום דבר כאן לא נוגע ב-FTP או במסד אמיתיים.
 */
import { describe, expect, it } from "vitest";
import { MemoryDb } from "./db/memory";
import { MemoryFtp } from "./ftp/client";
import { runIngest, type IngestOptions } from "./run";
import {
  dailyBuyRow,
  DEPARTMENTS,
  priceRow,
  prtRow,
  file,
  headerRow,
  lineRow,
  PRT,
  PRT_GROUPS,
  PRT_SPK,
  prtSpkRow,
  receiptLineRow,
  returnHeaderRow,
  returnLineRow,
  salesRow,
  SNIF,
  SOCHEN,
  stockRow,
  STORE,
  supplierRow,
  SUPPLIERS,
  transferHeaderRow,
  transferLineRow,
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
    [`Doc270_Header_${D}.txt`]: file(["לא", "ידוע"]),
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
    expect(summary.filesExpected).toBe(10);
    expect(summary.filesPulled).toBe(10);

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
    expect(db.file("doc270_header", TODAY)).toMatchObject({ outcome: { parseStatus: "landed", rowsParsed: null } });
    // Htnu (יומן הנהלת החשבונות, עם שמות לקוחות) חסום: לא יורד ולא נוחת, ונרשם בהערות הריצה
    expect(ftp.downloads).not.toContain(`Htnu_${D}.txt`);
    expect(db.files.some((f) => f.kind === "htnu")).toBe(false);
    expect(summary.notes).toContain(`קבצים חסומים שלא יורדו: Htnu_${D}.txt`);
    expect(db.file("snif", TODAY)?.outcome?.parseStatus).toBe("landed");

    // mart והרישום
    expect(db.martRefreshes).toEqual([TODAY]);
    expect(db.dataStatusRefreshes).toBe(1);
    expect(db.purges).toBe(1);
    const run1 = db.lastRun();
    expect(run1.status).toBe("success");
    expect(run1.outcome).toMatchObject({ filesPulled: 10, rowsCore: 2 + 2 + 3 + 3 + 2 + 4 + 3, rowsFailed: 0, failedStep: null });
    expect(run1.outcome?.rowsRaw).toBeGreaterThan(0);
    expect(run1.outcome?.steps.length).toBeGreaterThan(3);
    expect(ftp.closed).toBe(true);
  });

  it("קבצים חסומים (לקוחות, משתמשים, יומן הנהלת החשבונות) לא יורדים לעולם; כותרות 270, שמבנן לא ידוע, נוחתות ב-raw בלבד", async () => {
    const { db, ftp, run } = setup({
      ...fullDay(),
      "Customers.txt": "1\tלקוח לדוגמה\r\n",
      "Users.txt": "1\tמשתמש לדוגמה\r\n",
      [`Header_270Doc_${D}.txt`]: "1\t2\r\n",
    });
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(ftp.downloads).not.toContain("Customers.txt");
    expect(ftp.downloads).not.toContain("Users.txt");
    expect(ftp.downloads).not.toContain(`Htnu_${D}.txt`);
    expect(db.files.some((f) => f.kind === "customers" || f.kind === "users" || f.kind === "htnu")).toBe(false);
    expect(summary.notes.join("\n")).toContain("Customers.txt");
    expect(db.file("doc270_header", TODAY)).toMatchObject({ outcome: { parseStatus: "landed", rowsParsed: null }, lines: [{ lineNo: 1 }] });
    expect(db.receipts.size).toBe(0);
    expect(summary.notes.join("\n")).not.toContain("רשום");
  });

  it("קובץ בשרת שאינו ברשימת הסוגים: לא נוגעים בו, ושמו נרשם בריצה", async () => {
    const { db, ftp, run } = setup({ ...fullDay(), [`DocHeader270_${D}.txt`]: "1\t2\r\n", "Idx.txt": "1\r\n" });
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(ftp.downloads).not.toContain("Idx.txt");
    expect(db.lastRun().outcome?.steps).toContainEqual({
      step: "unrecognized",
      count: 2,
      files: [`DocHeader270_${D}.txt`, "Idx.txt"],
    });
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
    expect(second.filesUnchanged).toBe(4); // מכר, שתי פתקיות, כותרות 270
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

  it("כישלון בכתיבת הספקים אינו חוסם את המכירות: הריצה חלקית, והמכר של היום נטען", async () => {
    const { db, run } = setup({ ...fullDay(), "Suppliers.txt": SUPPLIERS, "Prt_Spk.txt": PRT_SPK });
    db.failOn.add("upsertSuppliers");
    const summary = await run();
    expect(summary).toMatchObject({ status: "partial", failedStep: null });
    expect(db.suppliers).toHaveLength(0);
    expect(db.salesOn(TODAY)).toHaveLength(4);
    expect(db.file("suppliers", TODAY)?.outcome?.parseStatus).toBe("failed");
  });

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

  it("כישלון בכתיבת המלאי: הקובץ מסומן כנכשל, התמונה הקודמת נשארת, והריצה חלקית ולא נכשלת", async () => {
    const { db, ftp, run } = stockSetup();
    await run();
    ftp.put(STOCK_FILE, file(stockRow(1001, 3, YM, "1.0")), at("2026-11-08T21:00:00Z"));
    db.failOn.add("replaceStockDay");
    const second = await run();
    expect(second).toMatchObject({ status: "partial", failedStep: null });
    expect(second.notes.join("\n")).toContain(STOCK_FILE);
    expect(db.stockOn(TODAY)).toHaveLength(3);
    expect(db.file("prt_itrot_store", "2026-11-01")?.outcome?.parseStatus).toBe("failed");
  });

  it("קובץ היתרות נושא את ה-1 בחודש ומעובד לפני הימים האחרונים: כישלון קבוע בו אינו חוסם את המכירות", async () => {
    // הקובץ נבדק בכל ריצה, ולכן כישלון קבוע בו היה עוצר כל לילה לפני המכירות של היום.
    const ctx = setup(fullDay());
    ctx.ftp.put(STOCK_FILE, SNAPSHOT, EVENING);
    ctx.db.failOn.add("replaceStockDay");
    for (const attempt of [1, 2]) {
      const summary = await ctx.run();
      expect(summary, `ריצה ${attempt}`).toMatchObject({ status: "partial", failedStep: null });
      expect(ctx.db.salesOn(TODAY)).toHaveLength(4);
      expect(ctx.db.saleLinesOn(TODAY)).toHaveLength(3);
    }
    expect(ctx.db.stockDates()).toEqual([]);
    expect(ctx.db.lastRun().outcome?.steps).toContainEqual(
      expect.objectContaining({ step: "step_failed", what: STOCK_FILE, failedStep: "core" }),
    );
  });

  it("גם כישלון בנחיתת קובץ היתרות ב-raw אינו חוסם את המכירות", async () => {
    const ctx = setup(fullDay());
    ctx.ftp.put(STOCK_FILE, SNAPSHOT, EVENING);
    ctx.db.failOn.add("beginFile:prt_itrot_store");
    const summary = await ctx.run();
    expect(summary).toMatchObject({ status: "partial", failedStep: null });
    expect(ctx.db.salesOn(TODAY)).toHaveLength(4);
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

describe("תעודות כניסה והחזרות לספק", () => {
  // תעודה 2709001 (מזהה פנימי 152714): שתי שורות, נכנסה למחסן 3 מספק 151.
  // תעודה 2709002 (152720): שורה אחת, נכנסה למחסן 12 מספק 204.
  const RECEIPT_LINES = file(
    receiptLineRow(2709001, 1, 1001, "12.0", "65.0000", "780.0000", 152714),
    receiptLineRow(2709001, 2, 1002, "2.0", "40.5000", "81.0000", 152714),
    receiptLineRow(2709002, 1, 1002, "5.0", "40.0000", "200.0000", 152720),
  );
  // DailyBuy: נטו מהחזרות. מחסן 12 קיבל 5 יחידות של 1002 והחזיר אחת של 1001; שורה בלי ספק אינה תעודה.
  const DAILY_BUY = file(
    dailyBuyRow(3, TODAY, 1001, "12.0", "780.0000", 151),
    dailyBuyRow(3, TODAY, 1002, "2.0", "81.0000", 151),
    dailyBuyRow(12, TODAY, 1002, "5.0", "200.0000", 204),
    dailyBuyRow(12, TODAY, 1001, "-1.0", "-65.0000", 151),
    dailyBuyRow(16, TODAY, 1001, "19.0", ".0000", 0),
  );
  const RETURN_HEADER = file(returnHeaderRow(2719001, TODAY, 151, 12, "65.0000"));
  const RETURN_LINES = file(returnLineRow(2719001, 1, 1001, "-1.0", "65.0000", "-65.0000"));

  function purchaseDay(overrides: Record<string, string | null> = {}): Record<string, string> {
    const files: Record<string, string | null> = {
      ...fullDay(),
      "Suppliers.txt": SUPPLIERS,
      [`Doc270_Lines_${D}.txt`]: RECEIPT_LINES,
      [`DailyBuy_${D}.txt`]: DAILY_BUY,
      [`HechzerSpk_Header_${D}.txt`]: RETURN_HEADER,
      [`HechzerSpk_Lines_${D}.txt`]: RETURN_LINES,
      ...overrides,
    };
    return Object.fromEntries(Object.entries(files).filter((e): e is [string, string] => e[1] !== null));
  }
  const supplierId = (db: MemoryDb, comaxSupplierId: number) => db.suppliers.find((s) => s.comaxSupplierId === comaxSupplierId)?.id;

  it("כל תעודה נכתבת עם המחסן והספק שנגזרו מ-DailyBuy, וההחזרה נכתבת מהכותרת שלה", async () => {
    const { db, run } = setup(purchaseDay());
    const summary = await run();
    expect(summary).toMatchObject({ status: "success", rowsFailed: 0 });

    expect(db.receipt("270", 152714)).toMatchObject({
      doc_number: "2709001",
      kind: "receipt",
      store_id: storeId(db, 3),
      supplier_id: supplierId(db, 151),
      received_on: TODAY,
      total_cost: 861,
      lines: [
        { line_no: 1, product_id: productId(db, 1001), qty: 12, unit_cost: 65 },
        { line_no: 2, product_id: productId(db, 1002), qty: 2, unit_cost: 40.5 },
      ],
    });
    expect(db.receipt("270", 152720)).toMatchObject({ store_id: storeId(db, 12), supplier_id: supplierId(db, 204) });
    expect(db.receipt("hechzer_spk", 2719001)).toMatchObject({
      kind: "supplier_return",
      store_id: storeId(db, 12),
      supplier_id: supplierId(db, 151),
      lines: [{ line_no: 1, product_id: productId(db, 1001), qty: 1, unit_cost: 65 }],
    });
    expect(db.receipts.size).toBe(3);

    expect(db.file("doc270_lines", TODAY)?.outcome).toMatchObject({ parseStatus: "parsed", rowsParsed: 3, rowsFailed: 0 });
    expect(db.file("daily_buy", TODAY)?.outcome).toMatchObject({ parseStatus: "parsed", rowsParsed: 5, rowsFailed: 0 });
    expect(db.file("daily_buy", TODAY)?.issues).toEqual([]);
    expect(db.file("hechzer_spk_header", TODAY)?.outcome).toMatchObject({ parseStatus: "parsed", rowsParsed: 1 });
    expect(db.file("hechzer_spk_lines", TODAY)?.outcome).toMatchObject({ parseStatus: "parsed", rowsParsed: 1 });
    expect(db.lastRun().outcome?.steps).toContainEqual({
      step: "receipts",
      date: TODAY,
      receipts: 2,
      receiptLines: 3,
      returns: 1,
      removedLines: 0,
      keptLines: 0,
      costsWritten: 2,
    });
  });

  it("הרצה חוזרת על אותם קבצים: מדולגת, ושום תעודה לא מוכפלת", async () => {
    const { db, run } = setup(purchaseDay());
    await run();
    const second = await run();
    expect(second.status).toBe("success");
    expect(second.filesUnchanged).toBeGreaterThanOrEqual(4);
    expect(db.receipts.size).toBe(3);
    expect(db.receipt("270", 152714)?.runId).toBe(db.runs[0]?.id);
  });

  it("תעודה שנשלחה שוב מחליפה את עצמה: שורה שנעלמה נמחקת, ושורה שיש עליה החלטה נשארת", async () => {
    const { db, ftp, run } = setup(purchaseDay());
    await run();
    db.decidedReceiptLines.add("270|152720|1");
    // התעודה הראשונה נשלחת בלי השורה השנייה; בשנייה השורה מקבלת מספר אחר.
    ftp.put(
      `Doc270_Lines_${D}.txt`,
      file(
        receiptLineRow(2709001, 1, 1001, "10.0", "65.0000", "650.0000", 152714),
        receiptLineRow(2709002, 2, 1002, "5.0", "40.0000", "200.0000", 152720),
      ),
    );
    ftp.put(
      `DailyBuy_${D}.txt`,
      file(
        dailyBuyRow(3, TODAY, 1001, "10.0", "650.0000", 151),
        dailyBuyRow(12, TODAY, 1002, "5.0", "200.0000", 204),
        dailyBuyRow(12, TODAY, 1001, "-1.0", "-65.0000", 151),
      ),
    );
    const second = await run();
    expect(second.status).toBe("success");
    expect(db.receipts.size).toBe(3);
    expect(db.receipt("270", 152714)?.lines).toEqual([{ line_no: 1, product_id: productId(db, 1001), qty: 10, unit_cost: 65 }]);
    expect(db.receipt("270", 152714)?.total_cost).toBe(650);
    expect(db.receipt("270", 152720)?.lines.map((l) => l.line_no).sort()).toEqual([1, 2]);
    expect(db.lastRun().outcome?.steps).toContainEqual(expect.objectContaining({ step: "receipts", removedLines: 1, keptLines: 1 }));
  });

  it("תעודה שנשלחה שוב כשהשורות מוספרו מחדש: החלטה אינה עוברת לפריט אחר. התעודה לא מתעדכנת, והריצה חלקית עם הסבר", async () => {
    const { db, ftp, run } = setup(purchaseDay());
    await run();
    // החלטה על שורה 1 (פריט 1001). קומקס מחק את השורה, והשורה של פריט 1002 קיבלה את המספר 1.
    db.decidedReceiptLines.add("270|152714|1");
    ftp.put(
      `Doc270_Lines_${D}.txt`,
      file(
        receiptLineRow(2709001, 1, 1002, "2.0", "40.5000", "81.0000", 152714),
        receiptLineRow(2709002, 1, 1002, "6.0", "40.0000", "240.0000", 152720),
      ),
    );
    ftp.put(
      `DailyBuy_${D}.txt`,
      file(
        dailyBuyRow(3, TODAY, 1002, "2.0", "81.0000", 151),
        dailyBuyRow(12, TODAY, 1002, "6.0", "240.0000", 204),
        dailyBuyRow(12, TODAY, 1001, "-1.0", "-65.0000", 151),
      ),
    );
    const second = await run();

    expect(second).toMatchObject({ status: "partial", failedStep: null });
    // התעודה נשארה כפי שהייתה: שורה 1 היא עדיין פריט 1001, וההחלטה עדיין עליו.
    expect(db.receipt("270", 152714)?.lines).toEqual([
      { line_no: 1, product_id: productId(db, 1001), qty: 12, unit_cost: 65 },
      { line_no: 2, product_id: productId(db, 1002), qty: 2, unit_cost: 40.5 },
    ]);
    // התעודה האחרת באותו קובץ מתעדכנת כרגיל.
    expect(db.receipt("270", 152720)?.lines).toEqual([{ line_no: 1, product_id: productId(db, 1002), qty: 6, unit_cost: 40 }]);
    const issues = db.file("doc270_lines", TODAY)?.issues ?? [];
    expect(issues.filter((i) => i.severity === "rejected").map((i) => i.reason).join("\n")).toContain("2709001");
    expect(db.lastRun().outcome?.steps).toContainEqual(expect.objectContaining({ step: "receipts", conflictDocs: ["2709001"] }));
  });

  it("בלי DailyBuy אין מחסן וספק: התעודות לא נכתבות והריצה חלקית; כשהקובץ מגיע הן נטענות", async () => {
    const { db, ftp, run } = setup(purchaseDay({ [`DailyBuy_${D}.txt`]: null }));
    const first = await run();
    expect(first.status).toBe("partial");
    expect(first.notes.join("\n")).toContain("DailyBuy");
    expect(db.file("doc270_lines", TODAY)?.outcome).toMatchObject({ parseStatus: "failed", rowsParsed: 0 });
    expect([...db.receipts.keys()]).toEqual(["hechzer_spk|2719001"]); // ההחזרה אינה תלויה ב-DailyBuy

    ftp.put(`DailyBuy_${D}.txt`, DAILY_BUY);
    const second = await run();
    expect(second.status).toBe("success");
    expect(db.receipts.size).toBe(3);
    expect(db.file("doc270_lines", TODAY)?.outcome?.parseStatus).toBe("parsed");
  });

  it("תעודה שאי אפשר לקבוע לה מחסן וספק נרשמת כשגיאה ואינה נכתבת; שאר התעודות נכתבות, והריצה חלקית", async () => {
    const { db, run } = setup(
      purchaseDay({
        [`Doc270_Lines_${D}.txt`]: RECEIPT_LINES + file(receiptLineRow(2709003, 1, 1003, "1.0", "9.0000", "9.0000", 152730)),
      }),
    );
    const summary = await run();
    expect(summary.status).toBe("partial");
    expect(summary.rowsFailed).toBe(1);
    expect(db.receipt("270", 152730)).toBeUndefined();
    expect(db.receipts.size).toBe(3);
    const landed = db.file("doc270_lines", TODAY);
    expect(landed?.outcome).toMatchObject({ parseStatus: "parsed", rowsParsed: 3, rowsFailed: 1 });
    expect(landed?.issues).toEqual([{ lineNo: 4, severity: "rejected", reason: expect.stringContaining("2709003") }]);
  });

  it("ספק שאינו רשום: התעודה נדחית עם הסיבה, ולא נכתבת לספק אחר", async () => {
    const { db, run } = setup(purchaseDay({ "Suppliers.txt": file(supplierRow(151, 10031, "ספק לדוגמה א")) }));
    const summary = await run();
    expect(summary.status).toBe("partial");
    expect(db.receipt("270", 152714)).toBeDefined();
    expect(db.receipt("270", 152720)).toBeUndefined();
    expect(db.file("doc270_lines", TODAY)?.issues[0]?.reason).toContain("204");
  });

  it("פריט שאינו ב-Prt מקבל מוצר זמני, והשורה שלו נכתבת", async () => {
    const { db, run } = setup(
      purchaseDay({
        [`Doc270_Lines_${D}.txt`]: file(receiptLineRow(2709001, 1, 5555, "1.0", "9.0000", "9.0000", 152714)),
        [`DailyBuy_${D}.txt`]: file(dailyBuyRow(3, TODAY, 5555, "1.0", "9.0000", 151)),
        [`HechzerSpk_Header_${D}.txt`]: null,
        [`HechzerSpk_Lines_${D}.txt`]: null,
      }),
    );
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(db.receipt("270", 152714)?.lines[0]?.product_id).toBe(productId(db, 5555));
  });

  it("שורה בכמות חיובית בקובץ ההחזרות (ביטול החזרה) אינה נכתבת ונרשמת כאזהרה; הריצה אינה חלקית בגללה", async () => {
    const { db, run } = setup(
      purchaseDay({
        [`HechzerSpk_Header_${D}.txt`]: RETURN_HEADER + file(returnHeaderRow(2719002, TODAY, 151, 12)),
        [`HechzerSpk_Lines_${D}.txt`]: RETURN_LINES + file(returnLineRow(2719002, 1, 1002, "1.0", ".0000", ".0000")),
        [`DailyBuy_${D}.txt`]: file(
          dailyBuyRow(3, TODAY, 1001, "12.0", "780.0000", 151),
          dailyBuyRow(3, TODAY, 1002, "2.0", "81.0000", 151),
          dailyBuyRow(12, TODAY, 1002, "6.0", "200.0000", 204),
          dailyBuyRow(12, TODAY, 1001, "-1.0", "-65.0000", 151),
        ),
      }),
    );
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(db.receipt("hechzer_spk", 2719002)).toBeUndefined();
    expect(db.receipt("hechzer_spk", 2719001)).toBeDefined();
    expect(db.receipts.size).toBe(3);
    expect(db.file("hechzer_spk_lines", TODAY)?.outcome).toMatchObject({ parseStatus: "parsed", rowsFailed: 0 });
    expect(db.file("hechzer_spk_lines", TODAY)?.issues).toEqual([{ lineNo: 2, severity: "warning", reason: expect.stringContaining("מבטלת") }]);
  });

  it("כותרות החזרה בלי קובץ השורות: ההחזרות לא נטענות, תעודות הכניסה כן", async () => {
    const { db, run } = setup(purchaseDay({ [`HechzerSpk_Lines_${D}.txt`]: null }));
    const summary = await run();
    expect(summary.status).toBe("partial");
    expect(db.file("hechzer_spk_header", TODAY)?.outcome?.parseStatus).toBe("failed");
    // בלי ההחזרה, השורה השלילית ב-DailyBuy אינה מועמדת, ושתי תעודות הכניסה עדיין מזוהות.
    expect([...db.receipts.keys()].sort()).toEqual(["270|152714", "270|152720"]);
  });

  it("קובץ שורות ריק (קומקס עוד לא מילא אותו) אינו נוחת ואינו מוחק תעודות קיימות", async () => {
    const { db, ftp, run } = setup(purchaseDay());
    await run();
    ftp.put(`Doc270_Lines_${D}.txt`, "");
    const second = await run();
    expect(second.status).toBe("success");
    expect(db.receipts.size).toBe(3);
  });

  it("קובץ שורות שמבנהו אינו כמתועד: אף תעודה לא נכתבת, והקובץ מסומן כנכשל", async () => {
    const { db, run } = setup(purchaseDay({ [`Doc270_Lines_${D}.txt`]: file(["2709001", "1", "1001", "1.0"]) }));
    const summary = await run();
    expect(summary.status).toBe("partial");
    expect(db.file("doc270_lines", TODAY)?.outcome).toMatchObject({ parseStatus: "failed", rowsFailed: 1 });
    expect(db.receipt("270", 152714)).toBeUndefined();
  });

  it("כישלון בכתיבת התעודות: הריצה נכשלת בשלב core, וכל ארבעת הקבצים מסומנים כנכשלים", async () => {
    const { db, run } = setup(purchaseDay());
    db.failOn.add("upsertReceipts");
    const summary = await run();
    expect(summary).toMatchObject({ status: "failed", failedStep: "core" });
    for (const kind of ["doc270_lines", "daily_buy", "hechzer_spk_header", "hechzer_spk_lines"] as const) {
      expect(db.file(kind, TODAY)?.outcome?.parseStatus).toBe("failed");
    }
    db.failOn.clear();
    expect((await run()).status).toBe("success");
    expect(db.receipts.size).toBe(3);
  });

  it("קובצי תעודות ישנים שנחתו בלי פענוח ועדיין בשרת מפוענחים בריצה הבאה", async () => {
    const OLD = "2026-11-02";
    const OLD_D = "02.11.26";
    const { db, run } = setup({
      ...masters(),
      "Suppliers.txt": SUPPLIERS,
      [`Doc270_Lines_${OLD_D}.txt`]: file(receiptLineRow(2708001, 1, 1001, "1.0", "9.0000", "9.0000", 152001)),
      [`DailyBuy_${OLD_D}.txt`]: file(dailyBuyRow(3, OLD, 1001, "1.0", "9.0000", 151)),
    });
    // מדמה את מה שהיה לפני שנוסף המפענח: שני הקבצים נחתו ב-raw בלבד.
    const earlier = await db.startRun({ trigger: "cron", from: OLD, to: OLD, staleAfterMinutes: 20 });
    for (const [kind, name] of [["doc270_lines", `Doc270_Lines_${OLD_D}.txt`], ["daily_buy", `DailyBuy_${OLD_D}.txt`]] as const) {
      const begun = await db.beginFile({ runId: earlier ?? 0, kind, fileName: name, businessDate: OLD, sha256: "0".repeat(64), sizeBytes: 1 });
      await db.finishFile(begun.fileId, { lineCount: 1, parseStatus: "landed", rowsParsed: null, rowsFailed: null, errorMessage: null });
    }
    await db.finishRun(earlier ?? 0, {
      status: "success", filesExpected: 2, filesPulled: 2, rowsRaw: 2, rowsCore: 0, rowsFailed: 0, failedStep: null, errorMessage: null, steps: [],
    });

    const summary = await run({ lookbackDays: 3 });
    expect(db.receipt("270", 152001)).toMatchObject({ received_on: OLD, store_id: storeId(db, 3) });
    expect(db.file("doc270_lines", OLD)?.outcome?.parseStatus).toBe("parsed");
    expect(summary.notes.join("\n")).not.toContain("Doc270");
  });
});

describe("תעודות העברה (470)", () => {
  const TRANSFER_HEADER = file(
    transferHeaderRow(4719001, TODAY, 12, 3, 152800),
    transferHeaderRow(4719002, TODAY, 3, 16, 152801),
    transferHeaderRow(4719003, TODAY, 3, 6, 152802),
  );
  const TRANSFER_LINES = file(
    transferLineRow(4719001, 1, 1001, "3.0", 152800),
    transferLineRow(4719001, 2, 1002, "1.0", 152800),
    transferLineRow(4719002, 1, 1001, "2.0", 152801),
    transferLineRow(4719003, 1, 1001, "-4.0", 152802),
    transferLineRow(4719003, 2, 1002, "4.0", 152802),
  );

  function transferDay(overrides: Record<string, string | null> = {}) {
    const files: Record<string, string | null> = {
      ...fullDay(),
      "Store.txt": STORE + file([6, 90, "מחסן איזון לדוגמה"]),
      [`Doc470_Header_${D}.txt`]: TRANSFER_HEADER,
      [`Doc470_Lines_${D}.txt`]: TRANSFER_LINES,
      ...overrides,
    };
    const ctx = setup(Object.fromEntries(Object.entries(files).filter((e): e is [string, string] => e[1] !== null)));
    // מחסן איזון הספירות מסומן במסד (בהגירה), לא בקובץ.
    const id = ctx.db.addStore(90, 6, "מחסן איזון לדוגמה");
    const store = ctx.db.stores.find((s) => s.id === id);
    if (store) store.isStockAdjustment = true;
    return ctx;
  }

  it("כל שורת תעודה נכתבת עם מחסן מקור ויעד; תיקון ספירת מלאי אינו נכתב", async () => {
    const { db, run } = transferDay();
    const summary = await run();
    expect(summary).toMatchObject({ status: "success", rowsFailed: 0 });
    expect(db.transfersOn(TODAY).map((t) => [t.comax_doc_id, t.line_no, t.from_store_id, t.to_store_id, t.product_id, t.qty])).toEqual([
      [152800, 1, storeId(db, 12), storeId(db, 3), productId(db, 1001), 3],
      [152800, 2, storeId(db, 12), storeId(db, 3), productId(db, 1002), 1],
      [152801, 1, storeId(db, 3), storeId(db, 16), productId(db, 1001), 2],
    ]);
    expect(db.file("doc470_header", TODAY)?.outcome).toMatchObject({ parseStatus: "parsed", rowsParsed: 3, rowsFailed: 0 });
    expect(db.file("doc470_lines", TODAY)?.outcome).toMatchObject({ parseStatus: "parsed", rowsParsed: 3, rowsFailed: 0 });
    expect(db.lastRun().outcome?.steps).toContainEqual({ step: "transfers", date: TODAY, rows: 3, stockCountDocs: 1, stockCountLines: 2 });
  });

  it("הרצה חוזרת מדלגת; קובץ שהשתנה מחליף את היום, ושורה שנעלמה נמחקת", async () => {
    const { db, ftp, run } = transferDay();
    await run();
    const again = await run();
    expect(again.filesUnchanged).toBeGreaterThanOrEqual(2);
    expect(db.transfersOn(TODAY)).toHaveLength(3);

    ftp.put(`Doc470_Lines_${D}.txt`, file(transferLineRow(4719001, 1, 1001, "5.0", 152800), transferLineRow(4719002, 1, 1001, "2.0", 152801)));
    ftp.put(`Doc470_Header_${D}.txt`, file(transferHeaderRow(4719001, TODAY, 12, 3, 152800), transferHeaderRow(4719002, TODAY, 3, 16, 152801)));
    await run();
    expect(db.transfersOn(TODAY).map((t) => [t.comax_doc_id, t.line_no, t.qty])).toEqual([
      [152800, 1, 5],
      [152801, 1, 2],
    ]);
  });

  it("יום שכל התעודות בו הן תיקוני ספירה: שום דבר לא נכתב, וזו אינה תקלה", async () => {
    const { db, run } = transferDay({
      [`Doc470_Header_${D}.txt`]: file(transferHeaderRow(4719003, TODAY, 3, 6, 152802)),
      [`Doc470_Lines_${D}.txt`]: file(transferLineRow(4719003, 1, 1001, "-4.0", 152802)),
    });
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(db.transfers.size).toBe(0);
    expect(db.file("doc470_lines", TODAY)?.outcome).toMatchObject({ parseStatus: "parsed", rowsParsed: 0 });
  });

  it("מחסן לא מוכר בכותרת: התעודה נדחית עם שורותיה, השאר נכתב, והריצה חלקית", async () => {
    const { db, run } = transferDay({
      [`Doc470_Header_${D}.txt`]: TRANSFER_HEADER + file(transferHeaderRow(4719004, TODAY, 3, 44, 152803)),
      [`Doc470_Lines_${D}.txt`]: TRANSFER_LINES + file(transferLineRow(4719004, 1, 1001, "1.0", 152803)),
    });
    const summary = await run();
    expect(summary.status).toBe("partial");
    expect(db.transfersOn(TODAY)).toHaveLength(3);
    expect(db.file("doc470_header", TODAY)?.outcome?.rowsFailed).toBe(1);
    expect(db.file("doc470_lines", TODAY)?.issues[0]?.reason).toContain("מחסן לא מוכר");
  });

  it("כותרות בלי קובץ השורות: ההעברות לא נטענות והריצה חלקית", async () => {
    const { db, run } = transferDay({ [`Doc470_Lines_${D}.txt`]: null });
    const summary = await run();
    expect(summary.status).toBe("partial");
    expect(db.transfers.size).toBe(0);
    expect(db.file("doc470_header", TODAY)?.outcome?.parseStatus).toBe("failed");
  });

  it("קובץ שכל שורותיו פגומות לא מחליף יום קיים", async () => {
    const { db, ftp, run } = transferDay();
    await run();
    ftp.put(`Doc470_Lines_${D}.txt`, file(transferLineRow(4719001, 1, 1001, "הרבה", 152800)));
    const summary = await run();
    expect(summary.status).toBe("partial");
    expect(db.transfersOn(TODAY)).toHaveLength(3);
    expect(db.file("doc470_lines", TODAY)?.outcome?.parseStatus).toBe("failed");
  });

  it("כישלון בכתיבת ההעברות: ההעברות הקודמות נשארות, הקבצים מסומנים כנכשלים, והריצה חלקית ולא נכשלת", async () => {
    const { db, ftp, run } = transferDay();
    await run();
    ftp.put(`Doc470_Lines_${D}.txt`, file(transferLineRow(4719001, 1, 1001, "9.0", 152800)));
    db.failOn.add("replaceTransfersDay");
    const summary = await run();
    expect(summary).toMatchObject({ status: "partial", failedStep: null });
    expect(db.transfersOn(TODAY)).toHaveLength(3);
    expect(db.file("doc470_lines", TODAY)?.outcome?.parseStatus).toBe("failed");
  });

  it("קובצי העברות ישנים שנכשלים שוב ושוב אינם חוסמים את המכירות של היום", async () => {
    // קובץ תעודות שלא פוענח נמשך שוב כל עוד הוא בשרת, והיום שלו מעובד לפני היום הנוכחי.
    const OLD = "05.11.26";
    const { db, ftp, run } = transferDay({ [`Doc470_Header_${D}.txt`]: null, [`Doc470_Lines_${D}.txt`]: null });
    ftp.put(`Doc470_Header_${OLD}.txt`, file(transferHeaderRow(4719001, "2026-11-05", 3, 12, 152800)));
    ftp.put(`Doc470_Lines_${OLD}.txt`, file(transferLineRow(4719001, 1, 1001, "1.0", 152800)));
    db.failOn.add("replaceTransfersDay");
    for (const attempt of [1, 2]) {
      const summary = await run();
      expect(summary, `ריצה ${attempt}`).toMatchObject({ status: "partial", failedStep: null });
      expect(db.salesOn(TODAY)).toHaveLength(4);
    }
  });
});

describe("עלות: המחירון \"קנייה אחרונה\" ותעודות הכניסה", () => {
  const NEXT = "2026-11-09";
  const ND = "09.11.26";
  const PRICES = file(
    priceRow(4, 1001, TODAY, "199.0000"),
    priceRow(4, 1002, TODAY, "89.0000"),
    priceRow(5, 1001, TODAY, "100.0000"),
    priceRow(5, 1002, TODAY, "40.0000"),
    priceRow(5, 1003, TODAY, ".0000"),
    priceRow(5, 9999, TODAY, "5.0000"),
    priceRow(91, 1001, TODAY, "98.0000"),
  );
  const withPrices = (prices: string = PRICES) => ({ ...fullDay(), [`PriceListsItems_${D}.txt`]: prices });
  const costsOf = (db: MemoryDb) =>
    db.productCosts
      .map((c) => [db.products.find((p) => p.id === c.productId)?.comaxItemId, c.kind, c.validFrom, c.unitCost])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[2]).localeCompare(String(b[2])));
  const saleCost = (db: MemoryDb, date: string, store: number, item: number) =>
    db.salesOn(date).find((r) => r.store_id === storeId(db, store) && r.product_id === productId(db, item));

  it("מחירון 5 נכתב כעלות של היום, ומכירות אותו יום מקבלות אותה; מחירונים אחרים, מחיר אפס ופריט לא מוכר אינם נכתבים", async () => {
    const { db, run } = setup(withPrices());
    const summary = await run();

    expect(summary.status).toBe("success");
    expect(costsOf(db)).toEqual([
      [1001, "last_purchase", TODAY, 100],
      [1002, "last_purchase", TODAY, 40],
    ]);
    expect(db.costSources.get(`${productId(db, 1001)}|${TODAY}`)).toBe("price_list");
    expect(saleCost(db, TODAY, 3, 1001)).toMatchObject({ cost: 100, cost_kind: "last_purchase" });
    expect(saleCost(db, TODAY, 3, 1002)).toMatchObject({ cost: 80, cost_kind: "last_purchase" });
    expect(db.saleLinesOn(TODAY).map((l) => l.cost)).toEqual([100, 80, 40]);

    const landed = db.file("price_lists_items", TODAY);
    expect(landed?.lines).toHaveLength(7); // כל המחירונים נוחתים ב-raw
    expect(landed?.outcome).toMatchObject({ parseStatus: "parsed", rowsParsed: 2, rowsFailed: 0 });
    expect(landed?.issues).toMatchObject([{ lineNo: null, severity: "warning" }]);
    expect(db.lastRun().outcome?.steps).toContainEqual({
      step: "price_list",
      date: TODAY,
      lists: 3,
      lines: 7,
      costRows: 2,
      written: 2,
      unchanged: 0,
      zeroPrices: 1,
      unknownItems: 1,
    });
  });

  it("הרצה חוזרת על אותו קובץ מדולגת; קובץ שהשתנה מחליף את העלות של היום שלו בלי להכפיל", async () => {
    const { db, ftp, run } = setup(withPrices());
    await run();
    const second = await run();
    expect(second.filesUnchanged).toBe(5);
    expect(db.productCosts).toHaveLength(2);

    ftp.put(`PriceListsItems_${D}.txt`, file(priceRow(5, 1001, TODAY, "104.0000"), priceRow(5, 1002, TODAY, "40.0000")));
    await run();
    expect(costsOf(db)).toEqual([
      [1001, "last_purchase", TODAY, 104],
      [1002, "last_purchase", TODAY, 40],
    ]);
  });

  it("מחיר שהשתנה למחרת נכתב כשורה חדשה מהיום החדש; מחיר שלא השתנה אינו נכתב שוב, והעלות של אתמול אינה משתנה", async () => {
    const { db, ftp } = setup(withPrices());
    await runIngest({ db, connectFtp: async () => ftp }, { trigger: "cron", today: TODAY, lookbackDays: 0 });
    ftp.put(`PriceListsItems_${ND}.txt`, file(priceRow(5, 1001, NEXT, "110.0000"), priceRow(5, 1002, NEXT, "40.0000")));
    ftp.put(`DailySales_${ND}.txt`, file(salesRow(3, NEXT, 1001, "2.00", "360.00"), salesRow(3, NEXT, 1002, "1.00", "70.00")));
    await runIngest({ db, connectFtp: async () => ftp }, { trigger: "cron", today: NEXT, lookbackDays: 1 });

    expect(costsOf(db)).toEqual([
      [1001, "last_purchase", TODAY, 100],
      [1001, "last_purchase", NEXT, 110],
      [1002, "last_purchase", TODAY, 40],
    ]);
    expect(saleCost(db, TODAY, 3, 1001)).toMatchObject({ cost: 100 });
    expect(saleCost(db, NEXT, 3, 1001)).toMatchObject({ cost: 220, cost_kind: "last_purchase" });
    expect(saleCost(db, NEXT, 3, 1002)).toMatchObject({ cost: 40 });
    expect(db.lastRun().outcome?.steps).toContainEqual(expect.objectContaining({ step: "price_list", date: NEXT, written: 1, unchanged: 1 }));
  });

  it("פריט שנעלם מהמחירון (כך ביום שנכנסת לו תעודה) נשאר עם העלות האחרונה שלו", async () => {
    const { db, ftp } = setup(withPrices());
    await runIngest({ db, connectFtp: async () => ftp }, { trigger: "cron", today: TODAY, lookbackDays: 0 });
    ftp.put(`PriceListsItems_${ND}.txt`, file(priceRow(5, 1002, NEXT, "40.0000")));
    ftp.put(`DailySales_${ND}.txt`, file(salesRow(3, NEXT, 1001, "1.00", "180.00")));
    await runIngest({ db, connectFtp: async () => ftp }, { trigger: "cron", today: NEXT, lookbackDays: 1 });
    expect(db.productCosts).toHaveLength(2);
    expect(saleCost(db, NEXT, 3, 1001)).toMatchObject({ cost: 100, cost_kind: "last_purchase" });
  });

  it("תעודת כניסה קובעת את העלות מיום הכניסה, גוברת על המחירון של אותו יום, ומכירות היום מקבלות אותה", async () => {
    const files = {
      ...withPrices(),
      "Suppliers.txt": SUPPLIERS,
      [`Doc270_Lines_${D}.txt`]: file(
        receiptLineRow(2709001, 1, 1001, "12.0", "65.0000", "780.0000", 152714),
        receiptLineRow(2709001, 2, 1003, "1.0", ".0000", ".0000", 152714),
      ),
      [`DailyBuy_${D}.txt`]: file(dailyBuyRow(3, TODAY, 1001, "12.0", "780.0000", 151), dailyBuyRow(3, TODAY, 1003, "1.0", ".0000", 151)),
    };
    const { db, ftp, run } = setup(files);
    const summary = await run();

    expect(summary.status).toBe("success");
    expect(costsOf(db)).toEqual([
      [1001, "last_purchase", TODAY, 65],
      [1002, "last_purchase", TODAY, 40],
    ]);
    expect(db.costSources.get(`${productId(db, 1001)}|${TODAY}`)).toBe("receipt");
    expect(saleCost(db, TODAY, 3, 1001)).toMatchObject({ cost: 65, cost_kind: "last_purchase" });
    expect(db.lastRun().outcome?.steps).toContainEqual(expect.objectContaining({ step: "receipts", date: TODAY, costsWritten: 1 }));

    // מחירון שנשלח שוב לאותו יום אינו דורס את העלות שבאה מהתעודה
    ftp.put(`PriceListsItems_${D}.txt`, file(priceRow(5, 1001, TODAY, "61.0000"), priceRow(5, 1002, TODAY, "41.0000")));
    await run();
    expect(costsOf(db)).toEqual([
      [1001, "last_purchase", TODAY, 65],
      [1002, "last_purchase", TODAY, 41],
    ]);
  });

  it("יום מכירות שנטען לפני שהעלות שלו הגיעה מקבל אותה בריצה הבאה; רק שורות בלי עלות מתמלאות", async () => {
    const { db, ftp, run } = setup();
    await run();
    expect(saleCost(db, TODAY, 3, 1001)).toMatchObject({ cost: null, cost_kind: null });

    ftp.put(`PriceListsItems_${D}.txt`, file(priceRow(5, 1001, TODAY, "100.0000")));
    const second = await run();
    expect(second.status).toBe("success");
    expect(second.filesUnchanged).toBe(4); // קובצי המכירות לא נטענו שוב
    expect(saleCost(db, TODAY, 3, 1001)).toMatchObject({ cost: 100, cost_kind: "last_purchase" });
    expect(saleCost(db, TODAY, 3, 1002)).toMatchObject({ cost: null, cost_kind: null });
    expect(db.saleLinesOn(TODAY).map((l) => l.cost)).toEqual([100, null, null]);
    expect(db.lastRun().outcome?.steps).toContainEqual({ step: "cost_fill.rows", salesDaily: 2, saleLines: 1, firstDate: TODAY });
    expect(db.martRefreshes.at(-1)).toBe(TODAY);
  });

  it("עלות שנכנסה לתוקף אחרי יום המכירה אינה ניתנת לו בדיעבד", async () => {
    const { db, ftp } = setup();
    await runIngest({ db, connectFtp: async () => ftp }, { trigger: "cron", today: TODAY, lookbackDays: 0 });
    ftp.put(`PriceListsItems_${ND}.txt`, file(priceRow(5, 1001, NEXT, "100.0000"), priceRow(5, 1002, NEXT, "40.0000")));
    await runIngest({ db, connectFtp: async () => ftp }, { trigger: "cron", today: NEXT, lookbackDays: 1 });
    expect(db.productCosts).toHaveLength(2);
    expect(db.salesOn(TODAY).map((r) => r.cost)).toEqual([null, null, null, null]);
    expect(db.saleLinesOn(TODAY).map((l) => l.cost)).toEqual([null, null, null]);
  });

  it("קובץ בלי מחירון 5, או שתאריך השורות בו אינו תאריך הקובץ: שום עלות לא נכתבת, והריצה חלקית", async () => {
    const { db, ftp, run } = setup(withPrices(file(priceRow(4, 1001, TODAY, "199.0000"))));
    const first = await run();
    expect(first.status).toBe("partial");
    expect(db.productCosts).toHaveLength(0);
    expect(db.file("price_lists_items", TODAY)?.outcome).toMatchObject({ parseStatus: "failed", rowsParsed: 0 });
    expect(first.notes.join("\n")).toContain("מחירון 5");

    ftp.put(`PriceListsItems_${D}.txt`, file(priceRow(5, 1001, "2026-11-07", "100.0000")));
    const second = await run();
    expect(second.status).toBe("partial");
    expect(second.rowsFailed).toBe(1);
    expect(db.productCosts).toHaveLength(0);
    expect(saleCost(db, TODAY, 3, 1001)).toMatchObject({ cost: null });
  });

  it("מחירון שרוב הפריטים בו קיבלו מחיר אחר (מספרי המחירונים השתנו?) אינו נכתב: העלות הקודמת נשארת, והריצה חלקית עם הסבר", async () => {
    // 250 פריטים עם עלות רשומה. למחרת "מחירון 5" נושא מחירים אחרים לכולם, כמו מחירון מכירה.
    const items = Array.from({ length: 250 }, (_, i) => 2000 + i);
    const prt = PRT + file(...items.map((id) => prtRow(id, `72900000${id}`, `מוצר ${id}`, 2, 147)));
    const list = (date: string, price: (id: number) => string) =>
      file(priceRow(5, 1001, date, price(1001)), ...items.map((id) => priceRow(5, id, date, price(id))));
    const { db, ftp } = setup({ ...withPrices(list(TODAY, () => "100.0000")), "Prt.txt": prt });
    const run = (today: string) => runIngest({ db, connectFtp: async () => ftp }, { trigger: "cron", today, lookbackDays: 0 });
    expect((await run(TODAY)).status).toBe("success");
    expect(db.productCosts).toHaveLength(251);

    ftp.put(`PriceListsItems_${ND}.txt`, list(NEXT, () => "179.0000"));
    ftp.put(`DailySales_${ND}.txt`, file(salesRow(3, NEXT, 1001, "1.00", "180.00")));
    ftp.put(`KupaDoc_Header_${ND}.txt`, file(headerRow(70003, 3, NEXT, "180.00", 501)));
    ftp.put(`KupaDoc_Lines_${ND}.txt`, file(lineRow(1, 70003, 1001, "1.00", "180.00")));
    const second = await run(NEXT);

    expect(second).toMatchObject({ status: "partial", failedStep: null });
    expect(second.notes.join("\n")).toContain("שינוי גורף");
    expect(db.productCosts).toHaveLength(251);
    expect(db.productCosts.every((c) => c.unitCost === 100 && c.validFrom === TODAY)).toBe(true);
    expect(db.file("price_lists_items", NEXT)?.outcome).toMatchObject({ parseStatus: "failed", rowsParsed: 0 });
    // המכירות של היום נטענות, לפי העלות שהייתה רשומה.
    expect(saleCost(db, NEXT, 3, 1001)).toMatchObject({ cost: 100, cost_kind: "last_purchase" });
    expect(db.lastRun().outcome?.steps).toContainEqual(
      expect.objectContaining({ step: "price_list", date: NEXT, refused: true, comparable: 251, changed: 251, written: 0 }),
    );

    // שינוי של מעט פריטים (כמו אחרי תעודות כניסה) נכתב כרגיל.
    ftp.put(`PriceListsItems_${ND}.txt`, list(NEXT, (id) => (id >= 2000 && id < 2020 ? "105.0000" : "100.0000")));
    const third = await run(NEXT);
    expect(third.status).toBe("success");
    expect(db.productCosts.filter((c) => c.validFrom === NEXT)).toHaveLength(20);
  });

  it("מחיר שמתעגל לאפס בארבע ספרות נספר כמחיר אפס ואינו מכשיל את הקובץ", async () => {
    const { db, run } = setup(withPrices(file(priceRow(5, 1001, TODAY, "100.0000"), priceRow(5, 1002, TODAY, "0.00004"))));
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(costsOf(db)).toEqual([[1001, "last_purchase", TODAY, 100]]);
    expect(db.lastRun().outcome?.steps).toContainEqual(expect.objectContaining({ step: "price_list", zeroPrices: 1 }));
  });

  it("יום מכירות בלי מחירון נרשם בהערות הריצה, ואינו עובר בשקט", async () => {
    const { run } = setup(fullDay());
    const summary = await run();
    expect(summary.status).toBe("success");
    expect(summary.notes.join("\n")).toContain(`אין מחירון (PriceListsItems) ליום ${TODAY}`);

    const withList = setup(withPrices());
    expect((await withList.run()).notes.join("\n")).not.toContain("אין מחירון");
  });

  it("כתיבת העלות נכשלה: הריצה נכשלת בשלב core והקובץ מסומן כנכשל", async () => {
    const { db, run } = setup(withPrices());
    db.failOn.add("upsertProductCosts");
    const summary = await run();
    expect(summary).toMatchObject({ status: "failed", failedStep: "core" });
    expect(db.file("price_lists_items", TODAY)?.outcome).toMatchObject({ parseStatus: "failed" });
    expect(db.productCosts).toHaveLength(0);
  });
});
