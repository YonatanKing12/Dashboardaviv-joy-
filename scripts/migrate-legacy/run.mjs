#!/usr/bin/env node
/**
 * העברת ההיסטוריה מהמסד הישן למסד החדש. חד-כיוונית וחד-פעמית; ראו docs/LEGACY_MIGRATION.md.
 *
 *   node scripts/migrate-legacy/run.mjs              dry-run: קורא, מחשב, מדפיס דוח. לא כותב.
 *   node scripts/migrate-legacy/run.mjs --apply      כותב למסד החדש ומרענן את mart.
 *
 * מחרוזות החיבור: LEGACY_DATABASE_URL (נקרא בלבד) ו-COMPASS_DATABASE_URL. לא מודפסות.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
import { USAGE, checkEnv, clientConfig, parseArgs, redact } from "./config.mjs";
import { runMigration } from "./migrate.mjs";
import { renderReport } from "./report.mjs";

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${error.message}\n\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }

  let urls;
  try {
    urls = checkEnv(process.env);
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  const secrets = [urls.legacyUrl, urls.compassUrl];

  const legacyClient = new pg.Client(clientConfig(urls.legacyUrl));
  const targetClient = new pg.Client(clientConfig(urls.compassUrl));
  try {
    await legacyClient.connect();
    await targetClient.connect();
    console.error(`מצב: ${args.mode}. שלבים: ${args.stages.join(", ")}.`);
    const report = await runMigration({
      legacyClient,
      targetClient,
      mode: args.mode,
      stages: args.stages,
      log: (line) => console.error(line),
    });
    const text = renderReport(report);
    console.log(text);
    const path = resolve(args.reportPath);
    writeFileSync(path, text, "utf8");
    console.error(`הדוח נכתב ל-${path}`);
    if (report.refresh?.error) return 1;
    return 0;
  } catch (error) {
    console.error(`הריצה נעצרה: ${redact(error instanceof Error ? error.message : error, secrets)}`);
    return 1;
  } finally {
    await legacyClient.end().catch(() => {});
    await targetClient.end().catch(() => {});
  }
}

process.exitCode = await main();
