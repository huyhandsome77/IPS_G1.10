import './register.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Script, runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { responseContracts } from './contracts.mjs';
const load = createRequire(import.meta.url);
const { NextRequest } = load('next/server');
const { GET } = load('../../src/app/api/docs/route.ts');
const { CreateAllocationSchema, PatchAllocationSchema, HandoverSchema, ReceiptSchema } = load('../../src/modules/asset-allocation/allocation.schema.ts');
const yaml = load('js-yaml');
const source = readFileSync(new URL('../../docs/api/openapi.yaml', import.meta.url), 'utf8');
const spec = yaml.load(source);
const hash = createHash('sha256').update(source).digest('hex');
const groups = ['Asset Allocations', 'Asset Handovers', 'Receipt Confirmation', 'Allocation History'];
const inventory = [
  ['get', '/api/assets/eligible-for-allocation', groups[0]],
  ['post', '/api/allocations', groups[0]], ['get', '/api/allocations', groups[0]],
  ['get', '/api/allocations/{id}', groups[0]], ['patch', '/api/allocations/{id}', groups[0]],
  ['post', '/api/handovers', groups[1]], ['get', '/api/handovers', groups[1]],
  ['get', '/api/handovers/{id}', groups[1]], ['post', '/api/handovers/{id}/receipt', groups[2]],
  ['get', '/api/assets/{assetCode}/allocation-history', groups[3]],
];

test('Docs serves exactly the current YAML with no-store, content negotiation and fingerprint', async () => {
  for (const [suffix, accept] of [['?format=yaml', 'text/html'], ['?format=yml', 'text/html'], ['', 'application/yaml'], ['', 'text/yaml']]) {
    const response = await GET(new NextRequest(`http://localhost/api/docs${suffix}`, { headers: { accept } }));
    assert.equal(response.status, 200); assert.equal(await response.text(), source);
    assert.match(response.headers.get('content-type'), /text\/yaml/);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal(response.headers.get('x-openapi-sha256'), hash);
    assert.equal(response.headers.get('vary'), 'Accept');
  }
});

test('Docs HTML links all ten Sprint 3 operations under four groups and retains legacy groups', async () => {
  const response = await GET(new NextRequest('http://localhost/api/docs'));
  const html = await response.text();
  assert.equal(response.status, 200); assert.match(response.headers.get('content-type'), /text\/html/);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal(response.headers.get('x-openapi-sha256'), hash);
  for (const group of groups) assert.ok(html.includes(`data-sprint3-group="${group}"`));
  for (const [method, path, group] of inventory) {
    const operation = spec.paths[path][method];
    assert.ok(html.includes(`href="#/${encodeURIComponent(group)}/${operation.operationId}"`), operation.operationId);
    assert.ok(html.includes(`title="${method.toUpperCase()} ${path}"`));
  }
  for (const group of ['Assets', 'Categories', 'Models']) assert.ok(html.includes(`Resource: ${group}`));
  assert.ok(!html.includes('/cancel"'));
});

test('Docs inline bootstrap is syntactically valid, fetches versioned YAML and never injects identity', async () => {
  const html = await (await GET(new NextRequest('http://localhost/api/docs'))).text();
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length > 0);
  let config;
  const bundle = (value) => { config = value; return {}; };
  bundle.presets = { apis: {} }; bundle.plugins = { DownloadUrl: {} };
  const context = { window: {}, SwaggerUIBundle: bundle, SwaggerUIStandalonePreset: {} };
  for (const script of scripts) { new Script(script); runInNewContext(script, context); }
  context.window.onload();
  assert.equal(config.url, `/api/docs?format=yaml&v=${hash}`);
  assert.equal(config.deepLinking, true); assert.equal(config.filter, true);
  assert.equal(config.persistAuthorization, false); assert.equal(config.requestSnippetsEnabled, true);
  assert.equal(config.requestInterceptor, undefined);
  assert.ok(!html.includes('req.headers["x-user-id"]'));
});

test('OpenAPI has unique explicit operation IDs, four Sprint 3 tags and no 3.0 nullable keywords', () => {
  const ids = [];
  for (const item of Object.values(spec.paths)) for (const [method, operation] of Object.entries(item)) {
    if (!['get', 'post', 'patch', 'delete'].includes(method)) continue;
    assert.ok(operation.operationId); ids.push(operation.operationId);
  }
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ['getAssets', 'createAsset', 'getAssetById', 'updateAsset', 'deleteAsset', 'getCategories',
    'createCategory', 'getCategoryById', 'getModels', 'createModel', 'getModelById']) assert.ok(ids.includes(id));
  for (const [method, path, group] of inventory) {
    const op = spec.paths[path][method]; assert.deepEqual(op.tags, [group]);
    assert.match(op.summary, /[^\x00-\x7F]/); assert.ok(op.description.length > 100);
  }
  const walk = (value) => {
    if (!value || typeof value !== 'object') return;
    assert.ok(!Object.hasOwn(value, 'nullable'));
    for (const child of Object.values(value)) walk(child);
  };
  walk(spec);
  assert.ok(spec.openapi.startsWith('3.1.'));
});

test('Named business examples cover draft/submit, warnings, receipts, conflicts, history and combined search', () => {
  for (const name of ['S3EligibleGoodResponse', 'S3EligibleWarningResponse', 'S3EligibleUnknownResponse',
    'S3DepartmentAllocationRequest', 'S3IndividualAllocationRequest', 'S3DraftAllocationRequest', 'S3SubmitAllocationRequest',
    'S3PatchDraftRequest', 'S3SubmitHandoverRequest', 'S3ReceivedRequest', 'S3NotReceivedRequest',
    'S3RepeatReceiptExample', 'S3PendingConflictExample', 'S3NotEligibleExample', 'S3AllocationHistoryResponse', 'S3CombinedSearchResponse'])
    assert.ok(spec.components.examples[name]?.value, name);
  const received = spec.components.examples.S3ReceivedResponse.value.data;
  assert.equal(received.receiptResult, 'RECEIVED'); assert.equal(received.conditionAfter, 'BROKEN');
  assert.equal(received.asset.conditionStatus, 'GOOD');
  const refused = spec.components.examples.S3NotReceivedResponse.value.data;
  assert.equal(refused.status, 'CANCELLED'); assert.equal(refused.asset.lifecycleStatus, 'IN_STOCK');
  assert.equal(refused.receivedAt, null); assert.equal(refused.completedAt, null);
});

test('Business examples also satisfy current Zod requests and independent public DTO contracts', () => {
  for (const [names, schema] of [
    [['S3DepartmentAllocationRequest', 'S3IndividualAllocationRequest', 'S3DraftAllocationRequest', 'S3SubmitAllocationRequest'], CreateAllocationSchema],
    [['S3PatchDraftRequest'], PatchAllocationSchema], [['S3SubmitHandoverRequest'], HandoverSchema],
    [['S3ReceivedRequest', 'S3NotReceivedRequest'], ReceiptSchema],
    [['S3EligibleGoodResponse', 'S3EligibleWarningResponse', 'S3EligibleUnknownResponse'], responseContracts.eligible],
    [['S3IndividualAllocationResponse', 'S3DepartmentAllocationResponse', 'S3DraftAllocationResponse'], responseContracts.create],
    [['S3PatchedDraftResponse'], responseContracts.patch], [['S3PendingHandoverResponse'], responseContracts.handoverCreate],
    [['S3ReceivedResponse', 'S3NotReceivedResponse'], responseContracts.receipt],
    [['S3AllocationHistoryResponse'], responseContracts.history], [['S3CombinedSearchResponse'], responseContracts.assetSearch],
  ]) for (const name of names) assert.equal(schema.safeParse(spec.components.examples[name].value).success, true, name);
});
