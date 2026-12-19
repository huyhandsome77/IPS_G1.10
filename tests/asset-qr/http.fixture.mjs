import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { isolatedQrUrls, qrFixture } from './fixture.mjs';
import { localAuth, freePort } from './local-auth.mjs';

export async function qrHttpFixture() {
  if (!existsSync('.next/BUILD_ID')) throw new Error('Build production server before HTTP tests.');
  const urls = isolatedQrUrls(); const f = await qrFixture(urls); const auth = await localAuth();
  const port = await freePort(), base = `http://127.0.0.1:${port}`, logs = [];
  const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)], {
    env: { ...process.env, NODE_ENV: 'production', DATABASE_URL: urls.runtime, DIRECT_URL: urls.runtime,
      SUPABASE_URL: auth.origin, NEXT_PUBLIC_SUPABASE_URL: auth.origin, SUPABASE_PUBLISHABLE_KEY: 'qr-test-local',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'qr-test-local', ASSET_QR_BASE_URL: 'https://assets.example.com' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  app.stdout.on('data', d => logs.push(d.toString())); app.stderr.on('data', d => logs.push(d.toString()));
  const close = async () => {
    const exited = app.exitCode === null ? once(app, 'exit') : Promise.resolve(); app.kill(); await exited;
    await auth.close(); await f.close();
  };
  const deadline = Date.now() + 45000;
  while (true) {
    try { if ((await fetch(`${base}/api/health/db`)).ok) break; } catch { /* starting */ }
    if (Date.now() > deadline || app.exitCode !== null) { await close(); throw new Error(`QR test server failed: ${logs.join('').slice(-1000)}`); }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  const api = async (path, { actor = f.manager, token, method = 'GET', body } = {}) => {
    const bearer = token === null ? null : token ?? auth.token(actor);
    const response = await fetch(`${base}${path}`, { method, headers: {
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}),
    }, body: body ? JSON.stringify(body) : undefined });
    const buffer = Buffer.from(await response.arrayBuffer());
    return { response, status: response.status, buffer,
      json: response.headers.get('content-type')?.includes('application/json') ? JSON.parse(buffer.toString()) : null };
  };
  return { ...f, urls, auth, api, close };
}
