import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import http from 'node:http';
import { coreFixture } from './core.fixture.mjs';
import { freePort, localAuth } from '../asset-qr/local-auth.mjs';

// Extend the existing signed-token fixture with authoritative account ban/failure
// responses. Application authentication/resolver code is copied without changes.
async function providerFixture() {
  const upstream = await localAuth(), banned = new Set(); let unavailable = false;
  const server = http.createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (unavailable && req.url === '/auth/v1/user') { res.statusCode = 503; return res.end('{}'); }
    try {
      const reply = await fetch(upstream.origin + req.url, { headers: { Authorization: req.headers.authorization ?? '' } });
      const data = await reply.json();
      if (req.url === '/auth/v1/user' && banned.has(data.id)) data.banned_until = '2099-01-01T00:00:00Z';
      res.statusCode = reply.status; res.end(JSON.stringify(data));
    } catch { res.statusCode = 503; res.end('{}'); }
  });
  const port = await freePort(); await new Promise(done => server.listen(port, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${port}`;
  return { origin, banned, setUnavailable(value) { unavailable = value; },
    token(user, extra = {}) { return upstream.token(user, { iss: origin + '/auth/v1', ...extra }); },
    async close() { server.closeAllConnections(); await new Promise(done => server.close(done)); await upstream.close(); } };
}

export async function notificationHttpFixture({ allocationRoutes = false, movementRoutes = false } = {}) {
  const f = await coreFixture(); let auth; const apps = [];
  try {
    auth = await providerFixture();
    const [target] = await f.admin.$queryRaw`SELECT current_database() AS name`;
    const runtimeUrl = new URL(process.env.NOTIFICATION_TEST_CLUSTER_URL);
    runtimeUrl.username = 'ips_app_runtime_v1'; runtimeUrl.pathname = '/' + target.name;
    runtimeUrl.searchParams.set('connection_limit', '5'); runtimeUrl.searchParams.set('connect_timeout', '1');
    const [identity] = await f.runtime.$queryRaw`SELECT current_user AS name,r.rolsuper,r.rolbypassrls,
      pg_has_role(current_user,'ips_migration_owner_v1','MEMBER') AS owner_member
      FROM pg_roles r WHERE r.rolname=current_user`;
    const root = realpathSync('.'), directory = mkdtempSync(join(root, 'archive/notification-next-'));
    mkdirSync(join(directory, 'src/app/api'), { recursive: true });
    for (const p of ['src/modules', 'src/lib',
      'src/app/api/_lib/prisma.ts', 'src/app/api/notifications',
      ...(allocationRoutes ? ['src/app/api/allocations', 'src/app/api/handovers'] : []),
      ...(movementRoutes ? ['src/app/api/transfers', 'src/app/api/recoveries', 'src/app/api/movements'] : [])]) {
      mkdirSync(join(directory, p, '..'), { recursive: true }); cpSync(join(root, p), join(directory, p), { recursive: true });
    }
    // A test-only Next application; no project .env, FE, auth override, route
    // wrapper or dependency changes are copied into the served application.
    writeFileSync(join(directory, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
    writeFileSync(join(directory, 'next.config.mjs'), 'export default { cacheComponents: true };\n');
    writeFileSync(join(directory, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2020', lib: ['dom', 'esnext'],
      module: 'esnext', moduleResolution: 'bundler', jsx: 'react-jsx', esModuleInterop: true, skipLibCheck: true }, include: ['src/**/*.ts'] }));
    const { symlinkSync } = await import('node:fs'); symlinkSync(join(root, 'node_modules'), join(directory, 'node_modules'), 'junction');
    const sources = ['src/modules/notifications/notification.controller.ts', 'src/lib/auth.ts', 'src/lib/security/supabase.ts',
      'src/app/api/notifications/route.ts', 'src/app/api/notifications/unread-count/route.ts',
      'src/app/api/notifications/read-all/route.ts', 'src/app/api/notifications/[id]/read/route.ts',
      ...(allocationRoutes ? ['src/modules/asset-allocation/allocation.service.ts', 'src/modules/asset-allocation/allocation.controller.ts',
        'src/modules/asset-allocation/allocation.policy.ts', 'src/app/api/allocations/route.ts', 'src/app/api/allocations/[id]/route.ts',
        'src/app/api/handovers/route.ts', 'src/app/api/handovers/[id]/receipt/route.ts'] : [])];
    const fingerprints = sources.map(p => {
      const hash = value => createHash('sha256').update(value).digest('hex');
      const original = hash(readFileSync(join(root, p))), copied = hash(readFileSync(join(directory, p)));
      if (original !== copied) throw Error('HTTP source snapshot mismatch');
      return { path: p, sha256: original, servedCopyMatches: true };
    });
    async function startApp(databaseUrl = runtimeUrl.toString()) {
      const url = new URL(databaseUrl);
      if (url.hostname !== '127.0.0.1' || url.username !== 'ips_app_runtime_v1' || !url.pathname.startsWith('/ips_notification_') || url.password)
        throw Error('HTTP fixture requires explicit dedicated loopback runtime');
      const port = await freePort(), base = `http://127.0.0.1:${port}`, logs = [];
      // Next owns a separate dist tree per server; fault-injection servers use
      // their own copy to avoid sharing a development lock or generated assets.
      const appDir = apps.length ? mkdtempSync(join(root, 'archive/notification-next-')) : directory;
      if (appDir !== directory) {
        for (const p of ['src', 'package.json', 'next.config.mjs', 'tsconfig.json']) cpSync(join(directory, p), join(appDir, p), { recursive: true });
        symlinkSync(join(root, 'node_modules'), join(appDir, 'node_modules'), 'junction');
      }
      const child = spawn(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'dev', appDir, '--webpack', '-H', '127.0.0.1', '-p', String(port)], {
        cwd: appDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env,
          NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1', DATABASE_URL: databaseUrl, DIRECT_URL: databaseUrl,
          SUPABASE_URL: auth.origin, NEXT_PUBLIC_SUPABASE_URL: auth.origin,
          SUPABASE_PUBLISHABLE_KEY: 'notification-local-fixture', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'notification-local-fixture',
          SUPABASE_SERVICE_ROLE_KEY: '', SUPABASE_ANON_KEY: '', NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
        },
      });
      const exited = new Promise(done => child.once('exit', done));
      child.stdout.on('data', d => logs.push(d.toString())); child.stderr.on('data', d => logs.push(d.toString()));
      const app = { child, exited, base, logs, directory: relative(root, appDir) }; apps.push(app);
      const until = Date.now() + 90000; let ready = false;
      while (Date.now() < until && child.exitCode === null) {
        try { if ((await fetch(base + '/api/notifications', { signal: AbortSignal.timeout(5000) })).status === 401) { ready = true; break; } } catch { /* startup only */ }
        await new Promise(done => setTimeout(done, 150));
      }
      if (!ready) throw Error('Isolated Next startup failed: ' + logs.join('').slice(0, 3000));
      return app;
    }
    const app = await startApp();
    const administrator = await f.user('inbox-admin'), empty = await f.user('inbox-empty'), inactive = await f.user('inbox-inactive', { active: false });
    const role = await f.admin.role.upsert({ where: { roleCode: 'ADMIN' }, update: {}, create: { roleCode: 'ADMIN', roleName: 'ADMIN' } });
    await f.admin.userRole.create({ data: { userId: administrator.id, roleId: role.id } });
    const unmapped = { authUserId: randomUUID(), email: 'unmapped@notification.example.invalid' };
    async function api(path = '', { actor = f.creator, token, method = 'GET', body, headers = {}, server = app } = {}) {
      const bearer = token === null ? null : token ?? auth.token(actor);
      const response = await fetch(server.base + '/api/notifications' + path, { method, body,
        headers: { ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}), ...headers }, signal: AbortSignal.timeout(30000) });
      const text = await response.text();
      return { status: response.status, headers: response.headers, text,
        json: response.headers.get('content-type')?.includes('application/json') && text ? JSON.parse(text) : null };
    }
    async function close() {
      for (const app of apps.reverse()) if (app.child.exitCode === null) {
        if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(app.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        else app.child.kill();
        await app.exited;
      }
      for (const app of apps) writeFileSync(join(root, app.directory, 'server.log'), app.logs.join(''));
      await auth.close(); await f.close();
    }
    return { ...f, administrator, empty, inactive, unmapped, auth, app, apps, api, startApp, runtimeUrl, close,
      evidence: { integration: 'HTTP over loopback through actual Next.js dev Route Handlers; unmodified controller/Core/resolver; local signed-token provider; real PostgreSQL',
        next: '16.4.6', cacheComponents: true, allocationRoutesServed: allocationRoutes, movementRoutesServed: movementRoutes, runtimeIdentity: identity, fingerprints } };
  } catch (error) {
    for (const app of apps) if (app.child.exitCode === null) {
      if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(app.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      else app.child.kill();
      await app.exited;
    }
    for (const app of apps) writeFileSync(join(resolve('.'), app.directory, 'server.log'), app.logs.join(''));
    if (auth) await auth.close(); await f.close(); throw error;
  }
}

export function rawHttp(base, path, { method = 'GET', token, chunks = [], headers = {} } = {}) {
  return new Promise((resolveReply, reject) => {
    const url = new URL('/api/notifications' + path, base);
    const req = http.request(url, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers } }, response => {
      const data = []; response.on('data', d => data.push(d)); response.on('end', () => {
        const text = Buffer.concat(data).toString(); let json = null; try { json = JSON.parse(text); } catch { /* transport errors may not be JSON */ }
        resolveReply({ status: response.statusCode, headers: new Headers(response.headers), json, text });
      });
    });
    req.on('error', reject); req.setTimeout(30000, () => req.destroy(new Error('Local HTTP fixture timed out')));
    for (const chunk of chunks) req.write(chunk); req.end();
  });
}
