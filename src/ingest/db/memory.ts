/**
 * מסד בזיכרון, לבדיקות התזמור. מממש את IngestDb עם אותה התנהגות שהסכמה מגדירה:
 * קובץ אחד לכל (סוג, תאריך), דילוג על קובץ אב שתוכנו זהה, החלפת יום שלם בפעולה
 * אחת, ופתיחת ריצה שנכשלת בשקט (null) כשריצה אחרת פעילה.
 * `failOn` מאפשר להכשיל פעולה לפי שמה, כדי לבדוק כישלון בכל שלב.
 */
import { fileKindDef, type FileKind } from "../file-kinds";
import type { ExistingEmployee, ExistingStore, ProductCostRow } from "../resolve";
import type { ParseIssue, RawLine, SaleLineCoreRow, SalesDailyCoreRow } from "../types";
import type { FileOutcome, IngestDb, LandedFile, RunOutcome, RunTrigger } from "./port";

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
  salesOn(date: string): (SalesDailyCoreRow & { runId: number })[] {
    return [...this.salesDaily.values()].filter((r) => r.sale_date === date);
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
    return this.stores.map((s) => ({ id: s.id, comaxCode: s.comaxCode, comaxStoreId: s.comaxStoreId }));
  }
  async loadEmployees(): Promise<ExistingEmployee[]> {
    return this.employees.map((e) => ({ id: e.id, comaxAgentId: e.comaxAgentId, comaxAgentCode: e.comaxAgentCode }));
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
