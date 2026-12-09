/**
 * מה שהפורטל של העובד מציג, נגזר מהפירוט ש-computePayroll החזיר.
 * אין כאן חישוב שכר: רק בחירה של מה להבליט. לכן הסכום בפורטל הוא תמיד
 * אותו סכום שבמסך הבעלים ובקובץ לרואה החשבון.
 */
import type { BonusComponent, PayrollBreakdown } from "./payroll";

export type GoalProgress = {
  component: BonusComponent;
  /** 0 עד 1: כמה מהדרך אל המדרגה הבאה (או 1 כשהמדרגה האחרונה הושגה). */
  progress: number;
  /** היעד שמולו נמדדת ההתקדמות: המדרגה הבאה, או האחרונה אם כולן הושגו. */
  target: number | null;
  done: boolean;
};

export type PortalSummary = {
  /** המספר הגדול: בונוס מיעדים ועוד בונוס ישיר, עד עכשיו. */
  earnedBonus: number;
  forecastBonus: number;
  goalsReached: number;
  goalsTotal: number;
  /** היעד הראשי: הקטגוריה הראשונה לפי סדר הכללים. */
  main: GoalProgress | null;
  goals: GoalProgress[];
  /** עד שלושה יעדים שהכי משתלם לסגור עכשיו, לפי הבונוס שיתווסף. */
  closest: GoalProgress[];
};

export function goalProgress(component: BonusComponent): GoalProgress {
  const last = component.tiers[component.tiers.length - 1] ?? null;
  if (component.value === null) {
    return { component, progress: 0, target: component.next?.threshold ?? component.tiers[0]?.threshold ?? null, done: false };
  }
  if (!component.next) {
    return { component, progress: last ? 1 : 0, target: last?.threshold ?? null, done: last !== null };
  }
  const progress = component.next.threshold > 0 ? component.value / component.next.threshold : 0;
  return { component, progress: Math.min(1, Math.max(0, progress)), target: component.next.threshold, done: false };
}

export function portalSummary(result: PayrollBreakdown): PortalSummary {
  const goals = result.components.filter((c) => c.tiers.length > 0).map(goalProgress);
  const closest = goals
    .filter((g) => g.component.next !== null && g.component.value !== null && g.component.next.extraBonus > 0)
    .sort((a, b) => (b.component.next?.extraBonus ?? 0) - (a.component.next?.extraBonus ?? 0))
    .slice(0, 3);
  return {
    earnedBonus: result.bonusTotal + result.directBonus,
    forecastBonus: result.forecast.bonusTotal + result.forecast.directBonus,
    goalsReached: goals.filter((g) => g.component.reached !== null && !g.component.blockedByGate).length,
    goalsTotal: goals.length,
    main: goals[0] ?? null,
    goals,
    closest,
  };
}
