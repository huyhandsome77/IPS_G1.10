import './register.mjs';
import { createRequire } from 'node:module';
const load = createRequire(import.meta.url);
const { z } = load('zod');
const id = z.string().regex(/^[1-9]\d*$/);
const time = z.iso.datetime();
const user = z.object({ id, fullName: z.string() });
const place = z.object({ departmentId: id.nullable(), locationId: id.nullable(), custodianId: id.nullable() });
export const assetContract = z.object({
  id, assetCode: z.string(), assetName: z.string(), serialNumber: z.string().nullable(), description: z.string().nullable(),
  lifecycleStatus: z.string(), conditionStatus: z.string(), receivedDate: z.string().nullable(), warrantyExpiryDate: z.string().nullable(),
  departmentId: id.nullable(), locationId: id.nullable(), custodianId: id.nullable(), createdBy: id,
  createdAt: time, updatedAt: time, model: z.object({ id, modelName: z.string(), category: z.object({ id, categoryName: z.string() }) }),
  specifications: z.array(z.object({ definitionId: id, key: z.string(), value: z.string().nullable() })),
});
export const searchContract = assetContract.extend({ allocationStatus: z.enum(['UNALLOCATED', 'PENDING_RECEIPT', 'ALLOCATED']), assignmentStartedAt: time.nullable() });
export const transactionContract = z.object({
  id, visibility: z.enum(['FULL', 'PERSONAL']), transactionCode: z.string(), transactionType: z.literal('ALLOCATION'), status: z.enum(['DRAFT', 'PENDING', 'COMPLETED', 'CANCELLED']),
  allocationType: z.enum(['INDIVIDUAL', 'DEPARTMENT']).nullable(), reason: z.string().nullable(),
  assetId: id, assetCode: z.string(), assetName: z.string(), from: place, to: place,
  createdBy: id, handoverBy: id.nullable(), respondedBy: id.nullable(), receivedBy: id.nullable(), completedBy: id.nullable(),
  creator: user, handover: user.nullable(), responder: user.nullable(), receiver: user.nullable(), completer: user.nullable(),
  createdAt: time, updatedAt: time, expectedHandoverAt: time.nullable(), respondedAt: time.nullable(), receivedAt: time.nullable(), completedAt: time.nullable(),
  receiptResult: z.enum(['RECEIVED', 'NOT_RECEIVED']).nullable(), receiptNote: z.string().nullable(),
  conditionAfter: z.enum(['GOOD', 'DEGRADED', 'BROKEN', 'UNKNOWN']).nullable(), designatedRecipient: user,
  items: z.array(z.object({ id, assetId: id, from: place, to: place, conditionAfter: z.string().nullable(), note: z.string().nullable() })).length(1),
});
const pagination = z.object({ page: z.number().int().positive(), limit: z.number().int().positive(), total: z.number().int().nonnegative(), totalPages: z.number().int().nonnegative() });
const paged = (data) => z.object({ success: z.literal(true), data, pagination });
export const responseContracts = {
  eligible: paged(z.array(z.object({ id, assetCode: z.string(), assetName: z.string(), conditionStatus: z.string(), lifecycleStatus: z.string(), model: z.object({ id }), category: z.object({ id }), location: z.object({ id }).nullable(), warnings: z.array(z.object({ code: z.string(), message: z.string() })) }))),
  list: paged(z.array(transactionContract)), handoverList: paged(z.array(transactionContract)),
  assetSearch: paged(z.array(searchContract)),
  history: paged(z.object({ assetCode: z.string(), namesAreCurrent: z.literal(true), history: z.array(transactionContract.extend({ transactionId: id, allocationEvents: z.array(z.object({ id, referenceId: id, changedBy: id.nullable(), oldValue: z.string().nullable(), newValue: z.string().nullable(), createdAt: time })) })) })),
};
for (const name of ['create', 'detail', 'patch', 'handoverCreate', 'handoverDetail', 'receipt'])
  responseContracts[name] = z.object({ success: z.literal(true), data: transactionContract });
