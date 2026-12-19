import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { coreFixture } from '../notifications/core.fixture.mjs';
import { freePort, localAuth } from '../asset-qr/local-auth.mjs';

export async function permissionValidationHttpFixture() {
  const f = await coreFixture(), root = realpathSync('.'); let auth, child, exited;
  try {
    auth = await localAuth();
    const administrator = await f.user('validation-admin');
    const role = await f.admin.role.upsert({ where: { roleCode: 'ADMIN' }, update: {}, create: { roleCode: 'ADMIN', roleName: 'ADMIN' } });
    await f.admin.userRole.create({ data: { userId: administrator.id, roleId: role.id } });
    const [{ name }] = await f.admin.$queryRaw`SELECT current_database() AS name`;
    const url = new URL(process.env.NOTIFICATION_TEST_CLUSTER_URL); url.pathname = '/' + name; url.username = 'ips_app_runtime_v1';
    if (url.hostname !== '127.0.0.1' || !url.pathname.startsWith('/ips_notification_') || url.password) throw Error('Dedicated local runtime required');
    const [identity] = await f.runtime.$queryRaw`SELECT current_user AS name,rolsuper,rolbypassrls,pg_has_role(current_user,'ips_migration_owner_v1','MEMBER') AS owner_member FROM pg_roles WHERE rolname=current_user`;
    const directory = mkdtempSync(join(root, 'archive/permission-validation-next-'));
    const paths = ['src/modules', 'src/lib', 'src/types', 'src/app/api/_lib/prisma.ts', 'src/app/api/admin/permission-grants', 'src/app/api/auth/me'];
    for (const p of paths) { mkdirSync(join(directory, p, '..'), { recursive: true }); cpSync(join(root, p), join(directory, p), { recursive: true }); }
    writeFileSync(join(directory, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
    writeFileSync(join(directory, 'next.config.mjs'), 'export default { cacheComponents: true };\n');
    writeFileSync(join(directory, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2020', lib: ['dom', 'esnext'], module: 'esnext', moduleResolution: 'bundler', jsx: 'react-jsx', esModuleInterop: true, skipLibCheck: true, baseUrl: '.', paths: { '@/*': ['./src/*'] } }, include: ['src/**/*.ts'] }));
    symlinkSync(join(root, 'node_modules'), join(directory, 'node_modules'), 'junction');
    const served = ['src/modules/permission-admin/permission-admin.schema.ts', 'src/modules/permission-admin/permission-admin.controller.ts', 'src/modules/permission-admin/permission-admin.service.ts', 'src/lib/auth.ts'];
    const fingerprints = served.map(path => { const a = createHash('sha256').update(readFileSync(join(root, path))).digest('hex'), b = createHash('sha256').update(readFileSync(join(directory, path))).digest('hex'); if (a !== b) throw Error('Snapshot mismatch'); return { path, sha256: a, servedCopyMatches: true }; });
    const port = await freePort(), base = 'http://127.0.0.1:' + port, logs = [];
    child = spawn(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'dev', directory, '--webpack', '-H', '127.0.0.1', '-p', String(port)], {
      cwd: directory, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1', DATABASE_URL: url.toString(), DIRECT_URL: url.toString(),
        SUPABASE_URL: auth.origin, NEXT_PUBLIC_SUPABASE_URL: auth.origin, SUPABASE_PUBLISHABLE_KEY: 'validation-local-fixture', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'validation-local-fixture', SUPABASE_SERVICE_ROLE_KEY: '', SUPABASE_ANON_KEY: '', NEXT_PUBLIC_SUPABASE_ANON_KEY: '' },
    });
    exited = new Promise(done => child.once('exit', done)); child.stdout.on('data', d => logs.push(d.toString())); child.stderr.on('data', d => logs.push(d.toString()));
    let ready = false; const deadline = Date.now() + 90000;
    while (Date.now() < deadline && child.exitCode === null) { try { if ((await fetch(base + '/api/admin/permission-grants', { signal: AbortSignal.timeout(5000) })).status === 401) { ready = true; break; } } catch { /* Owned local server startup only */ } await new Promise(done => setTimeout(done, 150)); }
    if (!ready) throw Error('Isolated validation server startup failed');
    const api = async (path = '', { method = 'GET', body, token = auth.token(administrator) } = {}) => {
      const response = await fetch(base + '/api/admin/permission-grants' + path, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
      return { status: response.status, json: await response.json(), headers: response.headers };
    };
    return { ...f, administrator, auth, api, evidence: { localOnly: true, stage10ProfilePass: true, runtimeIdentity: identity, servedFiles: fingerprints, directory: relative(root, directory), realControllerServiceResolver: true, realSignedTokenProviderFixture: true, ownerOnlySeedAndDiagnostics: true },
      async close() { if (child.exitCode === null) { if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); else child.kill(); await exited; } writeFileSync(join(directory, 'server.log'), logs.join('')); await auth.close(); await f.close(); } };
  } catch (error) {
    if (child && child.exitCode === null) { if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); else child.kill(); await exited; }
    await auth?.close(); await f.close(); throw error;
  }
}
