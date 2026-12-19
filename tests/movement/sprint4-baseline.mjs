import { after } from 'node:test';
import { mkdtempSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { SPRINT4_MIGRATIONS } from '../../prisma/deployment-safety.mjs';
import { QR_MIGRATION } from '../../prisma/qr-deployment-safety.mjs';

// Historical migration tests must keep testing exactly Sprint 4, even after a
// successor migration is added. Never loosen the production deployment guard.
export function stageSprint4Baseline(project) {
  const staged = mkdtempSync(join(tmpdir(), 'ips-reviewed-sprint4-'));
  mkdirSync(join(staged, 'prisma/migrations'), { recursive: true });
  for (const name of ['package.json', 'package-lock.json', 'prisma/schema.prisma', 'prisma/migrations/migration_lock.toml'])
    cpSync(join(project, name), join(staged, name));
  for (const name of SPRINT4_MIGRATIONS)
    cpSync(join(project, 'prisma/migrations', name), join(staged, 'prisma/migrations', name), { recursive: true });
  after(() => {
    if (dirname(resolve(staged)) !== resolve(tmpdir()) || !basename(staged).startsWith('ips-reviewed-sprint4-'))
      throw new Error('Unsafe test cleanup target');
    // Prisma engine shutdown/Windows file scanning can briefly retain a handle.
    // Keep bounded retries; never hide a persistent cleanup failure.
    rmSync(staged, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return staged;
}

// An explicit historical #9 snapshot. Production runners keep their exact-chain
// guard; a successor must never be applied by a test claiming to exercise #9.
export function stageQrBaseline(project) {
  const staged = stageSprint4Baseline(project);
  cpSync(join(project, 'prisma/migrations', QR_MIGRATION), join(staged, 'prisma/migrations', QR_MIGRATION), { recursive: true });
  for (const name of ['prisma/qr-catalog-manifest.json', 'prisma/qr-runtime-profile.mjs',
    'docs/security/qr-runtime-profile-v1.json', 'docs/security/qr-runtime-profile-v1.approval.json',
    'scripts/inspect-database-security-profile.mjs', 'prisma/qr-schema-only.mjs',
    'docs/security/qr-migration9-schema-only-decision.json', 'prisma/qr-backfill-profile.mjs',
    'docs/security/qr-backfill-profile-v1.json']) {
    mkdirSync(dirname(join(staged, name)), { recursive: true }); cpSync(join(project, name), join(staged, name));
  }
  return staged;
}
