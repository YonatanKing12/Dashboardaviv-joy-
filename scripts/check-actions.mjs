#!/usr/bin/env node
/**
 * בדיקה: כל פעולת שרת מתחילה בשומר הרשאה (ARCHITECTURE סעיף 5.3, שכבה 2).
 *
 * עובר על כל קובץ actions.ts תחת src ונכשל אם פונקציה מיוצאת לא מתחילה
 * ב-`await requireUser(...)`, `await requireRole(...)` או `await requireModule(...)`
 * כפקודה הראשונה בגוף שלה. בקובץ של קביעת הסיסמה בלבד (LINK_SESSION_FILES) מתקבל גם
 * `await requireLinkSession(...)` (src/lib/auth/guards.ts); בכל קובץ אחר הוא אינו שומר. "הראשונה" ולא "איפשהו": כך אי אפשר לקרוא קלט,
 * לגשת למסד או לצאת מוקדם לפני שהמשתמש נבדק.
 *
 * רץ כחלק מ-`npm run lint`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const GUARDS = ["requireUser", "requireRole", "requireModule"];

/**
 * requireLinkSession אינו בודק תפקיד ואינו דורש שורה ב-app_users: הוא מעביר כל מי שנכנס
 * מקישור באימייל בחצי השעה האחרונה, גם מוזמן שעוד לא אושר, וגם בעלים לפני אימות דו-שלבי.
 * לכן הוא מתקבל כשומר רק בקובץ של קביעת הסיסמה. פעולה אחרת שמתחילה בו נכשלת בבדיקה.
 */
export const LINK_SESSION_GUARD = "requireLinkSession";
export const LINK_SESSION_FILES = new Set(["src/app/(auth)/set-password/actions.ts"]);

function guardsFor(fileName) {
  return LINK_SESSION_FILES.has(fileName) ? [...GUARDS, LINK_SESSION_GUARD] : GUARDS;
}

/**
 * קבצים שפטורים מהבדיקה, עם הסיבה. הרשימה צריכה להישאר באורך אחד.
 */
export const EXEMPT = new Map([
  ["src/app/(auth)/login/actions.ts", "כניסה והתנתקות: רצות בהגדרה בלי משתמש מחובר"],
]);

function isGuardCall(node, guards) {
  let expr = node;
  while (expr && (ts.isAwaitExpression(expr) || ts.isParenthesizedExpression(expr))) expr = expr.expression;
  return (
    !!expr && ts.isCallExpression(expr) && ts.isIdentifier(expr.expression) && guards.includes(expr.expression.text)
  );
}

function startsWithGuard(body, guards) {
  if (!body || !ts.isBlock(body)) return false;
  const first = body.statements[0];
  if (!first) return false;
  // await requireRole("owner");
  if (ts.isExpressionStatement(first)) {
    return ts.isAwaitExpression(first.expression) && isGuardCall(first.expression, guards);
  }
  // const user = await requireRole("owner");
  if (ts.isVariableStatement(first)) {
    const declarations = first.declarationList.declarations;
    const init = declarations.length === 1 ? declarations[0].initializer : undefined;
    return !!init && ts.isAwaitExpression(init) && isGuardCall(init, guards);
  }
  return false;
}

function hasExportModifier(node) {
  return !!ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

function isFunctionLike(node) {
  return !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));
}

/**
 * @param {string} source תוכן הקובץ
 * @param {string} fileName לשימוש בהודעות
 * @returns {string[]} רשימת הבעיות; ריקה כשהקובץ תקין
 */
export function checkActionsSource(source, fileName = "actions.ts") {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const problems = [];
  const guards = guardsFor(fileName);
  const fail = (name) => problems.push(`${fileName}: הפעולה "${name}" לא מתחילה ב-${guards.join(" / ")}`);

  /** פונקציות מקומיות לפי שם, כדי לבדוק גם `export { name }`. */
  const local = new Map();

  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement)) {
      const name = statement.name?.text ?? "default";
      local.set(name, statement.body);
      if (hasExportModifier(statement) && !startsWithGuard(statement.body, guards)) fail(name);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name)) continue;
        const name = declaration.name.text;
        if (isFunctionLike(declaration.initializer)) {
          local.set(name, declaration.initializer.body);
          if (hasExportModifier(statement) && !startsWithGuard(declaration.initializer.body, guards)) fail(name);
        } else if (hasExportModifier(statement)) {
          // קובץ "use server" רשאי לייצא רק פונקציות; כל דבר אחר הוא דרך לעקוף את הבדיקה.
          problems.push(`${fileName}: הייצוא "${name}" אינו פונקציה שנכתבה כאן. actions.ts מייצא רק פעולות.`);
        }
      }
    } else if (ts.isExportAssignment(statement)) {
      if (!isFunctionLike(statement.expression) || !startsWithGuard(statement.expression.body, guards)) fail("default");
    } else if (ts.isExportDeclaration(statement) && !statement.isTypeOnly) {
      if (statement.moduleSpecifier) {
        problems.push(`${fileName}: ייצוא מחדש מקובץ אחר (export ... from) אסור ב-actions.ts`);
      } else if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          if (element.isTypeOnly) continue;
          const localName = (element.propertyName ?? element.name).text;
          if (!local.has(localName) || !startsWithGuard(local.get(localName), guards)) fail(element.name.text);
        }
      }
    }
  }
  return problems;
}

function findActionFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...findActionFiles(full));
    else if (entry.name === "actions.ts" || entry.name === "actions.tsx") found.push(full);
  }
  return found;
}

export function checkRepo(root) {
  const problems = [];
  const files = findActionFiles(join(root, "src"));
  let checked = 0;
  for (const file of files) {
    const rel = relative(root, file).split(sep).join("/");
    if (EXEMPT.has(rel)) continue;
    checked += 1;
    problems.push(...checkActionsSource(readFileSync(file, "utf8"), rel));
  }
  return { problems, checked, exempt: files.length - checked };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(fileURLToPath(import.meta.url), "..", "..");
  const { problems, checked, exempt } = checkRepo(root);
  if (problems.length > 0) {
    console.error("פעולות שרת בלי שומר הרשאה:\n" + problems.map((p) => `  ✗ ${p}`).join("\n"));
    console.error("\nכל פעולה ב-actions.ts מתחילה ב: const user = await requireModule(\"...\");");
    process.exit(1);
  }
  console.log(`check-actions: ${checked} קובצי actions.ts תקינים (${exempt} פטורים).`);
}
