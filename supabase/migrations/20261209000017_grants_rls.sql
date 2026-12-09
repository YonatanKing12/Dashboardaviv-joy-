-- 0017 · הרשאות ומדיניות RLS
--
-- כל ההרשאות במקום אחד, כדי שאפשר יהיה לקרוא אותן מול טבלת התפקידים
-- (ARCHITECTURE §5.2). ברירת המחדל: RLS מופעל על כל טבלה (בקובץ שיצר אותה)
-- ואין שום מדיניות, כלומר אין גישה. כאן נפתח רק מה שצריך.
--
-- שלוש שכבות, מהחיצונית פנימה:
--   1. חשיפה ל-API: רק app ו-mart. raw ו-core אינם נגישים דרך PostgREST בכלל.
--   2. GRANT: anon לא מקבל דבר. authenticated מקבל רק את הפעולות שיש להן מדיניות.
--   3. RLS: לפי תפקיד, סניף ועובד, מתוך app.app_users.
--
-- קיצורים במדיניות (כולם עטופים ב-select כדי שיחושבו פעם אחת לשאילתה):
--   (select app.is_owner())                 בעלים
--   (select app.has_role('owner','buyer'))  אחד מהתפקידים
--   (select app.current_store_id())         הסניף של המשתמש
--   (select app.current_employee_id())      רשומת העובד של המשתמש

-- ═════════════════════════ תפקיד השירות ═════════════════════════
-- הצינור והמשימות המתוזמנות. עוקף RLS, אבל עדיין צריך GRANT על סכמות שאינן public.
grant usage on schema raw, core, mart, app to service_role;
grant all on all tables in schema raw, core, mart, app to service_role;
grant all on all sequences in schema raw, core, mart, app to service_role;
alter default privileges in schema raw, core, mart, app grant all on tables to service_role;
alter default privileges in schema raw, core, mart, app grant all on sequences to service_role;
-- היומן: גם תפקיד השירות רק מוסיף.
revoke update, delete, truncate on app.audit_log from service_role;

-- ═════════════════════════ פונקציות ═════════════════════════
-- Postgres נותן EXECUTE ל-PUBLIC כברירת מחדל. מבטלים, ונותנים במפורש.
revoke execute on all functions in schema raw, core, mart, app from public, anon, authenticated;
grant execute on all functions in schema raw, core, mart, app to service_role;

grant execute on function
  app.today(),
  app.session_is_trusted(app.user_role),
  app.current_user_role(),
  app.current_store_id(),
  app.current_employee_id(),
  app.has_role(app.user_role[]),
  app.is_owner(),
  app.setting_number(text),
  app.write_audit(text, text, text, text, jsonb),
  app.replace_imported_checks(text, text, jsonb),
  app.set_store_config(integer, text, boolean, boolean, integer, text, integer, boolean),
  app.save_employee(integer, text, text, integer, boolean, date, date)
to authenticated;

-- ═════════════════════════ סכמות ═════════════════════════
grant usage on schema app, mart to authenticated;
-- core: שימוש בלבד, כדי שה-views של mart (security_invoker) יוכלו לקרוא ישויות אב.
-- הסכמה אינה חשופה ל-API, ועל טבלאות העובדות אין GRANT בכלל.
grant usage on schema core to authenticated;

-- ═════════════════════════ core: קריאת ישויות אב ═════════════════════════
grant select on core.stores, core.departments, core.product_groups, core.products,
                core.suppliers, core.product_suppliers, core.employees
  to authenticated;

create policy stores_read on core.stores for select to authenticated
  using ((select app.current_user_role()) is not null);
create policy departments_read on core.departments for select to authenticated
  using ((select app.current_user_role()) is not null);
create policy product_groups_read on core.product_groups for select to authenticated
  using ((select app.current_user_role()) is not null);
create policy products_read on core.products for select to authenticated
  using ((select app.current_user_role()) is not null);
create policy suppliers_read on core.suppliers for select to authenticated
  using ((select app.has_role('owner', 'buyer')));
create policy product_suppliers_read on core.product_suppliers for select to authenticated
  using ((select app.has_role('owner', 'buyer')));
-- עובדים: בעלים רואה את כולם, מנהל את עובדי הסניף שלו, וכל אחד את עצמו.
create policy employees_read on core.employees for select to authenticated
  using (
    (select app.is_owner())
    or ((select app.has_role('manager')) and store_id = (select app.current_store_id()))
    or id = (select app.current_employee_id())
  );

-- ═════════════════════════ mart: קריאה בלבד ═════════════════════════
grant select on all tables in schema mart to authenticated;   -- כולל ה-views

-- מכירות לפי מחסן: בעלים הכול, מנהל את הסניף שלו.
create policy sales_daily_store_read on mart.sales_daily_store for select to authenticated
  using ((select app.is_owner())
         or ((select app.has_role('manager')) and store_id = (select app.current_store_id())));
create policy sales_monthly_store_read on mart.sales_monthly_store for select to authenticated
  using ((select app.is_owner())
         or ((select app.has_role('manager')) and store_id = (select app.current_store_id())));
-- סיכומי הרשת כוללים את רווח העסק: בעלים בלבד.
create policy sales_daily_network_read on mart.sales_daily_network for select to authenticated
  using ((select app.is_owner()));
create policy sales_monthly_network_read on mart.sales_monthly_network for select to authenticated
  using ((select app.is_owner()));
-- מכירות סוכן: בעלים, מנהל הסניף, והסוכן עצמו.
create policy agent_sales_daily_read on mart.agent_sales_daily for select to authenticated
  using ((select app.is_owner())
         or ((select app.has_role('manager')) and store_id = (select app.current_store_id()))
         or employee_id = (select app.current_employee_id()));
create policy agent_sales_monthly_read on mart.agent_sales_monthly for select to authenticated
  using ((select app.is_owner())
         or ((select app.has_role('manager')) and store_id = (select app.current_store_id()))
         or employee_id = (select app.current_employee_id()));
-- מלאי ונתוני פריט: בעלים וקניין; מנהל רואה את המלאי של הסניף שלו.
create policy product_store_stats_read on mart.product_store_stats for select to authenticated
  using ((select app.has_role('owner', 'buyer'))
         or ((select app.has_role('manager')) and store_id = (select app.current_store_id())));
create policy product_stats_read on mart.product_stats for select to authenticated
  using ((select app.has_role('owner', 'buyer')));
create policy receipt_line_status_read on mart.receipt_line_status for select to authenticated
  using ((select app.has_role('owner', 'buyer')));
create policy supplier_purchases_monthly_read on mart.supplier_purchases_monthly for select to authenticated
  using ((select app.has_role('owner', 'buyer')));
create policy data_status_read on mart.data_status for select to authenticated
  using ((select app.current_user_role()) is not null);

-- ═════════════════════════ app: משתמשים, יומן, הגדרות ═════════════════════════
grant select, insert, update, delete on app.app_users to authenticated;
create policy app_users_read on app.app_users for select to authenticated
  using ((select app.is_owner()) or user_id = (select auth.uid()));
create policy app_users_insert on app.app_users for insert to authenticated
  with check ((select app.is_owner()));
create policy app_users_update on app.app_users for update to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy app_users_delete on app.app_users for delete to authenticated
  using ((select app.is_owner()));

grant select on app.user_directory to authenticated;

-- יומן: קריאה לבעלים בלבד. אין מדיניות הוספה (הכתיבה דרך פונקציות), ואין עדכון או מחיקה.
grant select on app.audit_log to authenticated;
create policy audit_log_read on app.audit_log for select to authenticated
  using ((select app.is_owner()));

grant select, insert, update, delete on app.settings to authenticated;
create policy settings_read on app.settings for select to authenticated
  using ((select app.is_owner()) or (select app.current_user_role()) = any (read_roles));
create policy settings_insert on app.settings for insert to authenticated
  with check ((select app.is_owner()));
create policy settings_update on app.settings for update to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy settings_delete on app.settings for delete to authenticated
  using ((select app.is_owner()));

-- ═════════════════════════ app: כספים (בעלים בלבד) ═════════════════════════
grant select, insert, update, delete
  on app.supplier_settings, app.check_import_batches, app.checks,
     app.supplier_invoices, app.supplier_ledger_entries
  to authenticated;
grant select on app.checks_effective, app.supplier_ledger, app.supplier_balance_components to authenticated;

create policy supplier_settings_owner on app.supplier_settings for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy check_import_batches_owner on app.check_import_batches for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy checks_owner on app.checks for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy supplier_invoices_owner on app.supplier_invoices for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy supplier_ledger_entries_owner on app.supplier_ledger_entries for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));

-- ═════════════════════════ app: שכר ═════════════════════════
grant select, insert, update, delete
  on app.payroll_periods, app.payroll_period_rates, app.payroll_metric_defs, app.bonus_categories,
     app.bonus_rules, app.bonus_rule_tiers, app.employee_period_metrics, app.store_period_metrics,
     app.daily_targets, app.employee_pay, app.payroll_adjustments
  to authenticated;
grant select, insert on app.payroll_results to authenticated;   -- אין עדכון ואין מחיקה

-- תקופות: בעלים הכול; מנהל וסוכן קוראים תקופות שאינן טיוטה.
create policy payroll_periods_owner on app.payroll_periods for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy payroll_periods_read on app.payroll_periods for select to authenticated
  using ((select app.has_role('manager', 'agent')) and status <> 'draft');

-- תעריפים: כל אחד רואה רק את שורת סוג השכר שלו.
create policy payroll_period_rates_owner on app.payroll_period_rates for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy payroll_period_rates_read on app.payroll_period_rates for select to authenticated
  using ((pay_scope = 'agent' and (select app.has_role('agent')))
         or (pay_scope = 'manager' and (select app.has_role('manager'))));

create policy payroll_metric_defs_owner on app.payroll_metric_defs for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy payroll_metric_defs_read on app.payroll_metric_defs for select to authenticated
  using ((select app.current_user_role()) is not null);

create policy bonus_categories_owner on app.bonus_categories for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy bonus_categories_read on app.bonus_categories for select to authenticated
  using ((select app.has_role('manager', 'agent')));

-- כללי בונוס: כללי הסוכנים גלויים לסוכנים ולמנהלים (אלה היעדים שלהם).
-- כללי מנהל גלויים רק למנהל של אותו סניף.
create policy bonus_rules_owner on app.bonus_rules for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy bonus_rules_read on app.bonus_rules for select to authenticated
  using ((pay_scope = 'agent' and (select app.has_role('manager', 'agent')))
         or (pay_scope = 'manager' and (select app.has_role('manager'))
             and store_id = (select app.current_store_id())));
-- מדרגה נראית למי שרואה את הכלל שלה (ה-RLS של bonus_rules חל בתוך התת-שאילתה).
create policy bonus_rule_tiers_owner on app.bonus_rule_tiers for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy bonus_rule_tiers_read on app.bonus_rule_tiers for select to authenticated
  using (exists (select 1 from app.bonus_rules r where r.id = rule_id));

-- מדדי עובד (כוללים שעות): העובד עצמו והבעלים. מנהל אינו רואה מדדי שכר של אחרים.
create policy employee_period_metrics_owner on app.employee_period_metrics for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy employee_period_metrics_self on app.employee_period_metrics for select to authenticated
  using (employee_id = (select app.current_employee_id()));

create policy store_period_metrics_owner on app.store_period_metrics for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy store_period_metrics_manager on app.store_period_metrics for select to authenticated
  using ((select app.has_role('manager')) and store_id = (select app.current_store_id()));

-- יעדים יומיים: המנהל כותב לסניף שלו. סוכן רואה את יעדי הסניף ואת היעדים שלו.
create policy daily_targets_owner on app.daily_targets for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy daily_targets_manager on app.daily_targets for all to authenticated
  using ((select app.has_role('manager')) and store_id = (select app.current_store_id()))
  with check ((select app.has_role('manager')) and store_id = (select app.current_store_id()));
create policy daily_targets_agent on app.daily_targets for select to authenticated
  using ((select app.has_role('agent')) and store_id = (select app.current_store_id())
         and (employee_id is null or employee_id = (select app.current_employee_id())));

-- תעריף אישי, התאמות ותוצאות: העובד עצמו והבעלים בלבד.
create policy employee_pay_owner on app.employee_pay for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy employee_pay_self on app.employee_pay for select to authenticated
  using (employee_id = (select app.current_employee_id()));

create policy payroll_adjustments_owner on app.payroll_adjustments for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy payroll_adjustments_self on app.payroll_adjustments for select to authenticated
  using (employee_id = (select app.current_employee_id()));

create policy payroll_results_owner_read on app.payroll_results for select to authenticated
  using ((select app.is_owner()));
create policy payroll_results_owner_insert on app.payroll_results for insert to authenticated
  with check ((select app.is_owner()));
create policy payroll_results_self on app.payroll_results for select to authenticated
  using (employee_id = (select app.current_employee_id()));

-- ═════════════════════════ app: סלקום ═════════════════════════
grant select, insert, update, delete
  on app.cellcom_models, app.cellcom_model_aliases, app.cellcom_sales, app.cellcom_commission_rates,
     app.cellcom_stock_snapshots, app.cellcom_stock_items
  to authenticated;
grant select on app.cellcom_sales_daily, app.cellcom_monthly to authenticated;

create policy cellcom_models_owner on app.cellcom_models for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy cellcom_models_read on app.cellcom_models for select to authenticated
  using ((select app.has_role('manager', 'agent')));
create policy cellcom_model_aliases_owner on app.cellcom_model_aliases for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy cellcom_model_aliases_read on app.cellcom_model_aliases for select to authenticated
  using ((select app.has_role('manager', 'agent')));

-- מכירות: בעלים הכול. מנהל קורא, מוסיף ומתקן בסניף שלו. סוכן מוסיף וקורא רק את שלו.
-- מחיקה לבעלים בלבד; ביטול מכירה הוא שינוי סטטוס ל-void.
create policy cellcom_sales_owner on app.cellcom_sales for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy cellcom_sales_manager_read on app.cellcom_sales for select to authenticated
  using ((select app.has_role('manager')) and store_id = (select app.current_store_id()));
create policy cellcom_sales_manager_insert on app.cellcom_sales for insert to authenticated
  with check ((select app.has_role('manager')) and store_id = (select app.current_store_id()));
create policy cellcom_sales_manager_update on app.cellcom_sales for update to authenticated
  using ((select app.has_role('manager')) and store_id = (select app.current_store_id()))
  with check ((select app.has_role('manager')) and store_id = (select app.current_store_id()));
create policy cellcom_sales_agent_read on app.cellcom_sales for select to authenticated
  using ((select app.has_role('agent')) and employee_id = (select app.current_employee_id()));
create policy cellcom_sales_agent_insert on app.cellcom_sales for insert to authenticated
  with check ((select app.has_role('agent'))
              and employee_id = (select app.current_employee_id())
              and store_id = (select app.current_store_id())
              and status = 'active');

-- העמלה היא רווח העסק: בעלים בלבד.
create policy cellcom_commission_rates_owner on app.cellcom_commission_rates for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));

create policy cellcom_stock_snapshots_owner on app.cellcom_stock_snapshots for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy cellcom_stock_snapshots_manager on app.cellcom_stock_snapshots for select to authenticated
  using ((select app.has_role('manager')));
create policy cellcom_stock_items_owner on app.cellcom_stock_items for all to authenticated
  using ((select app.is_owner())) with check ((select app.is_owner()));
create policy cellcom_stock_items_manager on app.cellcom_stock_items for select to authenticated
  using ((select app.has_role('manager')) and store_id = (select app.current_store_id()));

-- ═════════════════════════ app: מחסנים ═════════════════════════
grant select, insert, update, delete
  on app.store_minmax_defaults, app.item_minmax, app.transfer_reports, app.transfer_report_lines
  to authenticated;

create policy store_minmax_defaults_write on app.store_minmax_defaults for all to authenticated
  using ((select app.has_role('owner', 'buyer'))) with check ((select app.has_role('owner', 'buyer')));
create policy store_minmax_defaults_manager on app.store_minmax_defaults for select to authenticated
  using ((select app.has_role('manager')) and store_id = (select app.current_store_id()));
create policy item_minmax_write on app.item_minmax for all to authenticated
  using ((select app.has_role('owner', 'buyer'))) with check ((select app.has_role('owner', 'buyer')));
create policy item_minmax_manager on app.item_minmax for select to authenticated
  using ((select app.has_role('manager')) and store_id = (select app.current_store_id()));

create policy transfer_reports_write on app.transfer_reports for all to authenticated
  using ((select app.has_role('owner', 'buyer'))) with check ((select app.has_role('owner', 'buyer')));
create policy transfer_reports_manager on app.transfer_reports for select to authenticated
  using ((select app.has_role('manager')));
create policy transfer_report_lines_write on app.transfer_report_lines for all to authenticated
  using ((select app.has_role('owner', 'buyer'))) with check ((select app.has_role('owner', 'buyer')));
-- מנהל רואה רק שורות שהסניף שלו שולח או מקבל.
create policy transfer_report_lines_manager on app.transfer_report_lines for select to authenticated
  using ((select app.has_role('manager'))
         and (select app.current_store_id()) in (from_store_id, to_store_id));

-- ═════════════════════════ app: רכש (בעלים וקניין) ═════════════════════════
grant select, insert, update, delete
  on app.product_settings, app.supplier_offers, app.purchase_orders, app.purchase_order_lines
  to authenticated;

create policy product_settings_write on app.product_settings for all to authenticated
  using ((select app.has_role('owner', 'buyer'))) with check ((select app.has_role('owner', 'buyer')));
create policy supplier_offers_write on app.supplier_offers for all to authenticated
  using ((select app.has_role('owner', 'buyer'))) with check ((select app.has_role('owner', 'buyer')));
create policy purchase_orders_write on app.purchase_orders for all to authenticated
  using ((select app.has_role('owner', 'buyer'))) with check ((select app.has_role('owner', 'buyer')));
create policy purchase_order_lines_write on app.purchase_order_lines for all to authenticated
  using ((select app.has_role('owner', 'buyer'))) with check ((select app.has_role('owner', 'buyer')));

-- ═════════════════════════ app: קליטות (בעלים וקניין) ═════════════════════════
-- החלטה לא נמחקת: מבטלים אותה (execution = canceled) ורושמים חדשה. מחיקה לבעלים בלבד.
grant select, insert, update, delete on app.receipt_overrides, app.receipt_decisions to authenticated;
grant select on app.receipt_alerts to authenticated;

create policy receipt_overrides_read on app.receipt_overrides for select to authenticated
  using ((select app.has_role('owner', 'buyer')));
create policy receipt_overrides_insert on app.receipt_overrides for insert to authenticated
  with check ((select app.has_role('owner', 'buyer')));
create policy receipt_overrides_update on app.receipt_overrides for update to authenticated
  using ((select app.has_role('owner', 'buyer'))) with check ((select app.has_role('owner', 'buyer')));
create policy receipt_overrides_delete on app.receipt_overrides for delete to authenticated
  using ((select app.is_owner()));

create policy receipt_decisions_read on app.receipt_decisions for select to authenticated
  using ((select app.has_role('owner', 'buyer')));
create policy receipt_decisions_insert on app.receipt_decisions for insert to authenticated
  with check ((select app.has_role('owner', 'buyer')));
create policy receipt_decisions_update on app.receipt_decisions for update to authenticated
  using ((select app.has_role('owner', 'buyer'))) with check ((select app.has_role('owner', 'buyer')));
create policy receipt_decisions_delete on app.receipt_decisions for delete to authenticated
  using ((select app.is_owner()));

-- רצפים של עמודות identity בטבלאות שמשתמשים מוסיפים אליהן.
grant usage on all sequences in schema app to authenticated;
