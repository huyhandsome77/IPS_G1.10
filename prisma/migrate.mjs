import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertPlanUnchanged, DeploymentSafetyError, loadMigrationPlan, readOnlyPreflight,
  redactDeploymentOutput, resolveDeploymentTarget, safeFailureMessage,
} from "./deployment-safety.mjs";

const require = createRequire(import.meta.url);
const projectDirectory = fileURLToPath(new URL("../", import.meta.url));
const schemaPath = fileURLToPath(new URL("./schema.prisma", import.meta.url));

export async function deployMigrations({
  env = process.env,
  preflight = readOnlyPreflight,
  spawn = spawnSync,
  log = (message) => console.log(message),
} = {}) {
  // Configuration fails closed before importing a database client or spawning Prisma.
  const target = resolveDeploymentTarget(env);
  log(`Approved development target: host=${target.host}, port=${target.port}, database=${target.database}`);
  const cliPackage = JSON.parse(readFileSync(require.resolve("prisma/package.json"), "utf8"));
  const clientPackage = JSON.parse(readFileSync(require.resolve("@prisma/client/package.json"), "utf8"));
  if (cliPackage.version !== "6.19.3" || clientPackage.version !== "6.19.3") {
    throw new DeploymentSafetyError("PRISMA_VERSION_MISMATCH", "Prisma CLI and Client must both be the reviewed version 6.19.3.");
  }
  const plan = loadMigrationPlan(projectDirectory);
  const result = await preflight(target, plan);
  assertPlanUnchanged(plan);
  log(`Read-only preflight passed. Pending chain: ${result.pending.join(" -> ")}`);
  log("Runtime conditions can still change. Existing SQL guards remain in force; failures require manual review.");
  const deployment = spawn(
    process.execPath,
    // Deploy the complete pending chain from this repository, never Auth SQL alone.
    [require.resolve("prisma/build/index.js"), "migrate", "deploy", "--schema", schemaPath],
    {
      cwd: projectDirectory,
      env: { ...env, DATABASE_URL: target.connectionString, DIRECT_URL: target.connectionString },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  for (const output of [deployment.stdout, deployment.stderr]) {
    if (output) log(redactDeploymentOutput(output, target));
  }
  if (deployment.error || deployment.signal || deployment.status == null) {
    throw new DeploymentSafetyError("DEPLOY_PROCESS_FAILED", "The migration process did not finish normally. Database changes may have occurred; inspect history before retrying.");
  }
  if (deployment.status !== 0) {
    log("Migration deployment failed. Earlier migrations may already have committed; inspect history and do not reset or auto-resolve.");
  }
  return deployment.status;
}

// Importing for mocked unit tests never starts preflight or deployment.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  deployMigrations().then((status) => { process.exitCode = status; }).catch((error) => {
    console.error(safeFailureMessage(error));
    process.exitCode = 1;
  });
}
