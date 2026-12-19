const now = new Date('2026-12-04T00:00:00Z');
const { matches, selectRows } = module.require('./where.cjs');
function fixture() {
  const calls = [];
  // Business unit tests isolate the emitter boundary. Real Core/database/event
  // behavior is verified by the Notification integration suites, not this stub.
  const notificationCalls = [];
  const notifications = { emitForBusinessEvent: async (tx, context) => {
    notificationCalls.push({ tx, context }); return { status: 'CREATED', notificationId: '1' };
  } };
  const state = {
    asset: { id: 101n, assetCode: 'TS101', assetName: 'Laptop', modelId: 12n, departmentId: null,
      locationId: 5n, custodianId: null, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD', deletedAt: null,
      model: { id: 12n, categoryId: 3n, modelCode: null, modelName: 'Model', category: { id: 3n, categoryCode: 'CAT', categoryName: 'Category' } },
      createdAt: now, updatedAt: now, specifications: [], createdBy: 10n,
      receivedDate: null, warrantyExpiryDate: null, serialNumber: null, description: null,
      transactionItems: [], location: { id: 5n, locationName: 'Warehouse' } },
    header: { id: 501n, transactionCode: 'PB-unit', transactionType: 'ALLOCATION', status: 'PENDING',
      allocationType: 'INDIVIDUAL', reason: null, createdBy: 10n, createdAt: now, updatedAt: now,
      handoverBy: 10n, expectedReceiverId: null, expectedHandoverAt: now, receiptResult: null, receiptNote: null,
      respondedBy: null, respondedAt: null, receivedBy: null, receivedAt: null, completedBy: null, completedAt: null,
      reconciledBy: null, reconciledAt: null, reconcileNote: null,
      cancelledBy: null, cancelledAt: null, cancelReason: null, exceptionCategory: null },
    item: { id: 601n, assetId: 101n, transactionId: 501n, fromDepartmentId: null, fromLocationId: 5n,
      fromCustodianId: null, toDepartmentId: null, toLocationId: 8n, toCustodianId: 15n, conditionAfter: null, note: null },
    pending: false, histories: [], receipts: [], extraAssets: [],
    users: [{ id: 10n, isActive: true, departmentId: 3n }, { id: 15n, isActive: true, departmentId: 3n }],
    departments: [{ id: 3n, isActive: true }], locations: [{ id: 5n, isActive: true }, { id: 8n, isActive: true }],
    historyRows: [{ id: 701n, assetId: 101n, referenceId: 501n, referenceType: 'ASSET_TRANSACTION', eventType: 'ALLOCATED',
      changedBy: 15n, oldValue: null, newValue: null, createdAt: now }],
  };
  const hydrate = () => ({ ...state.header, creator: { id: 10n, fullName: 'Creator' },
    handover: state.header.handoverBy ? { id: state.header.handoverBy, fullName: 'Handover' } : null,
    expectedReceiver: state.header.expectedReceiverId ? { id: state.header.expectedReceiverId, fullName: 'Expected Receiver' } : null,
    responder: state.header.respondedBy ? { id: state.header.respondedBy, fullName: 'Responder' } : null,
    receiver: state.header.receivedBy ? { id: state.header.receivedBy, fullName: 'Receiver' } : null,
    completer: state.header.completedBy ? { id: state.header.completedBy, fullName: 'Completer' } : null,
    items: [{ ...state.item, asset: { ...state.asset }, fromDepartment: null, toDepartment: null,
      fromLocation: { id: state.item.fromLocationId, locationName: 'Source' }, toLocation: { id: 8n, locationName: 'Destination' },
      fromCustodian: null, toCustodian: { id: 15n, fullName: 'Recipient' } }] });
  const tx = {
    $queryRaw: async (parts, ...values) => { calls.push(['lock', parts.join('?'), values]); return []; },
    user: { findFirst: async (q) => { calls.push(['user', q]); return state.users.find((r) => matches(r, q.where)) ?? null; } },
    department: { findFirst: async (q) => state.departments.find((r) => matches(r, q.where)) ?? null,
      findMany: async (q) => selectRows(state.departments, q) },
    location: { findFirst: async (q) => state.locations.find((r) => matches(r, q.where)) ?? null,
      findMany: async (q) => selectRows(state.locations, q) },
    asset: {
      findFirst: async (q) => { calls.push(['asset.findFirst', q]); return structuredClone(selectRows([state.asset, ...state.extraAssets], q)[0] ?? null); },
      findMany: async (q) => { calls.push(['asset.findMany', q]); return structuredClone(selectRows([state.asset, ...state.extraAssets], q)); },
      count: async (q) => { calls.push(['asset.count', q]); return [state.asset, ...state.extraAssets].filter((a) => matches(a, q.where)).length; },
      update: async ({ data }) => { calls.push(['asset.update', data]); Object.assign(state.asset, data); return structuredClone(state.asset); },
    },
    assetTransaction: {
      findFirst: async (q) => { calls.push(['header.findFirst', q]); return matches(hydrate(), q.where) ? hydrate() : null; },
      findMany: async (q) => { calls.push(['header.findMany', q]); return selectRows([hydrate()], q); },
      count: async (q) => { calls.push(['header.count', q]); return matches(hydrate(), q.where) ? 1 : 0; },
      create: async ({ data }) => { calls.push(['header.create', data]); const { items, ...header } = data;
        // Prisma skips undefined inputs; nullable DB values/defaults remain in place.
        Object.assign(state.header, Object.fromEntries(Object.entries(header).filter(([, v]) => v !== undefined)));
        Object.assign(state.item, items.create); return hydrate(); },
      update: async ({ data }) => { calls.push(['header.update', data]);
        Object.assign(state.header, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined))); return hydrate(); },
    },
    assetTransactionItem: {
      findMany: async (q) => { calls.push(['receipts', q]); return selectRows(state.receipts, q); },
      findFirst: async (q) => { calls.push(['pending', q]);
        const item = { id: 999n, assetId: state.asset.id, transaction: { id: 999n, status: 'PENDING', transactionType: 'ALLOCATION' } };
        return state.pending && matches(item, q.where) ? item : null; },
      update: async ({ data }) => { calls.push(['item.update', data]); Object.assign(state.item, data); return structuredClone(state.item); },
    },
    assetHistory: {
      create: async ({ data }) => { calls.push(['history.create', data]); state.histories.push(data); return data; },
      findMany: async (q) => { calls.push(['history.findMany', q]); return selectRows(state.historyRows, q); },
    },
  };
  const db = { ...tx, $transaction: async (fn, options) => {
    calls.push(['begin', options]);
    try { const result = await fn(tx); calls.push(['commit']); return result; }
    catch (error) { calls.push(['rejected']); throw error; }
  } };
  const scope = { assets: { id: { in: [101n] } }, transactions: { createdBy: 10n } };
  const policy = {
    authorize: async (client, actor, permission) => { calls.push(['authorize', client === tx ? 'tx' : 'db', actor, permission]); return scope; },
    validateDestination: async (...args) => { calls.push(['destination', ...args.slice(1)]); },
    validateHandover: async (...args) => { calls.push(['handover', ...args.slice(1)]); },
  };
  return { db, tx, policy, scope, calls, state, hydrate, notifications, notificationCalls };
}
module.exports = { fixture };
