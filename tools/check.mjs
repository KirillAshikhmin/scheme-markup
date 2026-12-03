// Один последовательный вход проверки: отказ тестов не запускает сборку.
import { spawnSync } from "node:child_process";
for (const args of [["--test", "test/**/*.test.js"], ["build.js"]]) {
  const result = spawnSync(process.execPath, args, { stdio: "inherit", cwd: new URL("..", import.meta.url), shell: false });
  if (result.error) console.error(result.error.message);
  if (result.error || result.signal || result.status !== 0) process.exit(result.status || 1);
}
