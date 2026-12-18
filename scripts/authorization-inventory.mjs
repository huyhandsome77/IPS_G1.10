import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { resolveDeploymentTarget, safeFailureMessage } from '../prisma/deployment-safety.mjs';

export const DEFAULT_CONTRACT = JSON.parse(
  readFileSync(new URL('../src/lib/security/permission-contract.json', import.meta.url), 'utf8')
);

// The active contract includes QR label permissions; inventory classifies their
// real stored edges without treating the role ceiling as an actual grant.

function buildContractLookup(contract) {
  const canonicalRoles = new Set(Object.keys(contract.roles));
  const aliasToCanonical = new Map();
  for (const [roleCode, spec] of Object.entries(contract.roles)) {
    aliasToCanonical.set(roleCode, roleCode);
    for (const alias of spec.aliases ?? []) {
      aliasToCanonical.set(alias, roleCode);
    }
  }
  const enabledPermissions = new Set();
  const blockedPermissions = new Set();
  for (const [code, meta] of Object.entries(contract.permissions)) {
    if (meta.status === 'ENABLED') enabledPermissions.add(code);
    else blockedPermissions.add(code);
  }
  const reservedPermissions = new Set(contract.reservedMovementPermissions ?? []);
  return { canonicalRoles, aliasToCanonical, enabledPermissions, blockedPermissions, reservedPermissions };
}

function isRowCurrentlyActive(row, nowMs) {
  if (!row.isActive) return false;
  if (row.revokedAt !== null && row.revokedAt !== undefined) return false;
  if (row.expiresAt !== null && row.expiresAt !== undefined) {
    const expMs = row.expiresAt instanceof Date ? row.expiresAt.getTime() : Date.parse(String(row.expiresAt));
    if (!Number.isFinite(expMs) || expMs <= nowMs) return false;
  }
  return true;
}

/**
 * Pure read-only analyzer over a database RBAC snapshot.
 * Never mutates data, never auto-grants ALL, never renames roles.
 */
export function analyzeAuthorizationInventory(snapshot, contract = DEFAULT_CONTRACT, now = new Date()) {
  const nowMs = now.getTime();
  const lookup = buildContractLookup(contract);
  const findings = [];
  const recommendations = [];

  const roles = snapshot.roles ?? [];
  const permissions = snapshot.permissions ?? [];
  const grants = snapshot.grants ?? [];

  // 1. Inspect roles: canonical, approved alias, unconfirmed alias/unknown, case-insensitive duplicates
  const seenRolesLower = new Map();
  const roleSummary = [];
  for (const role of roles) {
    const canonical = lookup.aliasToCanonical.get(role.roleCode) ?? null;
    const isAlias = canonical !== null && canonical !== role.roleCode;
    const lower = role.roleCode.toLowerCase();
    if (seenRolesLower.has(lower)) {
      findings.push({
        code: 'DUPLICATE_ROLE_CODE',
        severity: 'MEDIUM',
        roleCode: role.roleCode,
        detail: `Case-insensitive duplicate role code with ${seenRolesLower.get(lower)}.`,
      });
    } else {
      seenRolesLower.set(lower, role.roleCode);
    }

    if (canonical === null) {
      findings.push({
        code: 'UNCONFIRMED_ROLE_CODE',
        severity: 'HIGH',
        roleCode: role.roleCode,
        detail: `Role ${role.roleCode} is not declared in permission-contract.json (denied by default at runtime).`,
      });
    } else if (isAlias) {
      findings.push({
        code: 'APPROVED_ROLE_ALIAS',
        severity: 'INFO',
        roleCode: role.roleCode,
        canonicalRole: canonical,
        detail: `Role ${role.roleCode} is mapped as an approved alias for ${canonical}; do not auto-rename on shared databases.`,
      });
    }

    roleSummary.push({
      id: String(role.id),
      roleCode: role.roleCode,
      roleName: role.roleName,
      isActive: Boolean(role.isActive),
      canonicalRole: canonical,
      classification: canonical === null ? 'UNCONFIRMED' : isAlias ? 'APPROVED_ALIAS' : 'CANONICAL',
    });
  }

  // 2. Inspect permissions: enabled, blocked, reserved, unknown, case-insensitive duplicates
  const seenPermsLower = new Map();
  const permissionSummary = [];
  for (const perm of permissions) {
    const lower = perm.permissionCode.toLowerCase();
    if (seenPermsLower.has(lower)) {
      findings.push({
        code: 'DUPLICATE_PERMISSION_CODE',
        severity: 'MEDIUM',
        permissionCode: perm.permissionCode,
        detail: `Case-insensitive duplicate permission code with ${seenPermsLower.get(lower)}.`,
      });
    } else {
      seenPermsLower.set(lower, perm.permissionCode);
    }

    const classification = lookup.enabledPermissions.has(perm.permissionCode)
      ? 'ENABLED'
      : lookup.blockedPermissions.has(perm.permissionCode)
        ? 'BLOCKED'
        : lookup.reservedPermissions.has(perm.permissionCode)
          ? 'RESERVED_NOT_ENABLED'
          : 'UNKNOWN';

    if (classification === 'UNKNOWN') {
      findings.push({
        code: 'UNKNOWN_PERMISSION_CODE',
        severity: 'MEDIUM',
        permissionCode: perm.permissionCode,
        detail: `Permission ${perm.permissionCode} is not in permission-contract.json or FR-03 reserved list.`,
      });
    }

    permissionSummary.push({
      id: String(perm.id),
      permissionCode: perm.permissionCode,
      isActive: Boolean(perm.isActive),
      classification,
    });
  }

  // 3. Inspect every grant edge (User -> UserRole -> Role -> RolePermission -> PermissionScopeGrant)
  const grantsByRole = {};
  for (const g of grants) {
    const roleCode = g.roleCode;
    const canonical = lookup.aliasToCanonical.get(roleCode) ?? null;
    const permissionCode = g.permissionCode;
    const scopeType = g.scopeType;
    const departmentId = g.departmentId !== null && g.departmentId !== undefined ? String(g.departmentId) : null;
    const locationId = g.locationId !== null && g.locationId !== undefined ? String(g.locationId) : null;

    if (!grantsByRole[roleCode]) {
      grantsByRole[roleCode] = {
        canonicalRole: canonical,
        totalGrants: 0,
        effectiveGrants: 0,
        staleGrants: 0,
        invalidContractGrants: 0,
        scopesByPermission: {},
      };
    }
    const bucket = grantsByRole[roleCode];
    bucket.totalGrants++;

    const userActive = Boolean(g.userIsActive);
    const roleActive = Boolean(g.roleIsActive);
    const permActive = Boolean(g.permissionIsActive);
    const urActive = isRowCurrentlyActive({ isActive: g.userRoleIsActive, revokedAt: g.userRoleRevokedAt, expiresAt: g.userRoleExpiresAt }, nowMs);
    const rpActive = isRowCurrentlyActive({ isActive: g.rolePermissionIsActive, revokedAt: g.rolePermissionRevokedAt, expiresAt: g.rolePermissionExpiresAt }, nowMs);
    const psgActive = isRowCurrentlyActive({ isActive: g.grantIsActive, revokedAt: g.grantRevokedAt, expiresAt: g.grantExpiresAt }, nowMs);
    const deptActive = departmentId === null ? true : Boolean(g.departmentIsActive);
    const locActive = locationId === null ? true : Boolean(g.locationIsActive);
    const chainActive = userActive && roleActive && permActive && urActive && rpActive && psgActive && deptActive && locActive;

    const malformedTarget =
      (departmentId !== null && locationId !== null) ||
      (['ALL', 'SELF'].includes(scopeType) && (departmentId !== null || locationId !== null)) ||
      (['DEPARTMENT', 'DEPARTMENT_TREE'].includes(scopeType) && (departmentId === null || locationId !== null)) ||
      (['LOCATION', 'LOCATION_TREE'].includes(scopeType) && (locationId === null || departmentId !== null));

    if (malformedTarget) {
      bucket.invalidContractGrants++;
      findings.push({
        code: 'MALFORMED_SCOPE_GRANT',
        severity: chainActive ? 'CRITICAL' : 'HIGH',
        grantId: String(g.grantId),
        userId: String(g.userId),
        roleCode,
        permissionCode,
        scopeType,
        departmentId,
        locationId,
        activeInDb: chainActive,
        detail: `Grant #${g.grantId} violates scope target invariants (scopeType=${scopeType}, departmentId=${departmentId}, locationId=${locationId}).`,
      });
      continue;
    }

    if (!chainActive) {
      bucket.staleGrants++;
      const reasons = [];
      if (!userActive) reasons.push('inactive_user');
      if (!roleActive) reasons.push('inactive_role');
      if (!permActive) reasons.push('inactive_permission');
      if (!urActive) reasons.push('inactive_or_revoked_or_expired_user_role');
      if (!rpActive) reasons.push('inactive_or_revoked_or_expired_role_permission');
      if (!psgActive) reasons.push('inactive_or_revoked_or_expired_grant');
      if (!deptActive) reasons.push('inactive_scope_department');
      if (!locActive) reasons.push('inactive_scope_location');
      findings.push({
        code: 'STALE_GRANT',
        severity: 'MEDIUM',
        grantId: String(g.grantId),
        userId: String(g.userId),
        roleCode,
        permissionCode,
        scopeType,
        departmentId,
        ...(locationId !== null ? { locationId } : {}),
        reasons,
        detail: `Grant #${g.grantId} is inactive/stale (${reasons.join(', ')}).`,
      });
    }

    // Check contract eligibility (detect even on stale rows for ADMIN business grants,
    // and flag active violations as critical/high)
    if (canonical === 'ADMIN') {
      const isBusinessPerm =
        lookup.enabledPermissions.has(permissionCode) ||
        lookup.blockedPermissions.has(permissionCode) ||
        lookup.reservedPermissions.has(permissionCode);
      if (isBusinessPerm) {
        bucket.invalidContractGrants++;
        findings.push({
          code: 'ADMIN_BUSINESS_GRANT',
          severity: chainActive ? 'CRITICAL' : 'HIGH',
          grantId: String(g.grantId),
          userId: String(g.userId),
          roleCode,
          permissionCode,
          scopeType,
          departmentId,
          activeInDb: chainActive,
          detail: `ADMIN role holds business permission ${permissionCode} (${scopeType}); stripped at runtime and must be revoked.`,
        });
        recommendations.push({
          action: 'REVOKE_GRANT',
          grantId: String(g.grantId),
          roleCode,
          permissionCode,
          reason: 'ADMIN must never hold FR-01..FR-03 business permissions.',
        });
      }
      continue;
    }

    if (lookup.blockedPermissions.has(permissionCode)) {
      bucket.invalidContractGrants++;
      findings.push({
        code: 'BLOCKED_PERMISSION_GRANT',
        severity: chainActive ? 'HIGH' : 'LOW',
        grantId: String(g.grantId),
        userId: String(g.userId),
        roleCode,
        permissionCode,
        scopeType,
        departmentId,
        activeInDb: chainActive,
        detail: `Permission ${permissionCode} is BLOCKED by permission contract; grant is denied at runtime.`,
      });
      continue;
    }

    if (lookup.reservedPermissions.has(permissionCode)) {
      bucket.invalidContractGrants++;
      findings.push({
        code: 'RESERVED_PERMISSION_GRANT',
        severity: chainActive ? 'HIGH' : 'LOW',
        grantId: String(g.grantId),
        userId: String(g.userId),
        roleCode,
        permissionCode,
        scopeType,
        departmentId,
        activeInDb: chainActive,
        detail: `Permission ${permissionCode} is RESERVED_NOT_ENABLED for FR-03; must not be active in runtime.`,
      });
      continue;
    }

    if (!canonical) {
      bucket.invalidContractGrants++;
      findings.push({
        code: 'DISALLOWED_ROLE_PERMISSION',
        severity: chainActive ? 'HIGH' : 'MEDIUM',
        grantId: String(g.grantId),
        userId: String(g.userId),
        roleCode,
        permissionCode,
        scopeType,
        departmentId,
        activeInDb: chainActive,
        detail: `Unconfirmed role ${roleCode} holds ${permissionCode} (${scopeType}); denied by default at runtime.`,
      });
      continue;
    }

    const roleSpec = contract.roles[canonical];
    const allowedScopes = roleSpec?.allowedPermissions?.[permissionCode];
    if (!Array.isArray(allowedScopes)) {
      bucket.invalidContractGrants++;
      findings.push({
        code: 'DISALLOWED_ROLE_PERMISSION',
        severity: chainActive ? 'HIGH' : 'MEDIUM',
        grantId: String(g.grantId),
        userId: String(g.userId),
        roleCode,
        permissionCode,
        scopeType,
        departmentId,
        activeInDb: chainActive,
        detail: `Role ${roleCode} (${canonical}) is not eligible for ${permissionCode}; stripped at runtime.`,
      });
      recommendations.push({
        action: 'REVOKE_GRANT',
        grantId: String(g.grantId),
        roleCode,
        permissionCode,
        reason: `Role ${canonical} is not allowed to hold ${permissionCode}.`,
      });
      continue;
    }

    if (!allowedScopes.includes(scopeType)) {
      bucket.invalidContractGrants++;
      findings.push({
        code: 'DISALLOWED_ROLE_SCOPE',
        severity: chainActive ? 'HIGH' : 'MEDIUM',
        grantId: String(g.grantId),
        userId: String(g.userId),
        roleCode,
        permissionCode,
        scopeType,
        departmentId,
        allowedScopes,
        activeInDb: chainActive,
        detail: `Role ${roleCode} (${canonical}) grant ${permissionCode} has disallowed scope ${scopeType} (allowed: ${allowedScopes.join(', ')}).`,
      });
      recommendations.push({
        action: 'REPLACE_WITH_LEAST_PRIVILEGE_SCOPE',
        grantId: String(g.grantId),
        roleCode,
        permissionCode,
        allowedScopes,
        reason: `Scope ${scopeType} exceeds ceiling for ${canonical} on ${permissionCode}.`,
      });
      continue;
    }

    if (chainActive) {
      bucket.effectiveGrants++;
      if (!bucket.scopesByPermission[permissionCode]) {
        bucket.scopesByPermission[permissionCode] = [];
      }
      bucket.scopesByPermission[permissionCode].push({
        userId: String(g.userId),
        scopeType,
        departmentId,
        ...(locationId !== null ? { locationId } : {}),
      });
    }
  }

  return {
    mode: 'READ_ONLY_INVENTORY',
    generatedAt: now.toISOString(),
    contractVersion: contract.version,
    summary: {
      rolesCount: roleSummary.length,
      permissionsCount: permissionSummary.length,
      grantsCount: grants.length,
      findingsCount: findings.length,
      criticalFindings: findings.filter((f) => f.severity === 'CRITICAL').length,
      highFindings: findings.filter((f) => f.severity === 'HIGH').length,
      recommendationsCount: recommendations.length,
    },
    roles: roleSummary,
    permissions: permissionSummary,
    grantsByRole,
    findings,
    recommendations,
    guardrails: {
      readOnly: true,
      autoGrantAll: false,
      autoApply: false,
      autoRenameRoles: false,
    },
  };
}

export async function collectDatabaseInventory(datasourceUrl, makeClient = (url) => new PrismaClient({ datasourceUrl: url, log: [] })) {
  const client = makeClient(datasourceUrl);
  try {
    return await client.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await tx.$executeRaw`SET LOCAL statement_timeout = '10000ms'`;
      const [session] = await tx.$queryRaw`SELECT current_setting('transaction_read_only') AS read_only`;
      if (session?.read_only !== 'on') {
        throw new Error('Read-only transaction enforcement failed.');
      }
      const roles = await tx.$queryRaw`
        SELECT id, role_code AS "roleCode", role_name AS "roleName", is_active AS "isActive"
        FROM public.roles
        ORDER BY id ASC`;
      const permissions = await tx.$queryRaw`
        SELECT id, permission_code AS "permissionCode", is_active AS "isActive"
        FROM public.permissions
        ORDER BY id ASC`;
      const grants = await tx.$queryRaw`
        SELECT
          g.id AS "grantId",
          u.id AS "userId",
          u.is_active AS "userIsActive",
          r.role_code AS "roleCode",
          r.is_active AS "roleIsActive",
          p.permission_code AS "permissionCode",
          p.is_active AS "permissionIsActive",
          ur.is_active AS "userRoleIsActive",
          ur.revoked_at AS "userRoleRevokedAt",
          ur.expires_at AS "userRoleExpiresAt",
          rp.is_active AS "rolePermissionIsActive",
          rp.revoked_at AS "rolePermissionRevokedAt",
          rp.expires_at AS "rolePermissionExpiresAt",
          g.scope_type AS "scopeType",
          g.department_id AS "departmentId",
          d.is_active AS "departmentIsActive",
          g.location_id AS "locationId",
          l.is_active AS "locationIsActive",
          g.is_active AS "grantIsActive",
          g.revoked_at AS "grantRevokedAt",
          g.expires_at AS "grantExpiresAt"
        FROM public.permission_scope_grants g
        JOIN public.user_roles ur ON ur.id = g.user_role_id AND ur.role_id = g.role_id
        JOIN public.role_permissions rp ON rp.id = g.role_permission_id AND rp.role_id = g.role_id
        JOIN public.roles r ON r.id = g.role_id
        JOIN public.permissions p ON p.id = rp.permission_id
        JOIN public.users u ON u.id = ur.user_id
        LEFT JOIN public.departments d ON d.id = g.department_id
        LEFT JOIN public.locations l ON l.id = g.location_id
        ORDER BY g.id ASC`;
      return analyzeAuthorizationInventory({ roles, permissions, grants }, DEFAULT_CONTRACT);
    }, { maxWait: 10000, timeout: 30000 });
  } finally {
    await client.$disconnect();
  }
}

function resolveInventoryUrl(args, env) {
  if (args.includes('--local-test')) {
    const raw = env.SECURITY_TEST_DATABASE_URL || env.SPRINT3_TEST_DATABASE_URL;
    if (!raw) throw new Error('Missing SECURITY_TEST_DATABASE_URL or SPRINT3_TEST_DATABASE_URL for --local-test.');
    const parsed = new URL(raw);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) {
      throw new Error('--local-test only accepts a localhost PostgreSQL database.');
    }
    return parsed.toString();
  }
  if (args.includes('--read-only-direct')) {
    return resolveDeploymentTarget(env).connectionString;
  }
  throw new Error('Usage: authorization-inventory.mjs (--local-test | --read-only-direct) [--out path.json]');
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outPath = outIdx !== -1 ? args[outIdx + 1] : null;
  if (outIdx !== -1 && !outPath) {
    throw new Error('Missing output file path after --out.');
  }
  const url = resolveInventoryUrl(args, process.env);
  const report = await collectDatabaseInventory(url);
  const serialized = JSON.stringify(report, null, 2);
  if (outPath) {
    const abs = resolve(outPath);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, serialized + '\n', 'utf8');
    console.log(`Read-only authorization inventory written to ${outPath} (findings=${report.summary.findingsCount}).`);
  } else {
    console.log(serialized);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(
      error?.name === 'DeploymentSafetyError'
        ? safeFailureMessage(error)
        : `Authorization inventory failed: ${error?.message ?? 'Unknown error'}`
    );
    process.exitCode = 1;
  });
}
