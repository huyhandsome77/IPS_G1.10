// Caller-owned transaction only. No ORM global client, writes or network calls.
import { Prisma } from "@prisma/client";
import { AppError, ConflictError, NotFoundError } from "../../lib/errors";
import { MaintenanceAuthorization } from "./maintenance-authorization";
import { MaintenancePlanRepository, assertMaintenanceTransaction } from "./maintenance-plan.repository";
import { entityId, type Actor, type MaintenanceTx } from "./maintenance-plan.types";
import { businessDate, coordinate } from "./maintenance.calendar";
import { MetadataIncomplete, type MetadataBinding, type MetadataBudget, type MetadataMetrics, type MetadataRequest,
  type RevisionFact, type PauseFact, type PeriodFact, type HoleFact, type OperationFact, type Page, type RevisionKey, type PauseKey, type PeriodKey } from "./maintenance-metadata.types";
import type {CheckpointData} from './maintenance-checkpoint.types';

const seal = Object.freeze({});
const notFound = () => new NotFoundError("Maintenance resource not found.", "MAINTENANCE_NOT_FOUND");
const equal = (a: unknown, b: unknown) => JSON.stringify(a, (_, v: unknown) => typeof v === "bigint" ? v.toString() : v) === JSON.stringify(b, (_, v: unknown) => typeof v === "bigint" ? v.toString() : v);
function validBudget(b: MetadataBudget) {
  const fields:readonly (keyof MetadataBudget)[]=['pageSize','maxFacts','maxQueries','maxPayloadBytes','maxCalendarProbes','maxResidentFacts','maxDurationMs','statementTimeoutMs'];
  if (!b || fields.some(k=>!Object.hasOwn(b,k)) || Object.values(b).some(v => !Number.isSafeInteger(v) || v < 1) || Object.keys(b).length !== fields.length
    || b.pageSize > b.maxResidentFacts || b.statementTimeoutMs > b.maxDurationMs || b.maxDurationMs > 30000)
    throw new AppError("Explicit bounded Maintenance budgets required.", 400, "VALIDATION_ERROR");
  return Object.freeze({ ...b });
}
function meterTransaction(source:MaintenanceTx,b:MetadataBudget,started:number) {
  const metrics:MetadataMetrics={queries:0,rowsReturned:0,payloadBytes:0,pages:0,maxPageSize:0,maxResidentFacts:0,calendarProbes:0,virtualSlots:BigInt(0),maxObservedHeapBytes:0,maxStatementMs:0,elapsedMs:0};
  const meter:{metrics:MetadataMetrics;failure:MetadataIncomplete|null}={metrics,failure:null};
  async function execute(action:()=>PromiseLike<unknown>) {
    const stop=()=>{const failure=new MetadataIncomplete('SEARCH_BUDGET');meter.failure=failure;throw failure;};
    if(++metrics.queries>b.maxQueries||performance.now()-started>b.maxDurationMs)stop();
    const start=performance.now(),result=await action();metrics.maxStatementMs=Math.max(metrics.maxStatementMs,performance.now()-start);
    metrics.rowsReturned+=Array.isArray(result)?result.length:result===null?0:1;
    metrics.payloadBytes+=Buffer.byteLength(JSON.stringify(result,(_,v:unknown)=>typeof v==='bigint'?v.toString():v)??'','utf8');
    metrics.maxObservedHeapBytes=Math.max(metrics.maxObservedHeapBytes,process.memoryUsage().heapUsed);
    if(metrics.rowsReturned>b.maxFacts||metrics.payloadBytes>b.maxPayloadBytes||performance.now()-started>b.maxDurationMs)stop();return result;
  }
  // Transparent accounting of actual existing authorization calls, including
  // recursive scope queries. It changes no SQL predicates, grants or results.
  const tx=new Proxy(source,{get(target,key,receiver){
    const value=Reflect.get(target,key,receiver);
    if(typeof key==='string'&&/^\$(queryRaw|executeRaw)/.test(key)&&typeof value==='function')return(...args:unknown[])=>execute(()=>Reflect.apply(value,target,args));
    if(['user','asset','department','location','maintenancePlan'].includes(String(key))&&value&&typeof value==='object')return new Proxy(value,{get(delegate,method){const fn=Reflect.get(delegate,method);return typeof fn==='function'?(...args:unknown[])=>execute(()=>Reflect.apply(fn,delegate,args)):fn;}});
    return value;
  }});
  return Object.assign(meter,{tx});
}
function int(value: number, zero = false) {
  if (!Number.isInteger(value) || value < (zero ? 0 : 1) || value > 2147483647) throw new MetadataIncomplete("INCONSISTENT_FACTS");
  return value;
}
function instant(value: string) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{6}Z$/.test(value)) throw new MetadataIncomplete("INCONSISTENT_FACTS");
  businessDate(value.slice(0, 10)); return value;
}
const revisionColumns = Prisma.sql`r.id,r.plan_id AS "planId",r.revision_no AS "revisionNo",r.anchor_date::text AS "anchorDate",
  r.interval_value AS "intervalValue",r.interval_unit AS "intervalUnit",r.effective_from::text AS "effectiveFrom",
  r.effective_sequence_no AS "effectiveSequenceNo",r.first_occurrence_index AS "firstOccurrenceIndex"`;
type SqlRevision = { id: bigint; planId: bigint; revisionNo: number; anchorDate: string; intervalValue: number;
  intervalUnit: "DAY" | "WEEK" | "MONTH" | "YEAR"; effectiveFrom: string; effectiveSequenceNo: number; firstOccurrenceIndex: number };
const revisionFact = (r: SqlRevision): RevisionFact => Object.freeze({ id: r.id, planId: r.planId, revisionNo: r.revisionNo,
  anchorDate: businessDate(r.anchorDate), interval: Object.freeze({ unit: r.intervalUnit, value: r.intervalValue }),
  effectiveFrom: businessDate(r.effectiveFrom), effectiveSequenceNo: BigInt(r.effectiveSequenceNo), firstOccurrenceIndex: BigInt(r.firstOccurrenceIndex) });
async function rootFacts(tx: MaintenanceTx, planId: bigint) {
  const [r] = await tx.$queryRaw<Array<{ version: bigint; state: string; originalCursor: number; revisionId: bigint; revisionNo: number; today: string }>>`
    SELECT p.lock_version AS version,p.status AS state,p.generation_cursor_sequence_no AS "originalCursor",r.id AS "revisionId",r.revision_no AS "revisionNo",
    (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS today FROM public.maintenance_plans p
    JOIN LATERAL(SELECT id,revision_no FROM public.maintenance_plan_revisions WHERE plan_id=p.id ORDER BY revision_no DESC LIMIT 1) r ON true WHERE p.id=${planId}`;
  if (!r) throw new MetadataIncomplete("INCOMPLETE_CONTEXT"); return r;
}
async function readOperation(tx: MaintenanceTx, planId: bigint, operationId: bigint, lock = false): Promise<OperationFact | null> {
  const rows = await tx.$queryRaw<OperationFact[]>(Prisma.sql`SELECT id,plan_id AS "planId",pause_id AS "pauseId",revision_id AS "revisionId",
    base_lock_version AS "baseLockVersion",row_version AS "rowVersion",revision_no AS "revisionNo",original_generation_cursor AS "originalCursor",
    classified_through_sequence_no AS "classifiedThrough",phase,pause_business_date::text AS "pauseDate",verification_cursor AS "verificationCursor",context_certificate AS certificate
    FROM public.maintenance_resume_operations WHERE id=${operationId} AND plan_id=${planId} ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`);
  return rows[0] ?? null;
}
type Origin = { xid: string; pid: number; isolation: string };
async function origin(tx: MaintenanceTx) {
  const [v] = await tx.$queryRaw<Origin[]>`SELECT txid_current()::text AS xid,pg_backend_pid() AS pid,current_setting('transaction_isolation') AS isolation`;
  return v;
}

class MetadataSession {
  readonly #tx: MaintenanceTx;
  readonly #origin: Origin;
  readonly #actor: Actor;
  readonly #budget: MetadataBudget;
  readonly #started: number;
  readonly #operation: OperationFact | null;
  readonly #metrics: MetadataMetrics;
  readonly #meter:ReturnType<typeof meterTransaction>;
  readonly binding: MetadataBinding;
  constructor(token: object, tx: MaintenanceTx, actor: Actor, binding: MetadataBinding, ticket: Origin, b: MetadataBudget, operation: OperationFact | null, started: number, meter:ReturnType<typeof meterTransaction>) {
    if (token !== seal) throw new MetadataIncomplete("INCOMPLETE_CONTEXT");
    this.#tx=tx; this.#actor=Object.freeze({id:actor.id}); this.binding=Object.freeze(binding); this.#origin=ticket; this.#budget=b;this.#operation=operation;this.#started=started;
    this.#meter=meter;this.#metrics=meter.metrics;Object.freeze(this);
  }
  static valid(v: unknown): v is MetadataSession { return v instanceof MetadataSession && #tx in v; }
  metrics(): Readonly<MetadataMetrics> { return Object.freeze({...this.#metrics,elapsedMs:performance.now()-this.#started}); }
  operation(): OperationFact | null { return this.#operation === null ? null : Object.freeze(structuredClone(this.#operation)); }
  #time() {
    this.#metrics.elapsedMs=performance.now()-this.#started;
    this.#metrics.maxObservedHeapBytes=Math.max(this.#metrics.maxObservedHeapBytes,process.memoryUsage().heapUsed);
    if(this.#metrics.elapsedMs>this.#budget.maxDurationMs)throw new MetadataIncomplete("SEARCH_BUDGET");
  }
  chargeProbes(n: number, slots=BigInt(0)) {
    if(!Number.isSafeInteger(n)||n<0||slots<BigInt(0))throw new MetadataIncomplete("INCONSISTENT_FACTS");
    this.#metrics.calendarProbes+=n;this.#metrics.virtualSlots+=slots;
    if(this.#metrics.calendarProbes>this.#budget.maxCalendarProbes)throw new MetadataIncomplete("SEARCH_BUDGET");this.#time();
  }
  async #query<T>(sql: Prisma.Sql): Promise<T[]> {
    this.#time();const rows=await this.#tx.$queryRaw<T[]>(sql);this.#time();return rows;
  }
  async assertCurrent() {
    try{
    const ticket=await this.#query<Origin>(Prisma.sql`SELECT txid_current()::text AS xid,pg_backend_pid() AS pid,current_setting('transaction_isolation') AS isolation`);
    if(!equal(ticket[0],this.#origin)||ticket[0]?.isolation!=='read committed')throw new MetadataIncomplete("SNAPSHOT_DRIFT");
    const r=await rootFacts(this.#tx,this.binding.planId);
    if(r.version!==this.binding.version||r.state!==this.binding.state||r.originalCursor!==this.binding.originalCursor||r.revisionId!==this.binding.revisionId||r.revisionNo!==this.binding.revisionNo||r.today!==this.binding.today)
      throw new MetadataIncomplete("SNAPSHOT_DRIFT");
    if(this.#operation){const op=await readOperation(this.#tx,this.binding.planId,this.#operation.id);if(!op||!equal(op,this.#operation))throw new MetadataIncomplete("SNAPSHOT_DRIFT");}
    else{const live=await this.#query<{id:bigint}>(Prisma.sql`SELECT id FROM public.maintenance_resume_operations WHERE plan_id=${this.binding.planId} AND phase IN ('VERIFYING','PREPARING','CLASSIFYING','READY') LIMIT 1`);if(live.length)throw new MetadataIncomplete('SNAPSHOT_DRIFT');}
    const auth=new MaintenanceAuthorization(),scope=await auth.authorize(this.#tx,this.#actor,'maintenance.plan.manage');
    const asset=await auth.assertAsset(this.#tx,this.binding.assetId,scope);if(asset.lifecycleStatus==='RETIRED')throw new ConflictError('Maintenance asset is retired.','INVALID_STATE');
    this.#time();
    }catch(error){throw this.#meter.failure??error;}
  }
  async #page<T,K>(rows: T[], key: (v:T)=>K):Promise<Page<T,K>> {
    const more=rows.length>this.#budget.pageSize,items=more?rows.slice(0,this.#budget.pageSize):rows;
    this.#metrics.pages++;this.#metrics.maxPageSize=Math.max(this.#metrics.maxPageSize,items.length);
    // Three concurrent page iterators plus their look-aheads; deliberately
    // conservative logical bound, distinct from sampled process heap usage.
    this.#metrics.maxResidentFacts=Math.max(this.#metrics.maxResidentFacts,8*(rows.length+1));
    if(this.#metrics.maxResidentFacts>this.#budget.maxResidentFacts)throw new MetadataIncomplete('SEARCH_BUDGET');
    const last=items.at(-1);return Object.freeze({completeness:more?'PARTIAL_PAGE':'COMPLETE_KEY_RANGE',binding:this.binding,items:Object.freeze(items),next:more&&last!==undefined?key(last):null});
  }
  async revisions(after: RevisionKey|null):Promise<Page<RevisionFact,RevisionKey>> {
    if(after){int(after.revisionNo);entityId(after.id);}await this.#alive();
    const rows=await this.#query<SqlRevision>(Prisma.sql`SELECT ${revisionColumns} FROM public.maintenance_plan_revisions r
      WHERE r.plan_id=${this.binding.planId} AND (r.revision_no,r.id)>(${after?.revisionNo??0},${after?.id??BigInt(0)}) ORDER BY r.revision_no,r.id LIMIT ${this.#budget.pageSize+1}`);
    return this.#page(rows.map(revisionFact),v=>({revisionNo:v.revisionNo,id:v.id}));
  }
  async pauses(after:PauseKey|null):Promise<Page<PauseFact,PauseKey>> {
    if(after){instant(after.instant);entityId(after.id);}await this.#alive();
    const rows=await this.#query<PauseFact>(Prisma.sql`SELECT id,plan_id AS "planId",to_char(paused_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS instant,
      CASE WHEN resumed_at IS NULL THEN NULL ELSE to_char(resumed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS "resumedInstant",
      (paused_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS "from",(resumed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS through FROM public.maintenance_pauses
      WHERE plan_id=${this.binding.planId} AND (${after?.instant??null}::timestamptz IS NULL OR (paused_at,id)>(${after?.instant??null}::timestamptz,${after?.id??BigInt(0)})) ORDER BY paused_at,id LIMIT ${this.#budget.pageSize+1}`);
    for(const p of rows){instant(p.instant);businessDate(p.from);if(p.resumedInstant)instant(p.resumedInstant);if(p.through)businessDate(p.through);}
    return this.#page(rows,v=>({instant:v.instant,id:v.id}));
  }
  async holes(revision:RevisionFact,after:PeriodKey|null):Promise<Page<HoleFact,PeriodKey>> {
    this.#revision(revision);if(after){int(after.sequenceNo);entityId(after.id);}await this.#alive();
    const rows=await this.#query<HoleFact>(Prisma.sql`SELECT p.id,p.sequence_no AS "sequenceNo",p.revision_id AS "revisionId",r.revision_no AS "revisionNo"
      FROM public.maintenance_periods p JOIN public.maintenance_plan_revisions r ON r.id=p.revision_id AND r.plan_id=p.plan_id
      WHERE p.plan_id=${this.binding.planId} AND p.status='NOT_APPLICABLE' AND r.revision_no<${revision.revisionNo} AND p.sequence_no>=${revision.effectiveSequenceNo}
      AND (p.sequence_no,p.id)>(${after?.sequenceNo??0},${after?.id??BigInt(0)}) ORDER BY p.sequence_no,p.id LIMIT ${this.#budget.pageSize+1}`);
    return this.#page(rows,v=>({sequenceNo:v.sequenceNo,id:v.id}));
  }
  async periods(first:bigint,last:bigint,after:PeriodKey|null,revisionId:bigint|null=null):Promise<Page<PeriodFact,PeriodKey>> {
    coordinate(first);coordinate(last);if(first>last)throw new MetadataIncomplete('INCONSISTENT_FACTS');if(after){int(after.sequenceNo);entityId(after.id);}if(revisionId)entityId(revisionId);await this.#alive();
    const rows=await this.#query<PeriodFact>(Prisma.sql`SELECT p.id,p.plan_id AS "planId",p.asset_id AS "assetId",p.revision_id AS "revisionId",p.sequence_no AS "sequenceNo",p.occurrence_index AS "occurrenceIndex",p.due_date::text AS "dueDate",p.status,
      EXISTS(SELECT 1 FROM public.maintenance_works w WHERE w.period_id=p.id) AS "anyHistory",live.id AS "liveId",live.status AS "liveStatus",
      (p.checklist=r.checklist AND (live.id IS NULL OR (live.due_date=p.due_date AND live.checklist=p.checklist AND live.asset_id=p.asset_id AND live.source='PERIODIC'))) AS "snapshotsMatch",o.id AS "ownerId"
      FROM public.maintenance_periods p JOIN public.maintenance_plan_revisions r ON r.id=p.revision_id AND r.plan_id=p.plan_id
      LEFT JOIN LATERAL(SELECT id,status,due_date,checklist,asset_id,source FROM public.maintenance_works WHERE period_id=p.id AND status<>'CANCELLED' LIMIT 1) live ON true
      LEFT JOIN LATERAL(SELECT id FROM public.maintenance_plan_revisions WHERE plan_id=p.plan_id AND effective_sequence_no<=p.sequence_no ORDER BY effective_sequence_no DESC,revision_no DESC LIMIT 1)o ON true
      WHERE p.plan_id=${this.binding.planId} AND p.asset_id=${this.binding.assetId} AND p.sequence_no BETWEEN ${first} AND ${last}
      AND (${revisionId}::bigint IS NULL OR p.revision_id=${revisionId}) AND (p.sequence_no,p.id)>(${after?.sequenceNo??0},${after?.id??BigInt(0)})
      ORDER BY p.sequence_no,p.id LIMIT ${this.#budget.pageSize+1}`);
    return this.#page(rows,v=>({sequenceNo:v.sequenceNo,id:v.id}));
  }
  async inProgress():Promise<boolean>{await this.#alive();return (await this.#query<{found:boolean}>(Prisma.sql`SELECT EXISTS(SELECT 1 FROM public.maintenance_works w JOIN public.maintenance_periods p ON p.id=w.period_id WHERE p.plan_id=${this.binding.planId} AND p.asset_id=${this.binding.assetId} AND w.source='PERIODIC' AND w.status='IN_PROGRESS') AS found`))[0]?.found===true;}
  async dueOpen():Promise<boolean>{await this.#alive();return (await this.#query<{found:boolean}>(Prisma.sql`SELECT EXISTS(SELECT 1 FROM public.maintenance_periods p WHERE p.plan_id=${this.binding.planId} AND p.asset_id=${this.binding.assetId} AND p.status='OPEN' AND p.due_date<=${this.binding.today}::date AND NOT EXISTS(SELECT 1 FROM public.maintenance_pauses z WHERE z.plan_id=p.plan_id AND p.due_date>(z.paused_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND p.due_date<=COALESCE((z.resumed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,${this.binding.today}::date))) AS found`))[0]?.found===true;}
  #revision(r:RevisionFact){if(r.planId!==this.binding.planId)throw new MetadataIncomplete('INCONSISTENT_FACTS');entityId(r.id);int(r.revisionNo);coordinate(r.effectiveSequenceNo);coordinate(r.firstOccurrenceIndex);}
  async #alive(){const [t]=await this.#query<Origin>(Prisma.sql`SELECT txid_current()::text AS xid,pg_backend_pid() AS pid,current_setting('transaction_isolation') AS isolation`);if(!equal(t,this.#origin))throw new MetadataIncomplete('SNAPSHOT_DRIFT');}
  async measureJsonb(value:unknown){await this.#alive();const text=JSON.stringify(value);if(text===undefined||Buffer.byteLength(text,'utf8')>65536)throw new MetadataIncomplete('INCONSISTENT_FACTS');return(await this.#query<{bytes:number}>(Prisma.sql`SELECT octet_length(${text}::jsonb::text) AS bytes`))[0]?.bytes??0;}
  async verifyCheckpointPosition(data:CheckpointData){
    if(data.stage==='INITIAL'||data.stage==='VERIFIED_RANGE')return;
    if(data.stage==='REVISION_SCAN'){
      const [row]=await this.#query<{id:bigint}>(Prisma.sql`SELECT id FROM public.maintenance_plan_revisions WHERE plan_id=${this.binding.planId} AND revision_no=${data.position.revisionNo} AND id=${BigInt(data.position.id)}`);if(!row)throw new MetadataIncomplete('SNAPSHOT_DRIFT');return;
    }
    if(data.stage==='PAUSE_SCAN'){
      const [row]=await this.#query<{id:bigint}>(Prisma.sql`SELECT id FROM public.maintenance_pauses WHERE plan_id=${this.binding.planId} AND id=${BigInt(data.position.id)} AND paused_at=${data.position.instant}::timestamptz`);if(!row)throw new MetadataIncomplete('SNAPSHOT_DRIFT');return;
    }
    const [stored]=await this.#query<SqlRevision>(Prisma.sql`SELECT ${revisionColumns} FROM public.maintenance_plan_revisions r WHERE r.plan_id=${this.binding.planId} AND r.id=${BigInt(data.position.revisionId)}`);
    if(!stored)throw new MetadataIncomplete('SNAPSHOT_DRIFT');const r=revisionFact(stored);let key:PeriodKey|null=null,count=BigInt(0),matched=false,done=false;
    do{const page=await this.holes(r,key);for(const hole of page.items){if(hole.sequenceNo>data.position.sequenceNo){done=true;break;}if(data.stage==='RANK_SCAN'||hole.sequenceNo<data.position.sequenceNo)count++;if(hole.sequenceNo===data.position.sequenceNo&&hole.id===BigInt(data.position.id))matched=true;}key=page.next;}while(key!==null&&!done);
    if(count!==BigInt(data.carry.rank)||data.stage==='RANK_SCAN'&&!matched)throw new MetadataIncomplete('SNAPSHOT_DRIFT');
    if(data.stage!=='RANK_SCAN'){
      const [row]=await this.#query<{id:bigint}>(Prisma.sql`SELECT id FROM public.maintenance_periods WHERE plan_id=${this.binding.planId} AND asset_id=${this.binding.assetId} AND sequence_no=${data.position.sequenceNo} AND id=${BigInt(data.position.id)} AND (${data.stage==='OWNER_SCAN'} OR revision_id=${r.id})`);
      if(!row)throw new MetadataIncomplete('SNAPSHOT_DRIFT');
    }else{
      const p=data.carry.pending;if(p!==null&&p.targetPeriodId!==null){const id=BigInt(p.targetPeriodId);const [row]=await this.#query<{id:bigint}>(Prisma.sql`SELECT id FROM public.maintenance_periods WHERE plan_id=${this.binding.planId} AND asset_id=${this.binding.assetId} AND id=${id} AND sequence_no=${p.targetSequenceNo}`);if(!row)throw new MetadataIncomplete('SNAPSHOT_DRIFT');}
    }
  }
}
export type { MetadataSession };
export function requireMetadataSession(v:unknown):MetadataSession {if(!MetadataSession.valid(v))throw new MetadataIncomplete('INCOMPLETE_CONTEXT');return v;}

export async function openMetadataSession(source:MaintenanceTx,actor:Actor,input:MetadataRequest,budget:MetadataBudget):Promise<MetadataSession> {
  const started=performance.now(),b=validBudget(budget);assertMaintenanceTransaction(source);const meter=meterTransaction(source,b,started),tx=meter.tx;
  try{
  entityId(input.planId);entityId(input.expectedVersion);int(input.expectedRevisionNo);
  if(!['END','RESUME'].includes(input.purpose))throw new AppError('Invalid Maintenance purpose.',400,'VALIDATION_ERROR');
  const repository=new MaintenancePlanRepository(),auth=new MaintenanceAuthorization(undefined,repository);await repository.assertRuntime(tx);
  const ticket=await origin(tx);if(ticket.isolation!=='read committed')throw new MetadataIncomplete('SNAPSHOT_DRIFT');
  await tx.$executeRaw(Prisma.sql`SELECT set_config('statement_timeout',${String(b.statementTimeoutMs)},true)`);
  const firstScope=await auth.authorize(tx,actor,'maintenance.plan.manage'),located=await repository.find(tx,input.planId,firstScope);if(!located)throw notFound();
  await repository.lockAsset(tx,located.assetId);await repository.lockPlan(tx,input.planId);
  const scope=await auth.authorize(tx,actor,'maintenance.plan.manage'),plan=await repository.find(tx,input.planId,scope);if(!plan)throw notFound();
  const asset=await auth.assertAsset(tx,plan.assetId,scope);
  if(asset.lifecycleStatus==='RETIRED'||!['ACTIVE','PAUSED'].includes(plan.status)||input.purpose==='RESUME'&&plan.status!=='PAUSED')throw new ConflictError('Maintenance plan state is not eligible.','INVALID_STATE');
  const root=await rootFacts(tx,plan.id);if(root.version!==input.expectedVersion||root.revisionNo!==input.expectedRevisionNo)throw new ConflictError('Maintenance version/revision changed.','REVISION_CONFLICT');
  let operation:OperationFact|null=null,pauseId:bigint|null=null,pauseDate:ReturnType<typeof businessDate>|null=null;
  if(input.purpose==='RESUME'){
    if(input.operationId===undefined||input.expectedOperationVersion===undefined)throw new AppError('Resume binding required.',400,'VALIDATION_ERROR');entityId(input.operationId);entityId(input.expectedOperationVersion);
    operation=await readOperation(tx,plan.id,input.operationId,true);
    const pauses=await tx.$queryRaw<Array<{id:bigint;date:string}>>`SELECT id,(paused_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS date FROM public.maintenance_pauses WHERE plan_id=${plan.id} AND resumed_at IS NULL LIMIT 2`;
    const p=pauses[0];if(!operation||pauses.length!==1||!p||operation.pauseId!==p.id||operation.revisionId!==root.revisionId||operation.revisionNo!==root.revisionNo||operation.baseLockVersion!==root.version||operation.originalCursor!==root.originalCursor||operation.rowVersion!==input.expectedOperationVersion||!['VERIFYING','PREPARING','CLASSIFYING','READY'].includes(operation.phase)||operation.pauseDate!==p.date)
      throw new MetadataIncomplete('SNAPSHOT_DRIFT');pauseId=p.id;pauseDate=businessDate(p.date);
  }else{
    if(input.operationId!==undefined||input.expectedOperationVersion!==undefined)throw new AppError('End does not accept Resume operation binding.',400,'VALIDATION_ERROR');
    const live=await tx.$queryRaw<Array<{id:bigint}>>`SELECT id FROM public.maintenance_resume_operations WHERE plan_id=${plan.id} AND phase IN ('VERIFYING','PREPARING','CLASSIFYING','READY') LIMIT 1`;
    if(live.length)throw new MetadataIncomplete('INCOMPLETE_CONTEXT');
  }
  if(root.state!=='ACTIVE'&&root.state!=='PAUSED')throw new MetadataIncomplete('SNAPSHOT_DRIFT');
  return new MetadataSession(seal,tx,actor,{planId:plan.id,assetId:plan.assetId,state:root.state,version:root.version,revisionId:root.revisionId,revisionNo:root.revisionNo,originalCursor:int(root.originalCursor,true),purpose:input.purpose,operationId:operation?.id??null,operationVersion:operation?.rowVersion??null,pauseId,pauseDate,today:businessDate(root.today)},ticket,b,operation,started,meter);
  }catch(error){throw meter.failure??error;}
}
Object.freeze(MetadataSession.prototype);Object.freeze(MetadataSession);
