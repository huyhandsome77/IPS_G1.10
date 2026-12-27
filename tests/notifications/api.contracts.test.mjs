import '../allocation/register.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url), yaml = require('js-yaml'), Ajv = require('ajv');
const spec = yaml.load(readFileSync('docs/api/openapi.yaml', 'utf8'));
const collection = JSON.parse(readFileSync('postman/Notification-API.postman_collection.json', 'utf8'));
const environment = JSON.parse(readFileSync('postman/IPS-Shared.template.json', 'utf8'));
const profiles = JSON.parse(readFileSync('postman/auth-profiles.json', 'utf8'));
const { NOTIFICATION_EVENT_TYPES, APPROVED_NOTIFICATION_EVENTS, NOTIFICATION_REFERENCE_TYPES } = require('../../src/modules/notifications/notification.types.ts');
const operations = [
  ['/api/notifications', 'get', 'listNotifications'], ['/api/notifications/unread-count', 'get', 'countUnreadNotifications'],
  ['/api/notifications/{id}/read', 'patch', 'markNotificationRead'], ['/api/notifications/read-all', 'patch', 'markAllNotificationsRead'],
];
function resolveRef(ref) {
  assert.ok(ref.startsWith('#/'), 'All references must resolve within the existing specification');
  return ref.slice(2).split('/').reduce((value, key) => {
    const decoded = key.replaceAll('~1', '/').replaceAll('~0', '~'); assert.ok(Object.hasOwn(value, decoded), ref); return value[decoded];
  }, spec);
}
const validator = name => new Ajv({ allErrors: true, schemaId: 'auto', unknownFormats: 'ignore', logger: false })
  .compile({ components: { schemas: spec.components.schemas }, $ref: '#/components/schemas/' + name });

test('OpenAPI parses as 3.1, every local reference resolves, operation IDs stay unique and inventory reflects actual operations', () => {
  assert.equal(spec.openapi, '3.1.0');
  function visit(value) { if (!value || typeof value !== 'object') return; if (value.$ref) resolveRef(value.$ref); Object.values(value).forEach(visit); }
  visit(spec);
  const ids = Object.values(spec.paths).flatMap(item => Object.entries(item).filter(([method]) => /^(get|post|put|patch|delete|head|options)$/.test(method)).map(([, op]) => op.operationId));
  assert.ok(ids.every(id => typeof id === 'string' && id.length > 0)); assert.equal(new Set(ids).size, ids.length);
  const guide = readFileSync('docs/api/API-GUIDE.md', 'utf8');
  const inventory = guide.match(/OpenAPI hiện \*\*(\d+) operations \/ (\d+) nhóm\*\*/);
  assert.ok(inventory); assert.equal(Number(inventory[1]), ids.length); assert.equal(Number(inventory[2]), spec.tags.length);
});

test('OpenAPI has exactly four self-access operations, strict no-body contracts and no public create/delete/admin inbox', () => {
  assert.deepEqual(Object.keys(spec.paths).filter(p => p.startsWith('/api/notifications')).sort(), operations.map(([p]) => p).sort());
  assert.equal(spec.paths['/api/admin/notifications'], undefined);
  for (const [path, method, operationId] of operations) {
    assert.deepEqual(Object.keys(spec.paths[path]), [method]); const op = spec.paths[path][method];
    assert.equal(op.operationId, operationId); assert.deepEqual(op.tags, ['Notifications']);
    assert.deepEqual(op.security, [{ SupabaseBearer: [] }]); assert.deepEqual(op['x-required-permissions'], []);
    assert.equal(op['x-no-request-body'], true); assert.equal(op.requestBody, undefined);
    assert.ok(Object.keys(op.responses).includes('200')); assert.equal(op.responses['403'], undefined);
  }
});

test('OpenAPI DTO documents the legacy and Maintenance event vocabularies and the same public fields', () => {
  const schema = spec.components.schemas.NotificationDto;
  const keys = ['id', 'eventType', 'title', 'message', 'referenceType', 'referenceId', 'readAt', 'createdAt'];
  assert.deepEqual(schema.required, keys); assert.deepEqual(Object.keys(schema.properties), keys); assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.properties.eventType.enum, [...NOTIFICATION_EVENT_TYPES]);
  assert.deepEqual(schema.properties.eventType['x-business-approved-events'], [...APPROVED_NOTIFICATION_EVENTS]);
  assert.deepEqual(schema.properties.referenceType.enum, [...NOTIFICATION_REFERENCE_TYPES]);
  assert.deepEqual(schema.properties.readAt.type, ['string', 'null']);
  assert.match(schema.description, /BUSINESS_APPROVED/);
  assert.match(schema.description, /Movement NOT_RECEIVED giữ PENDING/);
});

test('OpenAPI pagination and BIGINT schemas enforce exact canonical bounds including overflow and newline', () => {
  const params = spec.paths['/api/notifications'].get.parameters;
  assert.deepEqual(params.map(p => p.name), ['page', 'limit', 'status']);
  assert.deepEqual(params[0].schema, { type: 'integer', minimum: 1, maximum: 100000, default: 1 });
  assert.deepEqual(params[1].schema, { type: 'integer', minimum: 1, maximum: 100, default: 20 });
  const id = validator('NotificationId');
  for (const value of ['1', '9007199254740993', '9223372036854775807']) assert.equal(id(value), true, value);
  for (const value of ['0', '-1', '1.5', '1e3', '+1', '01', '', 'abc', '1\n', '1 ', '9223372036854775808', '9999999999999999999', 1]) assert.equal(id(value), false, String(value));
});

test('OpenAPI examples validate against response schemas; forbidden DTO mock/private fields fail schema validation', () => {
  for (const [path, method] of operations) {
    const response = spec.paths[path][method].responses[200].content['application/json'];
    const name = response.schema.$ref.split('/').at(-1); const validate = validator(name);
    assert.equal(validate(response.example), true, JSON.stringify(validate.errors));
  }
  const list = spec.paths['/api/notifications'].get.responses[200].content['application/json'].example;
  const validate = validator('NotificationListResponse');
  for (const key of ['recipientId', 'actorId', 'eventKey', 'href', 'isRead']) {
    const bad = structuredClone(list); bad.data[0][key] = key === 'isRead' ? false : 'private'; assert.equal(validate(bad), false, key);
  }
  assert.equal(validate({ success: true, data: { items: list.data, pagination: list.pagination } }), false);
});

test('OpenAPI success and error responses document all protected headers, including 401 Bearer challenge and Vary merge', () => {
  for (const [path, method] of operations) {
    const op = spec.paths[path][method];
    for (const status of ['200', '400', '401', '500', '503', ...(path.includes('{id}') ? ['404'] : [])]) {
      const response = op.responses[status]; assert.ok(response);
      for (const name of ['Cache-Control', 'Vary', 'Pragma', 'X-Content-Type-Options']) assert.ok(resolveRef(response.headers[name].$ref));
      assert.equal(resolveRef(response.headers['Cache-Control'].$ref).schema.const, 'private, no-store');
      if (status === '401') assert.equal(resolveRef(response.headers['WWW-Authenticate'].$ref).schema.const, 'Bearer');
    }
  }
});

test('Notification Postman reuses shared scripts/profiles/template and retains strict default write guards', () => {
  assert.equal(collection.variable, undefined); assert.equal(collection.auth.bearer[0].value, '{{accessToken}}');
  const existing = JSON.parse(readFileSync('postman/Backend-Authorization.postman_collection.json', 'utf8'));
  assert.deepEqual(collection.event, existing.event);
  const vars = new Map(environment.values.map(v => [v.key, v]));
  for (const key of ['notificationId', 'foreignNotificationId', 'missingNotificationId', 'notificationFirstReadAt']) {
    assert.equal(vars.get(key).enabled, true); assert.equal(vars.get(key).value, '');
  }
  for (const kind of ['Expired', 'Inactive', 'Unmapped']) {
    const profile = profiles.find(p => p.id === 'notification' + kind); assert.ok(profile);
    assert.equal(profile.defaultCredentials, undefined);
    for (const key of [profile.email, profile.password, ...profile.tokens]) {
      assert.equal(vars.get(key).value, ''); assert.equal(vars.get(key).type, 'secret');
    }
  }
  const items = collection.item.flatMap(folder => folder.item); assert.equal(items.length, 35);
  assert.ok(items.some(i => i.request.auth?.type === 'noauth'));
  assert.ok(items.some(i => i.request.auth?.bearer?.[0]?.value === '{{notificationExpiredToken}}'));
  for (const item of items) {
    assert.match(item.request.url.raw, /^\{\{baseUrl\}\}\/api\/notifications/);
    for (const event of item.event) new Script(event.script.exec.join('\n'));
    assert.ok(item.event.find(e => e.listen === 'test').script.exec.join('\n').includes('pm.response'));
  }
  const defaults = Object.fromEntries(environment.values.map(v => [v.key, v.value]));
  assert.equal(defaults.allowWriteTests, 'false'); assert.equal(defaults.databaseIsolatedConfirmed, 'false'); assert.equal(defaults.testTarget, 'unverified');
});
