-- 0013 · mart: טבלאות הסיכום שהמסכים קוראים
--
-- טבלאות רגילות, לא materialized views. הנימוק: על materialized view אי אפשר
-- להפעיל RLS, והמסכים קוראים את mart ישירות בהרשאות המשתמש (מנהל רואה רק את
-- הסניף שלו). טבלה רגילה מקבלת RLS, אינדקסים, וריענון בטרנזקציה אחת.
-- הכותב היחיד: mart.refresh_all() (קובץ 0014). הכול מחושב מ-core בלבד, ולכן אפשר
-- למחוק ולחשב מחדש בכל רגע. סיכומים שתלויים בקלט משתמש (יתרת ספק, מצב התראת
-- קליטה) הם views חיים בסכמה app (קובץ 0015), כדי שלא יתיישנו בין ריענון לריענון.

-- ───────────────────────── מכירות ─────────────────────────
create table mart.sales_daily_store (
  sale_date      date not null,
  store_id       integer not null references core.stores(id),
  qty            numeric(14,3) not null,
  revenue        numeric(14,2) not null,
  revenue_costed numeric(14,2) not null,    -- החלק מהמחזור שיש לו עלות ידועה
  gross_profit   numeric(14,2),             -- על החלק שיש לו עלות. NULL כשאין עלות לאף שורה
  primary key (sale_date, store_id)
);
create index sales_daily_store_store_idx on mart.sales_daily_store (store_id, sale_date desc);
alter table mart.sales_daily_store enable row level security;

create table mart.sales_daily_network (
  sale_date     date primary key,
  qty           numeric(14,3),
  revenue       numeric(14,2) not null,
  gross_profit  numeric(14,2),              -- NULL = אין רווח ידוע ליום הזה. לא מציגים 0
  profit_source text check (profit_source in ('reported', 'costed')),  -- reported = דוח קומקס. costed = מחושב מעלות
  cost_coverage numeric(5,4),               -- איזה חלק מהמחזור מכוסה בעלות (1 = הכול)
  constraint sales_daily_network_profit_has_source check ((gross_profit is null) = (profit_source is null))
);
alter table mart.sales_daily_network enable row level security;

create table mart.sales_monthly_store (
  month           date not null,
  store_id        integer not null references core.stores(id),
  qty             numeric(14,3) not null,
  revenue         numeric(14,2) not null,
  revenue_costed  numeric(14,2) not null,
  gross_profit    numeric(14,2),
  days_with_sales integer not null,
  last_sale_date  date not null,
  primary key (month, store_id)
);
create index sales_monthly_store_store_idx on mart.sales_monthly_store (store_id, month desc);
alter table mart.sales_monthly_store enable row level security;

create table mart.sales_monthly_network (
  month            date primary key,
  qty              numeric(14,3),
  revenue          numeric(14,2) not null,
  gross_profit     numeric(14,2),
  revenue_with_profit numeric(14,2) not null,   -- המחזור של הימים שיש להם רווח ידוע
  days_with_data   integer not null,
  days_with_profit integer not null,
  last_data_date   date not null                -- בסיס הצפי לסוף החודש (ימי לוח)
);
alter table mart.sales_monthly_network enable row level security;

-- מכירות לפי סוכן, מתוך מסמכי הקופה. כולל החזרות (סימן שלילי).
create table mart.agent_sales_daily (
  sale_date   date not null,
  employee_id integer not null references core.employees(id),
  store_id    integer not null references core.stores(id),
  qty         numeric(14,3) not null,
  revenue     numeric(14,2) not null,
  docs        integer not null,
  primary key (sale_date, employee_id, store_id)
);
create index agent_sales_daily_employee_idx on mart.agent_sales_daily (employee_id, sale_date desc);
create index agent_sales_daily_store_idx on mart.agent_sales_daily (store_id, sale_date desc);
alter table mart.agent_sales_daily enable row level security;

create table mart.agent_sales_monthly (
  month          date not null,
  employee_id    integer not null references core.employees(id),
  store_id       integer not null references core.stores(id),
  qty            numeric(14,3) not null,
  revenue        numeric(14,2) not null,
  docs           integer not null,
  days_with_sales integer not null,
  primary key (month, employee_id, store_id)
);
create index agent_sales_monthly_employee_idx on mart.agent_sales_monthly (employee_id, month desc);
create index agent_sales_monthly_store_idx on mart.agent_sales_monthly (store_id, month desc);
alter table mart.agent_sales_monthly enable row level security;

-- ───────────────────────── מלאי, לפי פריט ─────────────────────────
-- שורה לכל פריט × מחסן שיש לו מלאי או מכירה ב-150 הימים האחרונים. מזין את מנתח המחסנים.
create table mart.product_store_stats (
  product_id     integer not null references core.products(id),
  store_id       integer not null references core.stores(id),
  stock_qty      numeric(14,3) not null default 0,
  stock_value    numeric(14,2),
  sold_last_day  numeric(14,3) not null default 0,   -- ביום הנתונים האחרון
  sold_7d        numeric(14,3) not null default 0,
  sold_30d       numeric(14,3) not null default 0,
  sold_90d       numeric(14,3) not null default 0,
  sold_150d      numeric(14,3) not null default 0,
  last_sale_date date,
  primary key (product_id, store_id)
);
create index product_store_stats_store_idx on mart.product_store_stats (store_id);
alter table mart.product_store_stats enable row level security;

-- שורה לכל פריט, ברמת הרשת. מזין את הרכש.
create table mart.product_stats (
  product_id         integer primary key references core.products(id),
  stock_qty          numeric(14,3) not null default 0,   -- רק מחסנים שנספרים במלאי
  stock_qty_all      numeric(14,3) not null default 0,   -- כל המחסנים
  stock_value        numeric(14,2),
  sold_30d           numeric(14,3) not null default 0,
  sold_60d           numeric(14,3) not null default 0,
  sold_90d           numeric(14,3) not null default 0,
  sold_ytd           numeric(14,3) not null default 0,
  revenue_90d        numeric(14,2) not null default 0,
  last_sale_date     date,
  first_receipt_date date,
  last_receipt_date  date,
  last_unit_cost     numeric(14,4),
  last_supplier_id   integer references core.suppliers(id)
);
create index product_stats_supplier_idx on mart.product_stats (last_supplier_id);
create index product_stats_last_sale_idx on mart.product_stats (last_sale_date);
alter table mart.product_stats enable row level security;

-- ───────────────────────── קליטות ─────────────────────────
-- מצב כל שורת קליטה: כמה נכנס, כמה נמכר לפי FIFO ברמת הרשת, כמה נשאר.
-- התאריך האחרון להחזרה וההתראה תלויים בהגדרות ובחריגות, ולכן מחושבים ב-app.receipt_alerts.
create table mart.receipt_line_status (
  receipt_line_id bigint primary key references core.receipt_lines(id) on delete cascade,
  receipt_id      bigint not null,
  doc_number      text,
  supplier_id     integer not null references core.suppliers(id),
  store_id        integer not null references core.stores(id),
  product_id      integer not null references core.products(id),
  received_on     date not null,
  unit_cost       numeric(14,4) not null,
  qty_received    numeric(14,3) not null,
  qty_sold        numeric(14,3) not null check (qty_sold >= 0),
  qty_remaining   numeric(14,3) not null check (qty_remaining >= 0),
  remaining_value numeric(14,2) not null,
  last_sale_date  date,                     -- המכירה האחרונה של הפריט ברשת
  as_of_date      date not null,            -- עד איזה יום מכירות החישוב כולל
  constraint receipt_line_status_adds_up check (qty_sold + qty_remaining = qty_received)
);
create index receipt_line_status_received_idx on mart.receipt_line_status (received_on desc);
create index receipt_line_status_open_idx on mart.receipt_line_status (received_on) where qty_remaining > 0;
create index receipt_line_status_supplier_idx on mart.receipt_line_status (supplier_id, received_on desc);
create index receipt_line_status_receipt_idx on mart.receipt_line_status (receipt_id);
create index receipt_line_status_product_idx on mart.receipt_line_status (product_id);
alter table mart.receipt_line_status enable row level security;

-- ───────────────────────── ספקים ─────────────────────────
create table mart.supplier_purchases_monthly (
  supplier_id    integer not null references core.suppliers(id),
  month          date not null,
  receipts_total numeric(14,2) not null default 0,   -- סך תעודות הכניסה
  returns_total  numeric(14,2) not null default 0,   -- סך ההחזרות לספק (חיובי)
  receipts_count integer not null default 0,
  primary key (supplier_id, month)
);
create index supplier_purchases_monthly_month_idx on mart.supplier_purchases_monthly (month desc);
alter table mart.supplier_purchases_monthly enable row level security;

-- ───────────────────────── "הנתונים מעודכנים עד" ─────────────────────────
-- שורה אחת. כל מסך מציג ממנה את התאריך האחרון שנקלט בהצלחה.
create table mart.data_status (
  id                  boolean primary key default true check (id),
  last_run_at         timestamptz,
  last_run_status     text,
  last_success_at     timestamptz,
  sales_through       date,
  agent_sales_through date,
  stock_through       date,
  receipts_through    date,
  unclassified_stores integer not null default 0,   -- מחסנים שהגיעו מקומקס ועוד לא סווגו
  refreshed_at        timestamptz not null default now()
);
alter table mart.data_status enable row level security;
