import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const env = { ...process.env };
delete env.SPRINT3_TEST_DATABASE_URL;
delete env.SPRINT3_ALLOW_DB_WRITES;
delete env.SECURITY_TEST_DATABASE_URL;
delete env.SECURITY_ALLOW_DB_WRITES;
const files = readdirSync(new URL('../tests/allocation/', import.meta.url))
  .filter((name) => name.endsWith('.test.mjs')).sort().map((name) => `tests/allocation/${name}`);
const result = spawnSync(process.execPath, ['--test', ...files, 'tests/movement/movement.unit.test.mjs', 'prisma/deployment-safety.test.mjs'], {
  cwd: root, env, stdio: 'inherit',
});
if (result.error) console.error('Offline test runner could not start.');
process.exitCode = result.status ?? 1;
