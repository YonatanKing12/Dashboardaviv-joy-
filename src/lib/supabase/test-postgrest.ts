/**
 * תחליף קטן ללקוח של Supabase, לבדיקות בלבד. הוא מחקה את שתי ההתנהגויות של PostgREST
 * שכבר הפילו את הפרויקט, כדי שבדיקה של שאילתה תיכשל כשהשאילתה נחתכת:
 *   1. לכל היותר `maxRows` שורות לבקשה (1,000 כמו ב-supabase/config.toml), גם כשהתבקש
 *      limit גדול יותר, ובלי שגיאה.
 *   2. סינון ארוך מדי (רשימת in של אלפי מזהים) נכשל, כמו כתובת ארוכה מדי.
 * נתמך רק מה שהשאילתות של המודולים משתמשות בו. אין הקרנת עמודות: שורה חוזרת כולה.
 * אינו מיובא משום קוד של המערכת.
 */

export type FakeRow = Record<string, unknown>;
type Predicate = (row: FakeRow) => boolean;
type Result = { data: unknown; error: { message: string } | null; count: number | null };

export type FakeDb = {
  /** הלקוח. מועבר לקוד שמצפה ל-SupabaseClient. */
  client: unknown;
  /** כל בקשה שנשלחה, לפי הסדר: "schema.table". */
  requests: string[];
};

export type FakeOptions = {
  maxRows?: number;
  /** אורך מרבי של כל ערכי הסינון יחד, כתחליף לאורך הכתובת. */
  maxFilterChars?: number;
};

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && typeof a !== "boolean") return na - nb;
  return String(a) < String(b) ? -1 : 1;
}

function likeToRegExp(pattern: string, flags: string): RegExp {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".");
  return new RegExp(`^${escaped}$`, flags);
}

class Query implements PromiseLike<Result> {
  private readonly filters: Predicate[] = [];
  private readonly orders: Array<{ column: string; ascending: boolean }> = [];
  private filterChars = 0;
  private wantCount = false;
  private head = false;
  private window: { from: number; to: number } | null = null;
  private max: number | null = null;
  private one = false;

  constructor(
    private readonly name: string,
    private readonly rows: readonly FakeRow[] | undefined,
    private readonly options: Required<FakeOptions>,
    private readonly requests: string[],
  ) {}

  private where(value: unknown, test: Predicate): this {
    this.filterChars += String(Array.isArray(value) ? value.join(",") : value).length;
    this.filters.push(test);
    return this;
  }

  select(_columns?: string, options?: { count?: "exact"; head?: boolean }): this {
    this.wantCount = options?.count === "exact";
    this.head = options?.head === true;
    return this;
  }
  eq(column: string, value: unknown): this {
    return this.where(value, (row) => compare(row[column], value) === 0 && row[column] !== null);
  }
  neq(column: string, value: unknown): this {
    return this.where(value, (row) => row[column] !== null && compare(row[column], value) !== 0);
  }
  gt(column: string, value: unknown): this {
    return this.where(value, (row) => row[column] != null && compare(row[column], value) > 0);
  }
  gte(column: string, value: unknown): this {
    return this.where(value, (row) => row[column] != null && compare(row[column], value) >= 0);
  }
  lt(column: string, value: unknown): this {
    return this.where(value, (row) => row[column] != null && compare(row[column], value) < 0);
  }
  lte(column: string, value: unknown): this {
    return this.where(value, (row) => row[column] != null && compare(row[column], value) <= 0);
  }
  is(column: string, value: null | boolean): this {
    return this.where(value, (row) => (value === null ? row[column] == null : row[column] === value));
  }
  in(column: string, values: readonly unknown[]): this {
    const set = new Set(values.map(String));
    return this.where(values, (row) => row[column] != null && set.has(String(row[column])));
  }
  not(column: string, operator: string, value: unknown): this {
    if (operator === "is" && value === null) return this.where("null", (row) => row[column] != null);
    throw new Error(`test-postgrest: not(${operator}) אינו נתמך`);
  }
  like(column: string, pattern: string): this {
    const re = likeToRegExp(pattern, "");
    return this.where(pattern, (row) => typeof row[column] === "string" && re.test(row[column] as string));
  }
  ilike(column: string, pattern: string): this {
    const re = likeToRegExp(pattern, "i");
    return this.where(pattern, (row) => typeof row[column] === "string" && re.test(row[column] as string));
  }
  order(column: string, options?: { ascending?: boolean }): this {
    this.orders.push({ column, ascending: options?.ascending !== false });
    return this;
  }
  range(from: number, to: number): this {
    this.window = { from, to };
    return this;
  }
  limit(count: number): this {
    this.max = count;
    return this;
  }
  maybeSingle(): this {
    this.one = true;
    return this;
  }
  returns(): this {
    return this;
  }
  overrideTypes(): this {
    return this;
  }

  private run(): Result {
    this.requests.push(this.name);
    if (this.rows === undefined) return { data: null, error: { message: `relation "${this.name}" does not exist` }, count: null };
    if (this.filterChars > this.options.maxFilterChars) {
      return { data: null, error: { message: "URI too long" }, count: null };
    }
    const matched = this.rows.filter((row) => this.filters.every((test) => test(row)));
    const count = this.wantCount ? matched.length : null;
    if (this.head) return { data: null, error: null, count };

    const sorted = [...matched].sort((a, b) => {
      for (const { column, ascending } of this.orders) {
        const diff = compare(a[column], b[column]);
        if (diff !== 0) return ascending ? diff : -diff;
      }
      return 0;
    });
    let from = 0;
    let size = this.options.maxRows;
    if (this.window) {
      from = this.window.from;
      size = Math.min(size, this.window.to - this.window.from + 1);
      // PostgREST דוחה היסט שמעבר לסוף רק כשהתבקשה ספירה; בלי ספירה חוזר דף ריק.
      if (count !== null && from > count) {
        return { data: null, error: { message: "Requested range not satisfiable" }, count };
      }
    }
    if (this.max !== null) size = Math.min(size, this.max);
    const data = sorted.slice(from, from + size);

    if (this.one) {
      if (data.length > 1) return { data: null, error: { message: "JSON object requested, multiple rows returned" }, count };
      return { data: data[0] ?? null, error: null, count };
    }
    return { data, error: null, count };
  }

  then<A = Result, B = never>(
    onfulfilled?: ((value: Result) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(onfulfilled, onrejected);
  }
}

/** `tables`: שורות לכל "schema.table". טבלה שלא הוגדרה מחזירה שגיאה, כדי שבדיקה לא תעבור בטעות על ריק. */
export function fakeSupabase(tables: Record<string, readonly FakeRow[]>, options: FakeOptions = {}): FakeDb {
  const settings = { maxRows: options.maxRows ?? 1000, maxFilterChars: options.maxFilterChars ?? 6000 };
  const requests: string[] = [];
  const client = {
    schema(schema: string) {
      return {
        from(table: string) {
          const name = `${schema}.${table}`;
          return new Query(name, tables[name], settings, requests);
        },
      };
    },
  };
  return { client, requests };
}
