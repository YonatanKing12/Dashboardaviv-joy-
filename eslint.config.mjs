import { readdirSync } from "node:fs";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const modules = readdirSync(new URL("./src/modules", import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const SERVICE_CLIENT = {
  group: ["@/lib/supabase/service", "**/lib/supabase/service"],
  message: "לקוח השירות עוקף RLS. מותר לייבא אותו רק מתוך src/app/api/cron.",
};

const DOMAIN_PURE = {
  group: ["react", "react-dom", "next", "next/*", "@supabase/*", "@/lib/supabase/*", "@/lib/auth", "@/lib/auth/*", "@/ui", "@/ui/*", "server-only"],
  message: "קובצי domain הם TypeScript טהור: בלי מסד, בלי React ובלי Next.",
};

const NO_DATABASE = {
  group: ["@supabase/*", "@/lib/supabase/*", "**/queries"],
  message: "רכיבים לא ניגשים למסד. הנתונים מגיעים מהעמוד, שקורא ל-queries.ts.",
};

const restrict = (...patterns) => ({ "no-restricted-imports": ["error", { patterns }] });

/**
 * כללי התלויות של ARCHITECTURE סעיף 4, לכל מודול.
 * ב-ESLint כלל מאוחר מחליף כלל מוקדם לאותו קובץ (לא מתמזג), ולכן כל בלוק מפרט את כל האיסורים שלו.
 */
const moduleRules = modules.flatMap((name) => {
  const otherModules = {
    group: modules.filter((other) => other !== name).map((other) => `@/modules/${other}/**`),
    message: "מודול לא מייבא ממודול אחר. מה שמשותף עובר ל-src/lib או ל-src/ui.",
  };
  return [
    { files: [`src/modules/${name}/**/*.{ts,tsx}`], rules: restrict(SERVICE_CLIENT, otherModules) },
    { files: [`src/modules/${name}/domain/**/*.ts`], rules: restrict(SERVICE_CLIENT, otherModules, DOMAIN_PURE) },
    { files: [`src/modules/${name}/components/**/*.{ts,tsx}`], rules: restrict(SERVICE_CLIENT, otherModules, NO_DATABASE) },
  ];
});

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "coverage/**", "next-env.d.ts", "supabase/**", "docs/**"]),

  // מפתח השירות: רק במשימות המתוזמנות.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/app/api/cron/**", "src/lib/supabase/service.ts"],
    rules: restrict(SERVICE_CLIENT),
  },

  ...moduleRules,

  // רכיבי הבסיס: בלי מסד.
  { files: ["src/ui/**/*.{ts,tsx}"], rules: restrict(SERVICE_CLIENT, NO_DATABASE) },
]);
