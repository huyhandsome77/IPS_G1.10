import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function main() {
  const value = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!value) throw new Error("Missing database configuration");
  const url = new URL(value);
  if (url.hostname.endsWith(".pooler.supabase.com") && url.port === "6543") {
    url.port = "5432";
  }
  url.searchParams.delete("pgbouncer");
  url.searchParams.set("connect_timeout", "10");
  const result = spawnSync(
    process.execPath,
    [require.resolve("prisma/build/index.js"), "migrate", "deploy"],
    { env: { ...process.env, DATABASE_URL: url.toString() }, stdio: "inherit" },
  );
  if (result.error || result.signal)
    throw new Error("Migration process failed");
  process.exitCode = result.status ?? 1;
}

try {
  main();
} catch {
  console.error(
    "Migration failed. Check .env and the Supabase session connection. Credentials are hidden.",
  );
  process.exitCode = 1;
}
