import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertPlanUnchanged, assertSprint3Pending, DeploymentSafetyError, loadMigrationPlan, readOnlyPreflight,
  resolveDeploymentTarget, safeFailureMessage,
} from "./deployment-safety.mjs";

const require = createRequire(import.meta.url);
const projectDirectory = fileURLToPath(new URL("../", import.meta.url));

export async function deployMigrations({
  env = process.env,
  preflight = readOnlyPreflight,
  spawn = spawnSync,
  log = (message) => console.log(message),
  projectDirectory: project = projectDirectory,
} = {}) {
  // Configuration fails closed before importing a database client or spawning Prisma.
  const target = resolveDeploymentTarget(env);
  log("Approved development migration target validated; connection details are hidden.");
  const cliPackage = JSON.parse(readFileSync(require.resolve("prisma/package.json"), "utf8"));
  const clientPackage = JSON.parse(readFileSync(require.resolve("@prisma/client/package.json"), "utf8"));
  if (cliPackage.version !== "6.19.3" || clientPackage.version !== "6.19.3") {
    throw new DeploymentSafetyError("PRISMA_VERSION_MISMATCH", "Prisma CLI and Client must both be the reviewed version 6.19.3.");
  }
  const plan = loadMigrationPlan(project);
  if (plan.names.length !== 5) throw new DeploymentSafetyError("SECURITY_DEPLOYMENT_REQUIRED", "RBAC migration present: use migrate-security.mjs after its separate read-only preflight.");
  const result = await preflight(target, plan);
  assertPlanUnchanged(plan);
  assertSprint3Pending(result);
  log(`Read-only preflight passed. Pending chain: ${result.pending.join(" -> ")}`);
  log("Runtime conditions can still change. Existing SQL guards remain in force; failures require manual review.");
  const deployment = spawn(
    process.execPath,
    // Preflight permits only G1GO-43 pending; never apply missing Sprint 2 migrations.
    [require.resolve("prisma/build/index.js"), "migrate", "deploy", "--schema", resolve(project, "prisma/schema.prisma")],
    {
      cwd: project,
      env: { ...env, DATABASE_URL: target.connectionString, DIRECT_URL: target.connectionString },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  // Prisma output can contain host/database/user details outside a URL. Do not
  // forward raw stdout/stderr; status messages below intentionally omit them.
  if (deployment.error || deployment.signal || deployment.status == null) {
    throw new DeploymentSafetyError("DEPLOY_PROCESS_FAILED", "The migration process did not finish normally. Database changes may have occurred; inspect history before retrying.");
  }
  if (deployment.status !== 0) {
    log("G1GO-43 deployment failed. Inspect schema/history before retrying; do not reset or auto-resolve.");
  } else {
    log("G1GO-43 migration deployment completed successfully.");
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
