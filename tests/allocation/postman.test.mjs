import './register.mjs';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Script, runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const yaml = require('js-yaml');
const read = name => JSON.parse(readFileSync(new URL(`../../postman/${name}`, import.meta.url), 'utf8'));
const collection = read('Asset-Allocation-Handover-API.postman_collection.json');
const environment = read('Asset-Allocation-Handover-API.postman_environment.json');
const spec = yaml.load(readFileSync(new URL('../../docs/api/openapi.yaml', import.meta.url), 'utf8'));
const schemas = require('../../src/modules/asset-allocation/allocation.schema.ts');
const items = collection.item.flatMap(folder => folder.item);
const byId = id => items.find(item => item.name.startsWith(id + ':'));
const source = (item, listen) => item.event.find(event => event.listen === listen).script.exec.join('\n');
const expectedStatus = item => Number(source(item, 'test').match(/pm\.response\.code === (\d+)/)[1]);
const operationPath = item => {
  const parts = item.request.url.path;
  const matches = Object.keys(spec.paths).filter(path => spec.paths[path][item.request.method.toLowerCase()])
    .filter(path => {
      const candidate = path.slice(1).split('/');
      return candidate.length === parts.length && candidate.every((part, i) => /^\{\w+\}$/.test(part) || part === parts[i]);
    }).sort((a, b) => (a.match(/\{/g)?.length ?? 0) - (b.match(/\{/g)?.length ?? 0));
  assert.ok(matches.length, item.name);
  return matches[0].slice(1);
};
const values = Object.fromEntries(environment.values.map(({ key, value }) => [key, value]));
const fixtures = {
  ...values, accessToken: 'offline-read-token', creatorAccessToken: 'offline-creator-token',
  handoverAccessToken: 'offline-handover-token', recipientAccessToken: 'offline-recipient-token',
  assetId: '101', assetCode: 'TS101', secondAssetId: '102', secondAssetCode: 'TS102',
  departmentId: '3', custodianId: '15', locationId: '8', handoverBy: '10', categoryId: '3', modelId: '12',
  expectedHandoverAt: '2026-12-07T02:00:00Z', draftAllocationId: '501',
  draftAllocationCode: 'PB-00000000-0000-4000-8000-000000000501', directSubmitAllocationId: '502',
  directSubmitAllocationCode: 'PB-00000000-0000-4000-8000-000000000502',
  directSubmitConditionStatus: 'GOOD', unsentAllocationId: '503', testRunId: 'offline-run',
};
function context(input, item) {
  const store = new Map(Object.entries(input));
  const skipped = new Error('SKIPPED');
  const pm = {
    variables: { get: key => store.get(key), set: (key, val) => store.set(key, val), replaceIn: () => 'offline-run' },
    environment: { set: (key, val) => store.set(key, val), unset: key => store.delete(key) },
    request: { method: item.request.method, auth: item.request.auth }, execution: { skipRequest() { throw skipped; } },
  };
  return { store, skipped, pm, console: { warn() {} }, URL };
}
const guard = collection.event[0].script.exec.join('\n');
function runPost(item, data, input = fixtures, status = expectedStatus(item)) {
  const ctx = input.pm ? input : context(input, item);
  ctx.pm.test = (_name, callback) => callback();
  const responseHeaders = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    vary: 'Authorization',
    ...(status === 401 ? { 'www-authenticate': 'Bearer' } : {}),
  };
  ctx.pm.response = { code: status, headers: { get: (k) => responseHeaders[String(k).toLowerCase()] ?? null }, json: () => data };
  runInNewContext(source(item, 'test'), ctx);
  return ctx.store;
}
const substitute = value => value.replace(/\{\{(\w+)\}\}/g, (_match, key) => fixtures[key]);

test('Postman covers exactly ten implemented Sprint 3 endpoints with valid scripts and declared variables', () => {
  assert.equal(collection.item.length, 10);
  const covered = new Set(); const names = new Set();
  const keys = new Set(environment.values.map(v => v.key));
  for (const item of items) {
    const signature = item.request.method.toLowerCase() + ' /' + operationPath(item);
    const [method, path] = signature.split(' ');
    assert.ok(spec.paths[path]?.[method], signature);
    covered.add(signature);
    assert.ok(!names.has(item.name)); names.add(item.name);
    for (const event of item.event) new Script(event.script.exec.join('\n'), { filename: item.name });
    for (const [, key] of JSON.stringify(item).matchAll(/\{\{(\w+)\}\}/g)) assert.ok(keys.has(key), key);
    assert.ok(!item.request.header.some(header => header.key.toLowerCase() === 'x-user-id'));
    assert.ok(!/pm\.sendRequest|setNextRequest|eval\(/.test(JSON.stringify(item.event)));
    const parsed = new URL(item.request.url.raw.replace('{{baseUrl}}', 'http://localhost:3000'));
    assert.deepEqual([...parsed.searchParams], (item.request.url.query ?? []).map(p => [p.key, p.value]));
  }
  assert.equal(covered.size, 10);
  new Script(guard);
  assert.equal(collection.auth.type, 'bearer');
  assert.equal(byId('PC-EL-05').request.auth.type, 'noauth');
  assert.equal(values.allowWriteTests, 'false'); assert.equal(values.databaseIsolatedConfirmed, 'false');
  for (const variable of environment.values.filter(v => /Token$/.test(v.key))) {
    assert.equal(variable.value, ''); assert.equal(variable.type, 'secret');
  }
});

test('Postman bodies, path IDs and query examples agree with runtime Zod validation', () => {
  const bodies = { 'post /api/allocations': schemas.CreateAllocationSchema, 'patch /api/allocations/{id}': schemas.PatchAllocationSchema,
    'post /api/handovers': schemas.HandoverSchema, 'post /api/handovers/{id}/receipt': schemas.ReceiptSchema };
  for (const item of items) {
    const path = '/' + operationPath(item);
    if (item.request.body) {
      const result = bodies[item.request.method.toLowerCase() + ' ' + path].safeParse(JSON.parse(substitute(item.request.body.raw)));
      assert.equal(result.success, expectedStatus(item) !== 400, item.name);
      if (item.name.startsWith('PC-RC-03')) assert.ok(result.error.issues.some(issue => issue.message === 'RECEIPT_NOTE_REQUIRED'));
    } else if (item.request.url.path.at(-1) === '0') {
      assert.equal(schemas.IdSchema.safeParse('0').success, false);
      assert.equal(expectedStatus(item), 400);
    } else {
      const query = item.request.url.query ?? [];
      const duplicate = new Set(query.map(p => p.key)).size !== query.length;
      const parser = path.endsWith('allocation-history') ? schemas.HistoryQuerySchema :
        path.endsWith('eligible-for-allocation') ? schemas.EligibleQuerySchema : schemas.AllocationQuerySchema;
      const result = parser.safeParse(Object.fromEntries(query.map(p => [p.key, substitute(p.value)])));
      assert.equal(duplicate || !result.success, expectedStatus(item) === 400, item.name);
    }
  }
});

test('Every Postman write is blocked by default and each isolation control fails closed', () => {
  const writes = items.filter(item => ['POST', 'PATCH'].includes(item.request.method));
  for (const item of writes) {
    const ctx = context(values, item);
    assert.throws(() => runInNewContext(guard, ctx), error => error === ctx.skipped, item.name);
  }
  const allowed = { ...fixtures, allowWriteTests: 'true', databaseIsolatedConfirmed: 'true', testTarget: 'isolated-test', isolatedTestBaseUrl: 'http://localhost:3000' };
  const item = byId('PC-CR-01');
  for (const change of [{ allowWriteTests: 'false' }, { databaseIsolatedConfirmed: 'false' }, { testTarget: 'unverified' },
    { isolatedTestBaseUrl: 'http://localhost:3005' }, { baseUrl: 'https://shared.invalid' }, { baseUrl: 'invalid' },
    { baseUrl: 'http://remote.invalid', isolatedTestBaseUrl: 'http://remote.invalid' },
    { baseUrl: 'https://test.invalid/api', isolatedTestBaseUrl: 'https://test.invalid/api' },
    { baseUrl: 'https://user:pass@test.invalid', isolatedTestBaseUrl: 'https://user:pass@test.invalid' }]) {
    const ctx = context({ ...allowed, ...change }, item);
    assert.throws(() => runInNewContext(guard, ctx), error => error === ctx.skipped);
  }
  for (const item of writes) runInNewContext(guard, context(allowed, item));
  // Bearer prefix pasted accidentally into token variables must fail closed (skip)
  const readItem = byId('PC-EL-01');
  const badBearerCtx = context({ ...fixtures, accessToken: 'Bearer eyJ.bad.token' }, readItem);
  assert.throws(() => runInNewContext(guard, badBearerCtx), error => error === badBearerCtx.skipped);
  // PC-EL-05 (noauth) runs even if accessToken has Bearer prefix and checks 401 + WWW-Authenticate: Bearer
  runInNewContext(guard, context({ ...fixtures, accessToken: 'Bearer eyJ.bad.token' }, byId('PC-EL-05')));
  runPost(byId('PC-EL-05'), { success: false, error: { code: 'AUTH_REQUIRED' } }, fixtures, 401);
  const oldRuntime = context(values, item); delete oldRuntime.pm.execution;
  assert.throws(() => runInNewContext(guard, oldRuntime), /skipRequest/);
});

test('Postman skips missing fixtures before request and rejects reused asset fixtures before SUBMIT', () => {
  const item = byId('PC-CR-02');
  for (const change of [{ creatorAccessToken: '' }, { expectedHandoverAt: '' }, { secondAssetId: '{{missing}}' }, { secondAssetId: fixtures.assetId }]) {
    const ctx = context({ ...fixtures, ...change }, item);
    assert.throws(() => runInNewContext(source(item, 'prerequest'), ctx), error => error === ctx.skipped);
  }
  const ctx = context(fixtures, item);
  runInNewContext(source(item, 'prerequest'), ctx);
  assert.equal(ctx.store.has('directSubmitAllocationId'), false);
  assert.equal(ctx.store.has('directSubmitAllocationCode'), false);
  assert.equal(ctx.store.has('directSubmitConditionStatus'), false);
});

test('Saved response examples satisfy schemas and assertions; wrong state never persists IDs', () => {
  const Ajv = require('ajv'); const ajv = new Ajv({ allErrors: true, logger: false });
  const saved = items.filter(item => item.response.length);
  assert.equal(saved.length, 6);
  for (const item of saved) {
    const response = item.response[0]; const data = JSON.parse(response.body);
    const operation = spec.paths['/' + operationPath(item)][item.request.method.toLowerCase()];
    const schema = operation.responses[response.code].content['application/json'].schema;
    const validate = ajv.compile({ ...schema, components: spec.components });
    assert.ok(validate(data), item.name + ': ' + JSON.stringify(validate.errors));
    for (const parameter of item.request.url.query ?? []) if (['page', 'limit'].includes(parameter.key))
      assert.equal(data.pagination[parameter.key], Number(parameter.value), item.name);
    const input = { ...fixtures };
    runPost(item, data, input);
    if (item.name.startsWith('PC-CR-01')) {
      const ctx = context(input, item);
      runInNewContext(source(item, 'prerequest'), ctx);
      assert.equal(ctx.store.has('draftAllocationId'), false);
      const wrong = structuredClone(data); wrong.data.status = 'PENDING';
      assert.throws(() => runPost(item, wrong, ctx), /DRAFT/);
      assert.equal(ctx.store.has('draftAllocationId'), false);
    }
  }
});

test('Business assertions reject auth blockers, empty filter proof, duplicate history and condition overwrites', () => {
  for (const id of ['PC-CR-01', 'PC-RC-04', 'PC-LS-01']) {
    assert.throws(() => runPost(byId(id), { success: false, error: { code: 'AUTHORIZATION_NOT_CONFIGURED' } }, fixtures, 403), /HTTP status/);
  }
  assert.throws(() => runPost(byId('PC-LS-02'), { success: true, data: [], pagination: { page: 1, limit: 5, total: 0, totalPages: 0 } }), /Thiếu phiếu/);
  const receipt = JSON.parse(byId('PC-RC-04').response[0].body);
  receipt.data.asset.conditionStatus = 'BROKEN';
  assert.throws(() => runPost(byId('PC-RC-04'), receipt), /ghi đè/);
  const history = JSON.parse(byId('PC-HI-01').response[0].body);
  history.data.assetCode = fixtures.secondAssetCode;
  history.data.history[0].allocationEvents.push(structuredClone(history.data.history[0].allocationEvents[0]));
  assert.throws(() => runPost(byId('PC-HI-01'), history), /một ALLOCATED/);
});

test('Asset Management inherits Bearer auth, excludes legacy identity headers, includes 401 test and keeps Docs public', () => {
  const legacy = read('Asset-Management-API.postman_collection.json');
  const env = read('Asset-Management-Development.postman_environment.json');
  assert.equal(legacy.auth.type, 'bearer');
  assert.equal(legacy.auth.bearer[0].value, '{{accessToken}}');
  assert.ok(!env.values.some(variable => variable.key === 'testUserId'));
  const token = env.values.find(variable => variable.key === 'accessToken');
  assert.equal(token.value, ''); assert.equal(token.type, 'secret');
  const legacyItems = legacy.item.flatMap(folder => folder.item);
  assert.ok(legacyItems.some(item => item.name.startsWith('PC-LS-07:')), 'Expected 401 no-Bearer test case');
  for (const item of legacyItems) {
    assert.ok(!item.request.header.some(header => /^(x-user-id|authorization)$/i.test(header.key)));
    if (item.request.url.path[1] === 'docs' || item.name.startsWith('PC-LS-07:')) assert.equal(item.request.auth.type, 'noauth');
    else assert.equal(item.request.auth, undefined);
    for (const event of item.event ?? []) new Script(event.script.exec.join('\n'));
  }
});

test('Asset Management skips blocked creates and missing identity, while public Docs and 401 no-auth test remain runnable', () => {
  const legacy = read('Asset-Management-API.postman_collection.json');
  const source = legacy.event[0].script.exec.join('\n');
  const items = legacy.item.flatMap(folder => folder.item);
  function run(item, input = {}) {
    const ctx = context({ baseUrl: 'http://localhost:3000', ...input }, item);
    ctx.pm.request.url = { toString: () => item.request.url.raw };
    return { ctx, execute: () => runInNewContext(source, ctx) };
  }
  for (const item of items.filter(item => item.request.method === 'POST')) {
    const { ctx, execute } = run(item, { accessToken: 'offline.token.signature' });
    assert.throws(execute, error => error === ctx.skipped);
  }
  const list = items.find(item => item.name.startsWith('PC-LS-01:'));
  for (const accessToken of ['', 'Bearer offline.token.signature', 'api-key']) {
    const { ctx, execute } = run(list, { accessToken });
    assert.throws(execute, error => error === ctx.skipped);
  }
  run(list, { accessToken: 'offline.token.signature' }).execute();
  for (const item of items.filter(item => item.request.url.path[1] === 'docs' || item.name.startsWith('PC-LS-07:'))) run(item).execute();
  const lookup = items.find(item => item.name.startsWith('PC-LK-02:'));
  const { ctx, execute } = run(lookup, { accessToken: 'offline.token.signature', assetCode: 'TS101' });
  execute(); assert.equal(ctx.store.get('lowercaseAssetCode'), 'ts101');
  const detail = items.find(item => item.name.startsWith('PC-DT-01:'));
  const missing = run(detail, { accessToken: 'offline.token.signature' });
  assert.throws(missing.execute, error => error === missing.ctx.skipped);
});

test('Auth Postman routes, Bearer auth and credential variables match the runtime contract in both environments', () => {
  const auth = read('Auth-API.postman_collection.json');
  const {
    RegisterSchema,
    LoginSchema,
    ForgotPasswordSchema,
    ResetPasswordSchema,
    ChangePasswordSchema,
    RefreshSchema,
  } = require('../../src/modules/auth/auth.schema.ts');
  assert.equal(auth.auth.type, 'bearer');
  assert.equal(auth.auth.bearer[0].value, '{{accessToken}}');
  assert.equal(auth.item.length, 11);
  const sampleValues = {
    registerUsername: 'nvqlts.demo',
    registerFullName: 'Nguyen Van A',
    registerEmail: 'nvqlts.demo@example.invalid',
    registerPhone: '0901234567',
    registerPassword: 'Valkyrie#9427!',
    authEmail: 'user@example.invalid',
    authIdentifier: 'nvqlts.demo',
    authPassword: 'Valkyrie#9427!',
    newAuthPassword: 'Obsidian@7381$',
    recoveryTokenHash: 'valid-recovery-token-hash-123456',
    refreshToken: 'offline-refresh',
  };
  for (const item of auth.item) {
    const path = '/' + item.request.url.path.join('/');
    assert.ok(spec.paths[path]?.[item.request.method.toLowerCase()], `Missing OpenAPI route for ${path}`);
    const endpoint = item.request.url.path.at(-1);
    if (['register', 'login', 'forgot-password', 'reset-password', 'refresh'].includes(endpoint)) {
      assert.equal(item.request.auth.type, 'noauth');
      if (!item.name.includes('400')) {
        const body = JSON.parse(item.request.body.raw.replace(/\{\{(\w+)\}\}/g, (_match, key) => sampleValues[key]));
        const schema = {
          register: RegisterSchema,
          login: LoginSchema,
          'forgot-password': ForgotPasswordSchema,
          'reset-password': ResetPasswordSchema,
          refresh: RefreshSchema,
        }[endpoint];
        assert.ok(schema.safeParse(body).success, `Postman body invalid for ${item.name}`);
      }
    } else if (item.name.includes('401')) {
      assert.equal(item.request.auth.type, 'noauth');
    } else {
      assert.equal(item.request.auth.type, 'bearer');
      assert.equal(item.request.auth.bearer[0].value, '{{accessToken}}');
      if (endpoint === 'change-password') {
        const body = JSON.parse(item.request.body.raw.replace(/\{\{(\w+)\}\}/g, (_match, key) => sampleValues[key]));
        assert.ok(ChangePasswordSchema.safeParse(body).success, `Postman body invalid for ${item.name}`);
      }
    }
    for (const event of item.event) new Script(event.script.exec.join('\n'));
    for (const filename of ['Asset-Management-Development.postman_environment.json', 'Asset-Allocation-Handover-API.postman_environment.json']) {
      const environment = read(filename);
      for (const key of ['accessToken','authPassword','refreshToken']) {
        const variable = environment.values.find(v => v.key === key);
        assert.equal(variable.type, 'secret'); assert.equal(variable.value, '');
      }
    }
  }
});
