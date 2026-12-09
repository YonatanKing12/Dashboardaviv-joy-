import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "scripts/**/*.test.mjs"],
    // ערכי הדמה מ-.env.test. קוד הייצוא עובר את אותו אימות כמו בפרודקשן.
    env: loadEnv("test", process.cwd(), ""),
  },
});
