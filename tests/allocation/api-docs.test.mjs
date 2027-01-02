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
const uiSource = readFileSync(new URL('../../public/api-docs.js', import.meta.url), 'utf8');
const docs = load('../../public/api-docs.js');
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

test('Docs HTML loads spec-driven navigation and versioned UI assets without a parallel endpoint catalog', async () => {
  const response = await GET(new NextRequest('http://localhost/api/docs'));
  const html = await response.text();
  assert.equal(response.status, 200); assert.match(response.headers.get('content-type'), /text\/html/);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal(response.headers.get('x-openapi-sha256'), hash);
  for (const id of ['docs-nav', 'docs-search', 'docs-workflow', 'docs-nav-toggle']) assert.ok(html.includes(`id="${id}"`));
  assert.match(html, /\/api-docs\.js\?v=[a-f0-9]{16}/);
  assert.match(html, /\/api-docs\.css\?v=[a-f0-9]{16}/);
  const catalog = docs.operations(spec);
  // Preserve the earlier groups while adding the Repair core + results/history contract.
  assert.equal(catalog.filter(op => !['Maintenance', 'Sửa chữa tài sản'].includes(op.tag)).length, 58);
  assert.equal(catalog.filter(op => op.tag === 'Maintenance').length, 28);
  assert.equal(catalog.filter(op => op.tag === 'Sửa chữa tài sản').length, 16);
  assert.equal(catalog.length, 102);
  assert.equal(docs.groups(spec, catalog).length, 18);
  assert.deepEqual(spec.paths['/api/assets/eligible-for-allocation'].get['x-required-permissions'], ['asset.allocation.create']);
  assert.equal(spec.paths['/api/assets/eligible-for-allocation'].get['x-implementation-status'], 'IMPLEMENTED');
  for (const [m, p] of [['patch', '/api/assets/{id}'], ['delete', '/api/assets/{id}'], ['post', '/api/categories'], ['post', '/api/models'], ['get', '/api/allocations/options']]) {
    assert.equal(spec.paths[p][m]['x-implementation-status'], 'BLOCKED_OR_DENIED', `${m} ${p}`);
  }
  for (const [method, path, group] of inventory) {
    const operation = spec.paths[path][method];
    assert.ok(catalog.some((op) => op.id === operation.operationId && op.path === path && op.method === method && op.tag === group));
    assert.ok(!html.includes(operation.operationId));
    assert.ok(!uiSource.includes(operation.operationId));
  }
  assert.ok(!html.includes('/cancel"'));
});

test('Docs bootstrap parses, uses the HTML spec URL and keeps identity and examples behavior', async () => {
  const html = await (await GET(new NextRequest('http://localhost/api/docs'))).text();
  const specUrl = html.match(/data-spec-url="([^"]+)"/)[1].replaceAll('&amp;', '&');
  let config;
  let onLoad;
  const bundle = (value) => { config = value; return {}; };
  bundle.presets = { apis: {} }; bundle.plugins = { DownloadUrl: {} };
  const node = { dataset: { specUrl }, addEventListener() {} };
  const context = { document: { getElementById: () => node }, window: {
    addEventListener(event, callback) { if (event === 'load') onLoad = callback; },
    SwaggerUIBundle: bundle, SwaggerUIStandalonePreset: {},
  } };
  new Script(uiSource); runInNewContext(uiSource, context); onLoad();
  assert.equal(config.url, `/api/docs?format=yaml&v=${hash}`);
  assert.equal(config.deepLinking, true); assert.equal(config.filter, false);
  assert.equal(config.defaultModelRendering, 'example'); assert.equal(config.docExpansion, 'list');
  assert.equal(config.defaultModelExpandDepth, 1);
  assert.equal(config.persistAuthorization, false); assert.equal(config.requestSnippetsEnabled, true);
  assert.equal(config.requestInterceptor, undefined);
  assert.ok(!uiSource.includes('x-user-id'));
});

test('Docs searches Vietnamese names, method and path, and orders only implemented groups by workflow', () => {
  const list = docs.operations(spec);
  assert.deepEqual(list.filter(op => docs.matches(op, 'POST /handovers receipt')).map(op => op.id), ['confirmAssetHandoverReceipt']);
  assert.ok(list.filter(op => docs.matches(op, 'du dieu kien')).some(op => op.id === 'listEligibleAllocationAssets'));
  assert.equal(list.filter(op => docs.matches(op, '/does-not-exist')).length, 0);
  const modules = docs.groups(spec, list);
  assert.deepEqual(modules.map(group => group.name), [
    'Authentication', 'Assets', ...groups, 'Categories', 'Models',
    'Asset Transfers', 'Asset Recoveries', 'Asset Location Changes', 'Movement History', 'Movement Operations',
    'Mã QR tài sản', 'Permission Administration', 'Notifications', 'Maintenance', 'Sửa chữa tài sản',
  ]);
  assert.deepEqual(modules[2].operations.map(op => op.id), ['listEligibleAllocationAssets', 'createAssetAllocation', 'listAssetAllocations', 'getAssetAllocation', 'updateAssetAllocationDraft', 'getAllocationOptions']);
  assert.equal(modules[2].label, 'Phân bổ tài sản');
  assert.equal(list.filter(op => ['Asset Transfers', 'Asset Recoveries', 'Asset Location Changes', 'Movement History', 'Movement Operations'].includes(op.tag)).length, 22);
});

test('Docs field tables derive references, nullability, defaults and conditional rules from real schemas', () => {
  const fields = docs.bodyFields(spec, { $ref: '#/components/schemas/S3CreateAllocation' });
  assert.equal(fields.find(f => f.name === 'assetId').required, true);
  assert.match(fields.find(f => f.name === 'assetId').description, /ID từ/);
  assert.equal(fields.find(f => f.name === 'departmentId').type, 'string | null');
  assert.equal(fields.find(f => f.name === 'departmentId').required, false);
  assert.equal(fields.find(f => f.name === 'departmentId').conditional, true);
  assert.match(fields.find(f => f.name === 'departmentId').description, /DEPARTMENT/);
  assert.match(fields.find(f => f.name === 'mode').description, /SUBMIT.*DRAFT.*SUBMIT/);
  assert.match(fields.find(f => f.name === 'handoverBy').description, /Bắt buộc.*SUBMIT/);
  const params = docs.parameterFields(spec, spec.paths['/api/allocations'].get.parameters, 'query');
  assert.match(params.find(f => f.name === 'page').description, /1/);
  assert.match(params.find(f => f.name === 'limit').description, /maximum: 100/);
  assert.deepEqual(docs.parameterFields(spec, [], 'path'), []);
  assert.deepEqual(docs.bodyFields(spec, undefined), []);
});

test('Integration workflow references actual operations and uses the same transaction throughout', () => {
  const list = docs.operations(spec);
  const steps = spec['x-workflow'].steps;
  for (const step of steps) {
    assert.ok(list.some(op => op.id === step.operationId));
    if (step.example) assert.ok(docs.resolve(spec, { $ref: step.example }).value);
  }
  for (const step of steps.slice(1, 5)) assert.match(step.output, /501/);
  for (const name of ['S3DraftAllocationResponse', 'S3PatchedDraftResponse', 'S3PendingHandoverResponse', 'S3ReceivedResponse'])
    assert.equal(spec.components.examples[name].value.data.id, '501');
  assert.equal(spec.components.examples.S3SubmitHandoverRequest.value.allocationId, '501');
  assert.equal(spec.components.examples.S3AllocationHistoryResponse.value.data.history[0].transactionId, '501');
  assert.match(spec['x-workflow'].note, /Backend.*nguồn.*actor.*timestamp/);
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
