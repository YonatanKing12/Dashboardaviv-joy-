/**
 * מסד בזיכרון, לבדיקות התזמור. מממש את IngestDb עם אותה התנהגות שהסכמה מגדירה:
 * קובץ אחד לכל (סוג, תאריך), דילוג על קובץ אב שתוכנו זהה, החלפת יום שלם בפעולה
 * אחת, ופתיחת ריצה שנכשלת בשקט (null) כשריצה אחרת פעילה.
 * `failOn` מאפשר להכשיל פעולה לפי שמה, כדי לבדוק כישלון בכל שלב.
 */
import { fileKindDef, type FileKind } from "../file-kinds";
import { pickUnitCost } from "../resolve";
import type { ExistingEmployee, ExistingStore, ExistingSupplier, ProductCostRow, SupplierUpsert } from "../resolve";
import { round2 } from "../text";
import type {
  CostSource,
  ParseIssue,
  ProductCostCoreRow,
  ProductSupplierCoreRow,
  RawLine,
  ReceiptDocCore,
  SaleLineCoreRow,
  SalesDailyCoreRow,
  StockDailyCoreRow,
  TransferCoreRow,
} from "../types";
import type {
  CostFillResult,
  CostsWriteResult,
  FileOutcome,
  IngestDb,
  LandedFile,
  ReceiptsWriteResult,
  RunOutcome,
  RunTrigger,
} from "./port";

export type MemoryRun = {
  id: number;
  trigger: RunTrigger;
  from: string;
  to: string;
  status: "running" | "success" | "partial" | "failed";
  startedAt: number;
  outcome: RunOutcome | null;
};

export type MemoryFile = {
  id: number;
  runId: number;
  kind: FileKind;
  fileName: string;
  businessDate: string;
  sha256: string;
  sizeBytes: number;
  sameAsFileId: number | null;
  outcome: FileOutcome | null;
  lines: RawLine[];
  issues: ParseIssue[];
};

export type MemoryStore = ExistingStore & { name: string; kind: string };
export type MemoryProduct = {
  id: number;
  comaxItemId: number;
  itemCode: string | null;
  name: string;
  departmentId: number | null;
  groupId: number | null;
  isPseudo: boolean;
};
export type MemoryEmployee = ExistingEmployee & { fullName: string };
/** isPlaceholder מדמה עמודה שהצינור לא כותב: הבדיקות מוודאות שהיא לא נדרסת. */
export type MemorySupplier = ExistingSupplier & { name: string; isPlaceholder: boolean };

/** אותן בדיקות כמו ingest.replace_sales_day במסד: יום ריק או שורה מיום אחר נדחים. */
function assertDayRows(date: string, rows: readonly { sale_date: string }[]): void {
  if (rows.length === 0) throw new Error(`no rows for ${date}; an existing day is not replaced by an empty one`);
  if (rows.some((r) => r.sale_date !== date)) throw new Error(`every row must have sale_date ${date}`);
}

export class MemoryDb implements IngestDb {
  runs: MemoryRun[] = [];
  files: MemoryFile[] = [];
  stores: MemoryStore[] = [];
  products: MemoryProduct[] = [];
  employees: MemoryEmployee[] = [];
  suppliers: MemorySupplier[] = [];
  productSuppliers = new Map<string, ProductSupplierCoreRow>();
  stockDaily = new Map<string, StockDailyCoreRow & { runId: number }>();
  /** מפתח: סוג|מזהה. */
  receipts = new Map<string, ReceiptDocCore & { runId: number }>();
  /** שורות תעודה שהחלטה מצביעה עליהן ("סוג|מזהה|שורה"): אינן נמחקות, כמו במסד. */
  decidedReceiptLines = new Set<string>();
  /** מפתח: מזהה תעודה|שורה. */
  transfers = new Map<string, TransferCoreRow & { runId: number }>();
  departments = new Map<number, string>();
  productGroups = new Map<number, { displayCode: string | null; name: string }>();
  productCosts: ProductCostRow[] = [];
  salesDaily = new Map<string, SalesDailyCoreRow & { runId: number }>();
  saleLines = new Map<string, SaleLineCoreRow & { runId: number }>();
  martRefreshes: (string | null)[] = [];
  dataStatusRefreshes = 0;
  purges = 0;
  /** שמות פעולות שייכשלו. אפשר גם "replaceSalesDay:2026-11-08" להכשלה של יום אחד. */
  failOn = new Set<string>();
  now: () => number = () => Date.now();

  private nextId = 1;
  private id(): number {
    return this.nextId++;
  }
  private guard(method: string, detail?: string): void {
    if (this.failOn.has(method) || (detail !== undefined && this.failOn.has(`${method}:${detail}`))) {
      throw new Error(`simulated failure in ${method}`);
    }
  }

  // ── עזרי בדיקה ──
  addStore(comaxCode: number, comaxStoreId: number | null, name: string): number {
    const id = this.id();
    this.stores.push({ id, comaxCode, comaxStoreId, name, kind: "branch" });
    return id;
  }
  addSupplier(comaxCode: number, comaxSupplierId: number, name: string): number {
    const id = this.id();
    this.suppliers.push({ id, comaxCode, comaxSupplierId, name, isPlaceholder: false });
    return id;
  }
  receipt(docType: string, docId: number): (ReceiptDocCore & { runId: number }) | undefined {
    return this.receipts.get(`${docType}|${docId}`);
  }
  transfersOn(date: string): (TransferCoreRow & { runId: number })[] {
    return [...this.transfers.values()].filter((r) => r.transfer_date === date);
  }
  salesOn(date: string): (SalesDailyCoreRow & { runId: number })[] {
    return [...this.salesDaily.values()].filter((r) => r.sale_date === date);
  }
  stockOn(date: string): (StockDailyCoreRow & { runId: number })[] {
    return [...this.stockDaily.values()].filter((r) => r.stock_date === date);
  }
  stockDates(): string[] {
    return [...new Set([...this.stockDaily.values()].map((r) => r.stock_date))].sort();
  }
  saleLinesOn(date: string): (SaleLineCoreRow & { runId: number })[] {
    return [...this.saleLines.values()].filter((r) => r.sale_date === date);
  }
  file(kind: FileKind, date: string): MemoryFile | undefined {
    return this.files.find((f) => f.kind === kind && f.businessDate === date);
  }
  lastRun(): MemoryRun {
    const run = this.runs[this.runs.length - 1];
    if (!run) throw new Error("no runs");
    return run;
  }

  // ── ריצות ──
  async startRun(input: {
    trigger: RunTrigger;
    from: string;
    to: string;
    staleAfterMinutes: number;
  }): Promise<number | null> {
    this.guard("startRun");
    for (const run of this.runs) {
      if (run.status === "running" && this.now() - run.startedAt > input.staleAfterMinutes * 60_000) {
        run.status = "failed";
      }
    }
    if (this.runs.some((r) => r.status === "running")) return null;
    const id = this.id();
    const { trigger, from, to } = input;
    this.runs.push({ id, trigger, from, to, status: "running", startedAt: this.now(), outcome: null });
    return id;
  }
  async finishRun(runId: number, outcome: RunOutcome): Promise<void> {
    this.guard("finishRun");
    const run = this.runs.find((r) => r.id === runId);
    if (!run) throw new Error("run not found");
    run.status = outcome.status;
    run.outcome = outcome;
  }

  // ── raw ──
  async listLandedFiles(fromDate: string): Promise<LandedFile[]> {
    this.guard("listLandedFiles");
    return this.files
      .filter((f) => f.businessDate >= fromDate)
      .map((f) => ({
        kind: f.kind,
        businessDate: f.businessDate,
        sha256: f.sha256,
        sizeBytes: f.sizeBytes,
        parseStatus: f.outcome?.parseStatus ?? (f.sameAsFileId === null ? "landed" : "skipped"),
        rowsFailed: f.outcome?.rowsFailed ?? null,
      }));
  }
  async beginFile(input: {
    runId: number;
    kind: FileKind;
    fileName: string;
    businessDate: string;
    sha256: string;
    sizeBytes: number;
  }): Promise<{ fileId: number; storeLines: boolean }> {
    this.guard("beginFile", input.kind);
    this.files = this.files.filter((f) => !(f.kind === input.kind && f.businessDate === input.businessDate));
    const same =
      fileKindDef(input.kind).cadence === "master"
        ? this.files.find((f) => f.kind === input.kind && f.sha256 === input.sha256 && f.sameAsFileId === null)
        : undefined;
    const file: MemoryFile = {
      id: this.id(),
      ...input,
      sameAsFileId: same ? same.id : null,
      outcome: null,
      lines: [],
      issues: [],
    };
    this.files.push(file);
    return { fileId: file.id, storeLines: !same };
  }
  private fileById(fileId: number): MemoryFile {
    const file = this.files.find((f) => f.id === fileId);
    if (!file) throw new Error("file not found");
    return file;
  }
  async insertFileLines(fileId: number, lines: readonly RawLine[]): Promise<void> {
    this.guard("insertFileLines");
    this.fileById(fileId).lines.push(...lines);
  }
  async insertParseErrors(fileId: number, issues: readonly ParseIssue[]): Promise<void> {
    this.guard("insertParseErrors");
    this.fileById(fileId).issues.push(...issues);
  }
  async finishFile(fileId: number, outcome: FileOutcome): Promise<void> {
    this.guard("finishFile");
    this.fileById(fileId).outcome = outcome;
  }

  // ── קריאת מפות ──
  async loadStores(): Promise<ExistingStore[]> {
    this.guard("loadStores");
    return this.stores.map((s) => ({
      id: s.id,
      comaxCode: s.comaxCode,
      comaxStoreId: s.comaxStoreId,
      isStockAdjustment: s.isStockAdjustment === true,
    }));
  }
  async loadEmployees(): Promise<ExistingEmployee[]> {
    return this.employees.map((e) => ({ id: e.id, comaxAgentId: e.comaxAgentId, comaxAgentCode: e.comaxAgentCode }));
  }
  async loadSuppliers(): Promise<ExistingSupplier[]> {
    return this.suppliers.map((s) => ({ id: s.id, comaxCode: s.comaxCode, comaxSupplierId: s.comaxSupplierId }));
  }
  async loadProductIds(): Promise<Map<number, number>> {
    return new Map(this.products.map((p) => [p.comaxItemId, p.id]));
  }
  async loadDepartmentIds(): Promise<Set<number>> {
    return new Set(this.departments.keys());
  }
  async loadProductGroupIds(): Promise<Set<number>> {
    return new Set(this.productGroups.keys());
  }
  async loadProductCosts(productIds: readonly number[], onDate: string): Promise<ProductCostRow[]> {
    const ids = new Set(productIds);
    return this.productCosts.filter((c) => ids.has(c.productId) && c.validFrom <= onDate);
  }

  // ── core: ישויות אב ──
  async upsertDepartments(rows: readonly { comaxId: number; name: string }[]): Promise<number> {
    this.guard("upsertDepartments");
    for (const r of rows) this.departments.set(r.comaxId, r.name);
    return rows.length;
  }
  async upsertProductGroups(
    rows: readonly { comaxId: number; displayCode: string | null; name: string }[],
  ): Promise<number> {
    for (const r of rows) this.productGroups.set(r.comaxId, { displayCode: r.displayCode, name: r.name });
    return rows.length;
  }
  async upsertProducts(
    regular: readonly {
      comax_item_id: number;
      item_code: string | null;
      name: string;
      department_id: number | null;
      group_id: number | null;
    }[],
    pseudo: typeof regular,
  ): Promise<number> {
    this.guard("upsertProducts");
    const write = (rows: typeof regular, isPseudo: boolean | null) => {
      for (const r of rows) {
        if (r.department_id !== null && !this.departments.has(r.department_id)) throw new Error("fk: department");
        if (r.group_id !== null && !this.productGroups.has(r.group_id)) throw new Error("fk: group");
        const existing = this.products.find((p) => p.comaxItemId === r.comax_item_id);
        if (existing) {
          existing.itemCode = r.item_code;
          existing.name = r.name;
          existing.departmentId = r.department_id;
          existing.groupId = r.group_id;
          if (isPseudo !== null) existing.isPseudo = isPseudo;
        } else {
          this.products.push({
            id: this.id(),
            comaxItemId: r.comax_item_id,
            itemCode: r.item_code,
            name: r.name,
            departmentId: r.department_id,
            groupId: r.group_id,
            isPseudo: isPseudo ?? false,
          });
        }
      }
    };
    write(regular, null);
    write(pseudo, true);
    return regular.length + pseudo.length;
  }
  async ensureProducts(stubs: readonly { comax_item_id: number; name: string }[]): Promise<number> {
    for (const s of stubs) {
      if (this.products.some((p) => p.comaxItemId === s.comax_item_id)) continue;
      this.products.push({
        id: this.id(),
        comaxItemId: s.comax_item_id,
        itemCode: null,
        name: s.name,
        departmentId: null,
        groupId: null,
        isPseudo: false,
      });
    }
    return stubs.length;
  }
  async upsertStores(
    rows: readonly { comax_code: number; comax_store_id: number; name: string }[],
  ): Promise<number> {
    this.guard("upsertStores");
    for (const r of rows) {
      const clash = this.stores.find((s) => s.comaxStoreId === r.comax_store_id && s.comaxCode !== r.comax_code);
      if (clash) throw new Error("unique: comax_store_id");
      const existing = this.stores.find((s) => s.comaxCode === r.comax_code);
      if (existing) {
        existing.comaxStoreId = r.comax_store_id;
        existing.name = r.name;
      } else {
        this.stores.push({
          id: this.id(),
          comaxCode: r.comax_code,
          comaxStoreId: r.comax_store_id,
          name: r.name,
          kind: "unclassified",
        });
      }
    }
    return rows.length;
  }
  async upsertEmployees(
    links: readonly { id: number; comax_agent_id: number; comax_agent_code: string | null }[],
    inserts: readonly { comax_agent_id: number; comax_agent_code: string | null; full_name: string }[],
  ): Promise<number> {
    for (const l of links) {
      const e = this.employees.find((x) => x.id === l.id);
      if (!e) throw new Error("employee not found");
      e.comaxAgentId = l.comax_agent_id;
      e.comaxAgentCode = l.comax_agent_code;
    }
    for (const i of inserts) {
      if (i.comax_agent_code !== null && this.employees.some((e) => e.comaxAgentCode === i.comax_agent_code)) {
        throw new Error("unique: comax_agent_code");
      }
      this.employees.push({
        id: this.id(),
        comaxAgentId: i.comax_agent_id,
        comaxAgentCode: i.comax_agent_code,
        fullName: i.full_name,
      });
    }
    return links.length + inserts.length;
  }

  async upsertSuppliers(rows: readonly SupplierUpsert[]): Promise<number> {
    this.guard("upsertSuppliers");
    let written = 0;
    for (const r of rows) {
      const clash = this.suppliers.find((s) => s.comaxSupplierId === r.comax_supplier_id && s.comaxCode !== r.comax_code);
      if (clash) throw new Error("unique: comax_supplier_id");
      const existing = this.suppliers.find((s) => s.comaxCode === r.comax_code);
      if (!existing) {
        this.suppliers.push({
          id: this.id(),
          comaxCode: r.comax_code,
          comaxSupplierId: r.comax_supplier_id,
          name: r.name,
          isPlaceholder: false,
        });
        written += 1;
      } else if (existing.comaxSupplierId !== r.comax_supplier_id || existing.name !== r.name) {
        existing.comaxSupplierId = r.comax_supplier_id;
        existing.name = r.name;
        written += 1;
      }
    }
    return written;
  }
  async upsertProductSuppliers(rows: readonly ProductSupplierCoreRow[]): Promise<number> {
    this.guard("upsertProductSuppliers");
    let written = 0;
    // כמו במסד: ספק ראשי קודם יורד כשהרשימה מסמנת לאותו מוצר ספק ראשי אחר.
    for (const r of rows) {
      if (!r.is_primary) continue;
      for (const link of this.productSuppliers.values()) {
        if (link.product_id === r.product_id && link.supplier_id !== r.supplier_id && link.is_primary) {
          link.is_primary = false;
          written += 1;
        }
      }
    }
    for (const r of rows) {
      if (!this.products.some((p) => p.id === r.product_id)) throw new Error("fk: product");
      if (!this.suppliers.some((s) => s.id === r.supplier_id)) throw new Error("fk: supplier");
      const key = `${r.product_id}|${r.supplier_id}`;
      const existing = this.productSuppliers.get(key);
      if (!existing) {
        this.productSuppliers.set(key, { ...r });
        written += 1;
      } else if (existing.is_primary !== r.is_primary) {
        existing.is_primary = r.is_primary;
        written += 1;
      }
    }
    const primaries = new Set<number>();
    for (const link of this.productSuppliers.values()) {
      if (!link.is_primary) continue;
      if (primaries.has(link.product_id)) throw new Error("unique: one primary supplier per product");
      primaries.add(link.product_id);
    }
    return written;
  }

  // ── core: עובדות ──
  async replaceSalesDay(
    date: string,
    rows: readonly SalesDailyCoreRow[],
    runId: number,
  ): Promise<{ written: number; removed: number }> {
    this.guard("replaceSalesDay", date);
    assertDayRows(date, rows);
    const fresh = new Map(rows.map((r) => [`${r.sale_date}|${r.store_id}|${r.product_id}`, { ...r, runId }]));
    let removed = 0;
    for (const [key, r] of this.salesDaily) {
      if (r.sale_date !== date) continue;
      this.salesDaily.delete(key);
      if (!fresh.has(key)) removed += 1;
    }
    for (const [key, r] of fresh) this.salesDaily.set(key, r);
    return { written: rows.length, removed };
  }
  async replaceSaleLinesDay(
    date: string,
    rows: readonly SaleLineCoreRow[],
    runId: number,
  ): Promise<{ written: number; removed: number }> {
    this.guard("replaceSaleLinesDay", date);
    assertDayRows(date, rows);
    const fresh = new Map(rows.map((r) => [`${r.comax_doc_id}|${r.comax_line_id}`, { ...r, runId }]));
    let removed = 0;
    for (const [key, r] of this.saleLines) {
      if (r.sale_date !== date) continue;
      this.saleLines.delete(key);
      if (!fresh.has(key)) removed += 1;
    }
    // מפתח שכבר רשום תחת יום אחר עובר ליום הזה, כמו במסד.
    for (const [key, r] of fresh) this.saleLines.set(key, r);
    return { written: rows.length, removed };
  }

  async replaceStockDay(
    date: string,
    rows: readonly StockDailyCoreRow[],
    runId: number,
  ): Promise<{ written: number; removed: number }> {
    this.guard("replaceStockDay", date);
    if (rows.length === 0) throw new Error(`no rows for ${date}; an existing day is not replaced by an empty one`);
    if (rows.some((r) => r.stock_date !== date)) throw new Error(`every row must have stock_date ${date}`);
    if (rows.some((r) => r.qty === 0)) throw new Error("zero quantity rows are not stored");
    const fresh = new Map(rows.map((r) => [`${r.stock_date}|${r.store_id}|${r.product_id}`, { ...r, runId }]));
    if (fresh.size !== rows.length) throw new Error("unique: stock_daily");
    let removed = 0;
    for (const [key, r] of this.stockDaily) {
      if (r.stock_date !== date) continue;
      this.stockDaily.delete(key);
      if (!fresh.has(key)) removed += 1;
    }
    for (const [key, r] of fresh) this.stockDaily.set(key, r);
    return { written: rows.length, removed };
  }

  // ── core: תעודות ──
  async upsertReceipts(docs: readonly ReceiptDocCore[], runId: number): Promise<ReceiptsWriteResult> {
    this.guard("upsertReceipts");
    const result: ReceiptsWriteResult = { documents: 0, lines: 0, removedLines: 0, keptLines: 0, conflictDocs: [] };
    const seen = new Set<string>();
    for (const doc of docs) {
      const key = `${doc.comax_doc_type}|${doc.comax_doc_id}`;
      if (seen.has(key)) throw new Error("a document appears twice");
      seen.add(key);
      if (doc.lines.length === 0) throw new Error("every document needs at least one line");
      if (doc.lines.some((l) => l.qty <= 0 || l.unit_cost < 0 || l.line_no <= 0)) throw new Error("check: receipt_lines");
      if (new Set(doc.lines.map((l) => l.line_no)).size !== doc.lines.length) throw new Error("unique: receipt_lines");
      const prev = this.receipts.get(key);
      // מספר שורה שיש עליו החלטה ועכשיו יש בו פריט אחר: התעודה אינה מתעדכנת.
      const moved = (prev?.lines ?? []).some(
        (old) =>
          this.decidedReceiptLines.has(`${key}|${old.line_no}`) &&
          doc.lines.some((l) => l.line_no === old.line_no && l.product_id !== old.product_id),
      );
      if (moved) {
        result.conflictDocs.push(prev?.doc_number ?? doc.doc_number);
        continue;
      }
      const fresh = new Set(doc.lines.map((l) => l.line_no));
      const lines = doc.lines.map((l) => ({ ...l }));
      for (const old of prev?.lines ?? []) {
        if (fresh.has(old.line_no)) continue;
        if (this.decidedReceiptLines.has(`${key}|${old.line_no}`)) {
          lines.push(old);
          result.keptLines += 1;
        } else {
          result.removedLines += 1;
        }
      }
      // יום הכניסה של תעודה קיימת אינו זז קדימה.
      const receivedOn = prev && prev.received_on < doc.received_on ? prev.received_on : doc.received_on;
      this.receipts.set(key, { ...doc, received_on: receivedOn, lines, runId });
      result.documents += 1;
      result.lines += doc.lines.length;
    }
    return result;
  }

  async replaceTransfersDay(
    date: string,
    rows: readonly TransferCoreRow[],
    runId: number,
  ): Promise<{ written: number; removed: number }> {
    this.guard("replaceTransfersDay", date);
    if (rows.length === 0) throw new Error(`no rows for ${date}; an existing day is not replaced by an empty one`);
    if (rows.some((r) => r.transfer_date !== date)) throw new Error(`every row must have transfer_date ${date}`);
    const fresh = new Map(rows.map((r) => [`${r.comax_doc_id}|${r.line_no}`, { ...r, runId }]));
    if (fresh.size !== rows.length) throw new Error("unique: transfers");
    const freshDocs = new Set(rows.map((r) => r.comax_doc_id));
    let removed = 0;
    for (const [key, r] of this.transfers) {
      if (r.transfer_date !== date && !freshDocs.has(r.comax_doc_id)) continue;
      this.transfers.delete(key);
      if (!fresh.has(key)) removed += 1;
    }
    for (const [key, r] of fresh) this.transfers.set(key, r);
    return { written: rows.length, removed };
  }

  // ── core: עלות ──
  /** מאיפה כל שורת עלות ("מוצר|מתאריך" → מקור), כמו העמודה source במסד. */
  costSources = new Map<string, CostSource>();

  async upsertProductCosts(
    date: string,
    source: CostSource,
    rows: readonly ProductCostCoreRow[],
    runId: number,
  ): Promise<CostsWriteResult> {
    this.guard("upsertProductCosts", date);
    if (!this.runs.some((r) => r.id === runId)) throw new Error(`run ${runId} is not running`);
    if (rows.length === 0) throw new Error(`no rows for ${date}`);
    if (rows.some((r) => !(r.unit_cost > 0))) throw new Error("every row needs a positive unit_cost");
    if (new Set(rows.map((r) => r.product_id)).size !== rows.length) throw new Error("a product appears twice");
    let written = 0;
    for (const row of rows) {
      let prev: ProductCostRow | null = null;
      for (const c of this.productCosts) {
        if (c.productId !== row.product_id || c.kind !== "last_purchase" || c.validFrom > date) continue;
        if (prev === null || c.validFrom > prev.validFrom) prev = c;
      }
      const key = `${row.product_id}|${date}`;
      if (prev !== null) {
        if (prev.unitCost === row.unit_cost) continue;
        const sameDay = prev.validFrom === date;
        if (sameDay && source === "price_list" && this.costSources.get(key) === "receipt") continue;
        if (sameDay) {
          prev.unitCost = row.unit_cost;
          this.costSources.set(key, source);
          written += 1;
          continue;
        }
      }
      this.productCosts.push({ productId: row.product_id, kind: "last_purchase", validFrom: date, unitCost: row.unit_cost });
      this.costSources.set(key, source);
      written += 1;
    }
    return { written, unchanged: rows.length - written };
  }

  async fillSalesCosts(fromDate: string, runId: number): Promise<CostFillResult> {
    this.guard("fillSalesCosts");
    if (!this.runs.some((r) => r.id === runId)) throw new Error(`run ${runId} is not running`);
    const result: CostFillResult = { salesDaily: 0, saleLines: 0, firstDate: null };
    const costOn = (productId: number, date: string) =>
      pickUnitCost(
        this.productCosts.filter((c) => c.productId === productId),
        date,
      );
    const noteDate = (date: string) => {
      if (result.firstDate === null || date < result.firstDate) result.firstDate = date;
    };
    for (const row of this.salesDaily.values()) {
      if (row.sale_date < fromDate || row.cost !== null) continue;
      const cost = costOn(row.product_id, row.sale_date);
      if (!cost) continue;
      row.cost = round2(row.qty * cost.unitCost);
      row.cost_kind = cost.kind;
      result.salesDaily += 1;
      noteDate(row.sale_date);
    }
    for (const row of this.saleLines.values()) {
      if (row.sale_date < fromDate || row.cost !== null) continue;
      const cost = costOn(row.product_id, row.sale_date);
      if (!cost) continue;
      row.cost = round2(row.qty * cost.unitCost);
      result.saleLines += 1;
      noteDate(row.sale_date);
    }
    return result;
  }

  // ── mart ותחזוקה ──
  async refreshMart(since: string | null): Promise<unknown> {
    this.guard("refreshMart");
    this.martRefreshes.push(since);
    return [{ step: "sales", rows: this.salesDaily.size, ms: 1 }];
  }
  async refreshDataStatus(): Promise<void> {
    this.guard("refreshDataStatus");
    this.dataStatusRefreshes += 1;
  }
  async purgeExpired(): Promise<number> {
    this.guard("purgeExpired");
    this.purges += 1;
    return 0;
  }
}
