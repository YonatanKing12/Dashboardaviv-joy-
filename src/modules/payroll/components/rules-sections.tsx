import { Section } from "@/ui";
import type { RulesScreen } from "../types";
import { CategoriesManager } from "./categories-manager";
import { RatesForm, RulesEditor } from "./rules-editor";

/**
 * גוף מסך הכללים של תקופה אחת: תעריפים וכללים לסוכנים ולמנהלים, וקטגוריות הבונוס.
 * העמוד האמיתי והתצוגה המקדימה מרכיבים את אותו רכיב.
 * כשעוד אין אף קטגוריה, הקטגוריות ראשונות: בלעדיהן אי אפשר להוסיף כלל.
 * הקטגוריות אינן שייכות לתקופה, ולכן אפשר לערוך אותן גם כשהתקופה שמוצגת סגורה.
 */
export function RulesSections({ screen, periodId, locked }: { screen: RulesScreen; periodId: number; locked: boolean }) {
  const categories = (
    <Section title="קטגוריות בונוס">
      <CategoriesManager categories={screen.categories} metrics={screen.metrics} rules={screen.rules} />
    </Section>
  );
  const categoriesFirst = screen.categories.length === 0;

  return (
    <>
      {categoriesFirst ? categories : null}
      <Section title="סוכנים">
        <RatesForm key={`agent-${periodId}`} periodId={periodId} payScope="agent" rates={screen.rates.agent} locked={locked} />
        <RulesEditor periodId={periodId} payScope="agent" rules={screen.rules} categories={screen.categories} stores={screen.stores} locked={locked} />
      </Section>
      <Section title="מנהלים">
        <RatesForm key={`manager-${periodId}`} periodId={periodId} payScope="manager" rates={screen.rates.manager} locked={locked} />
        <RulesEditor periodId={periodId} payScope="manager" rules={screen.rules} categories={screen.categories} stores={screen.stores} locked={locked} />
      </Section>
      {categoriesFirst ? null : categories}
    </>
  );
}
