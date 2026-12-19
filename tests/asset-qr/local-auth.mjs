import { generateKeyPairSync, sign } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer(); server.unref(); server.on('error', reject);
    server.listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(() => resolve(port)); });
  });
}

// Test-owned Supabase-compatible JWKS/getUser endpoint. The application still
// verifies signed JWTs and active internal mappings with its production code.
export async function localAuth() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'qr-test', alg: 'RS256', use: 'sig' };
  const users = new Map();
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/auth/v1/.well-known/jwks.json') return res.end(JSON.stringify({ keys: [jwk] }));
    if (req.url === '/auth/v1/user') {
      try {
        const token = req.headers.authorization?.slice(7);
        const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
        const user = users.get(claims.sub);
        if (!user) throw new Error();
        return res.end(JSON.stringify({ id: claims.sub, aud: 'authenticated', email: user.email,
          app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }));
      } catch { res.statusCode = 401; return res.end(JSON.stringify({ msg: 'Invalid token' })); }
    }
    res.statusCode = 404; res.end('{}');
  });
  const port = await freePort();
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${port}`;
  return { origin, token(user, extra = {}) {
    users.set(user.authUserId, user);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'qr-test' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: user.authUserId, iss: `${origin}/auth/v1`, aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600, ...extra })).toString('base64url');
    const content = `${header}.${payload}`;
    return `${content}.${sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url')}`;
  }, close: () => new Promise(resolve => server.close(resolve)) };
}
