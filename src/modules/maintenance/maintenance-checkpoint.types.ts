import {z} from 'zod';
import {businessDate} from './maintenance.calendar';
const id=z.string().max(19).regex(/^[1-9][0-9]*$/).refine(v=>v.length<=19&&/^[1-9][0-9]*$/.test(v)&&BigInt(v)<=BigInt('9223372036854775807'));
const rank=z.string().max(10).regex(/^(?:0|[1-9][0-9]*)$/).refine(v=>v.length<=10&&/^(?:0|[1-9][0-9]*)$/.test(v)&&BigInt(v)<=BigInt(2147483647));
const ordinal=z.number().int().min(0).max(2147483647),positive=ordinal.min(1);
const date=z.string().length(10).refine(v=>{try{businessDate(v);return true;}catch{return false;}});
const timestamp=z.string().length(27).regex(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{6}Z$/).refine(v=>{try{businessDate(v.slice(0,10));return true;}catch{return false;}});
export const checkpointBindingSchema=z.object({planId:id,assetId:id,operationId:id,pauseId:id,revisionId:id,baseLockVersion:id,rowVersion:id,revisionNo:positive,originalGenerationCursor:ordinal,pauseBusinessDate:date}).strict();
export type CheckpointBinding=z.infer<typeof checkpointBindingSchema>;
const pending=z.object({purpose:z.enum(['STORED_MAPPING','OWNER_GAP']),revisionId:id,targetSequenceNo:positive,targetPeriodId:id.nullable()}).strict();
const carry=z.object({rank,previousApplicableDate:date.nullable(),pauseFrom:date.nullable(),pauseThrough:date.nullable(),pending:pending.nullable()}).strict();
const coverage=z.object({kind:z.enum(['PARTIAL','COMPLETE_RANGE','CONTIGUOUS_PREFIX']),first:ordinal,last:ordinal,asOfDate:date}).strict();
const sentinel=z.enum(['PENDING','COMPLETE_RANGE']);
const sentinels=z.object({revisions:sentinel,periods:sentinel,pauses:sentinel,works:sentinel}).strict();
const base={schemaVersion:z.literal(1),binding:checkpointBindingSchema,carry,coverage,sentinels};
export const checkpointSchema=z.discriminatedUnion('stage',[
  z.object({...base,stage:z.literal('INITIAL'),position:z.object({}).strict()}).strict(),
  z.object({...base,stage:z.literal('REVISION_SCAN'),position:z.object({revisionNo:positive,id}).strict()}).strict(),
  z.object({...base,stage:z.literal('STORED_SCAN'),position:z.object({revisionId:id,sequenceNo:positive,id}).strict()}).strict(),
  z.object({...base,stage:z.literal('PAUSE_SCAN'),position:z.object({instant:timestamp,id}).strict()}).strict(),
  z.object({...base,stage:z.literal('RANK_SCAN'),position:z.object({revisionId:id,sequenceNo:positive,id}).strict()}).strict(),
  z.object({...base,stage:z.literal('OWNER_SCAN'),position:z.object({revisionId:id,sequenceNo:positive,id}).strict()}).strict(),
  z.object({...base,stage:z.literal('VERIFIED_RANGE'),position:z.object({throughSequenceNo:ordinal}).strict()}).strict()
]);
export type CheckpointData=z.infer<typeof checkpointSchema>;
