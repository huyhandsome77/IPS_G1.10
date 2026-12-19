import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const yaml = require('js-yaml');
const specification = yaml.load(readFileSync(new URL('../../docs/api/openapi.yaml', import.meta.url), 'utf8'));
const collection = JSON.parse(readFileSync(new URL('../../postman/Asset-QR-Sprint5-API.postman_collection.json', import.meta.url)));
const env = JSON.parse(readFileSync(new URL('../../postman/IPS-Shared.template.json', import.meta.url)));

test('QR OpenAPI declares exactly three authenticated read routes, numeric IDs, fixed image options and binary responses', () => {
  const paths = ['/api/assets/{id}/qr', '/api/assets/{id}/qr/image', '/api/qr/{token}'];
  for (const path of paths) {
    const item = specification.paths[path]; assert.deepEqual(Object.keys(item), ['get']);
    assert.deepEqual(item.get.security, [{ SupabaseBearer: [] }]);
    const required = path === '/api/qr/{token}' ? ['asset.read'] : ['asset.read', 'asset.qr.read'];
    assert.deepEqual(item.get['x-required-permissions'], required);
    for (const status of ['200', '400', '401', '403', '404', '409', '500', '503']) assert.ok(item.get.responses[status]);
  }
  const image = specification.paths[paths[1]].get;
  assert.deepEqual(image.parameters.map(p => p.name), ['id', 'format', 'download']);
  assert.deepEqual(Object.keys(image.responses['200'].content), ['image/png', 'image/svg+xml']);
  assert.match(image.parameters[0].description, /BIGINT/);
  assert.match(specification.paths['/api/assets'].post.description, /QR UUID v4/);
  assert.ok(specification.components.schemas.AssetResponse.properties.qr);
});

test('QR Postman positive/negative coverage and script syntax are valid; environment contains no credentials', () => {
  assert.equal(collection.item.length, 30);
  const statuses = new Set();
  for (const item of collection.item) {
    for (const event of item.event) {
      const code = event.script.exec.join('\n');
      assert.doesNotThrow(() => new Function('pm', code));
      for (const match of code.matchAll(/to\.have\.status\((\d+)\)/g)) statuses.add(Number(match[1]));
    }
    assert.ok(!item.request.url.raw.includes('access_token='));
    assert.ok(!/\/(regenerate|revoke|history)/.test(item.request.url.raw));
  }
  assert.deepEqual([...statuses].sort(), [200, 201, 400, 401, 403, 404]);
  for (const value of env.values) if (/token/i.test(value.key)) assert.equal(value.value, '');
  assert.ok(!JSON.stringify(env).includes('postgresql://'));
});
