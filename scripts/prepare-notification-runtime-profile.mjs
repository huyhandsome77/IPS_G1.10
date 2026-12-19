// Local-only SQL renderer; never opens a connection or activates LOGIN.
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { loadNotificationMigrationPlan, notificationProfileExpectations } from '../prisma/notification-deployment-safety.mjs';
import { DeploymentSafetyError, safeFailureMessage } from '../prisma/deployment-safety.mjs';

const ident = value => {
  if (!/^[a-z_][a-z0-9_]*$/.test(value)) throw new DeploymentSafetyError('SQL_IDENTIFIER_INVALID', 'Invalid local identifier.');
  return `"${value}"`;
};
const literal = value => `'${String(value).replaceAll("'", "''")}'`;
export function renderNotificationRuntimeProfile({ database, port, adminRole, root = process.cwd() }) {
  if (!/^ips_notification_[a-z0-9_]+$/.test(database) || !Number.isInteger(port) || port < 1024 || port > 65535)
    throw new DeploymentSafetyError('LOCAL_TARGET_REQUIRED', 'Only an explicit isolated localhost Notification test database is supported.');
  ident(database); ident(adminRole);
  const plan = loadNotificationMigrationPlan(root), { spec } = notificationProfileExpectations();
  return [
    '-- LOCAL ONLY. N-07 approval excludes Supabase/shared deployment.',
    '-- Extends the already verified stage #9 runtime profile; touches only notifications.',
    '-- No LOGIN/password, role membership, business data or managed/default ACL changes.',
    'BEGIN;', "SET LOCAL lock_timeout='5s';", "SET LOCAL statement_timeout='30s';",
    `DO $$ BEGIN
  IF current_database()<>${literal(database)} OR session_user<>${literal(adminRole)}
    OR host(inet_server_addr()) NOT IN ('127.0.0.1','::1') OR inet_server_addr() IS NULL
    OR inet_server_port()<>${port} THEN RAISE EXCEPTION 'Local profile target mismatch'; END IF;
  IF (SELECT count(*) FROM public._prisma_migrations)<>10
    OR EXISTS(SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
    OR EXISTS(SELECT migration_name,checksum FROM public._prisma_migrations EXCEPT SELECT * FROM (VALUES
      ${plan.names.map(name => `(${literal(name)},${literal(plan.checksums[name])})`).join(',\n      ')}
    ) AS expected(name,checksum)) THEN RAISE EXCEPTION 'Migration history/checksum mismatch'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN ('notifications','notifications_id_seq')
      AND pg_get_userbyid(c.relowner) NOT IN (${literal(adminRole)},${literal(spec.owner)})) THEN
    RAISE EXCEPTION 'Unexpected Notification owner'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.notifications'::regclass
    AND relrowsecurity AND NOT relforcerowsecurity) THEN RAISE EXCEPTION 'Notification RLS mismatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=${literal(spec.runtime)}
    AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolinherit)
    OR pg_has_role(${literal(spec.runtime)},${literal(spec.owner)},'MEMBER') THEN
    RAISE EXCEPTION 'Dedicated runtime identity is not safe'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,c.relowner))) a
    WHERE n.nspname='public' AND c.relname IN ('notifications','notifications_id_seq') AND a.grantee<>c.relowner
      AND (a.grantee<>${literal(spec.runtime)}::regrole OR a.is_grantable OR
        (c.relkind='S' AND a.privilege_type<>'USAGE') OR (c.relkind<>'S' AND a.privilege_type NOT IN ('SELECT','INSERT'))))
    OR EXISTS(SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) g
      WHERE a.attrelid='public.notifications'::regclass AND g.grantee<>${literal(spec.owner)}::regrole
        AND (g.grantee<>${literal(spec.runtime)}::regrole OR g.privilege_type<>'UPDATE' OR a.attname<>'read_at' OR g.is_grantable)) THEN
    RAISE EXCEPTION 'Unexpected Notification ACL; stop for review, do not revoke managed privileges'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='notifications'
    AND policyname NOT IN (${spec.policies.map(p => literal(p.name)).join(',')})) THEN
    RAISE EXCEPTION 'Unreviewed Notification policy'; END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='notifications') NOT IN (0,3)
    OR EXISTS(SELECT policyname,cmd,roles::text,qual,with_check,permissive FROM pg_policies
      WHERE schemaname='public' AND tablename='notifications' EXCEPT SELECT * FROM (VALUES
      ${spec.policies.map(p => `(${literal(p.name)},${literal(p.command)},${literal('{' + spec.runtime + '}')},${p.using === null ? 'NULL::text' : literal(p.using)},${p.withCheck === null ? 'NULL::text' : literal(p.withCheck)},'PERMISSIVE')`).join(',\n      ')}
    ) AS expected(name,cmd,roles,qual,with_check,permissive)) THEN RAISE EXCEPTION 'Notification policy definition drift'; END IF;
END $$;`,
    `ALTER TABLE public.notifications OWNER TO ${ident(spec.owner)};`,
    `GRANT SELECT,INSERT ON public.notifications TO ${ident(spec.runtime)};`,
    `GRANT UPDATE(read_at) ON public.notifications TO ${ident(spec.runtime)};`,
    `GRANT USAGE ON SEQUENCE public.notifications_id_seq TO ${ident(spec.runtime)};`,
    ...spec.policies.flatMap(p => [
      `DROP POLICY IF EXISTS ${ident(p.name)} ON public.notifications;`,
      `CREATE POLICY ${ident(p.name)} ON public.notifications FOR ${p.command} TO ${ident(spec.runtime)}${p.using === null ? '' : ` USING (${p.using})`}${p.withCheck === null ? '' : ` WITH CHECK (${p.withCheck})`};`
    ]),
    'COMMIT;', ''
  ].join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    // Explicit non-secret configuration file, not .env; creation only, no overwrite.
    if (process.argv.length !== 4) throw new DeploymentSafetyError('ARGUMENT_INVALID', 'Use local-target.json new-review.sql; renders SQL only.');
    const target = JSON.parse(readFileSync(process.argv[2], 'utf8'));
    writeFileSync(process.argv[3], renderNotificationRuntimeProfile(target), { flag: 'wx' });
  } catch (error) { console.error(safeFailureMessage(error)); process.exitCode = 1; }
}
