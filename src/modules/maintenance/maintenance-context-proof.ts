// Private issuance after real locked database traversal. No persistence.
import { MetadataIncomplete, type RevisionFact, type PeriodFact, type HoleFact, type RevisionKey, type PeriodKey, type PauseKey } from "./maintenance-metadata.types";
import { requireMetadataSession, openMetadataSession, type MetadataSession } from "./maintenance-metadata.repository";
import type {MetadataRequest,MetadataBudget} from './maintenance-metadata.types';
import type {MaintenanceTx,Actor} from './maintenance-plan.types';
import { businessDate, addDays, MAX_DATE, dayDifference, coordinate, MAX_COORDINATE, maxOccurrence, occurrenceDate, searchOccurrence } from "./maintenance.calendar";
import { occurrenceForRankedGap, globalForRankedGap } from "./maintenance.revision";
import { calculateSkipFromGap } from "./maintenance.range";
import { ScheduleDomainError } from "./maintenance.errors";
import {verifyPersistedCheckpoint} from './maintenance-checkpoint.codec';
import type { BusinessDate } from "./maintenance.types";
import type { RankedGapInput } from "./maintenance.range.types";

const key=Object.freeze({}),ONE=BigInt(1),ZERO=BigInt(0);
function invalid():never{throw new MetadataIncomplete('INCONSISTENT_FACTS');}
export async function* revisionFacts(session:MetadataSession) {
  const db=requireMetadataSession(session);let after:RevisionKey|null=null;
  do{const page=await db.revisions(after);for(const r of page.items)yield r;after=page.next;}while(after!==null);
}
export async function* pauseFacts(session:MetadataSession) {
  const db=requireMetadataSession(session);let after:PauseKey|null=null;
  do{const page=await db.pauses(after);for(const p of page.items)yield p;after=page.next;}while(after!==null);
}
async function* periods(session:MetadataSession,first=ONE,last=MAX_COORDINATE,revisionId:bigint|null=null) {
  let after:PeriodKey|null=null;
  do{const page=await session.periods(first,last,after,revisionId);for(const p of page.items)yield p;after=page.next;}while(after!==null);
}
async function* inherited(session:MetadataSession,r:RevisionFact) {
  let after:PeriodKey|null=null;
  do{const page=await session.holes(r,after);for(const p of page.items)yield p;after=page.next;}while(after!==null);
}
function validatePeriod(p:PeriodFact,r:RevisionFact,rank:bigint,session:MetadataSession) {
  const s=BigInt(p.sequenceNo),k=BigInt(p.occurrenceIndex);
  if(p.planId!==session.binding.planId||p.assetId!==session.binding.assetId||p.revisionId!==r.id||!p.snapshotsMatch||!['OPEN','COMPLETED','NOT_APPLICABLE'].includes(p.status))invalid();
  if(occurrenceForRankedGap({...r,first:s,last:s,inheritedRankBefore:rank},s)!==k||occurrenceDate(r.anchorDate,r.interval,k)!==p.dueDate)invalid();
  if(p.status!=='NOT_APPLICABLE'&&p.ownerId!==r.id)invalid();
  if(p.liveStatus!==null&&(!p.anyHistory||p.liveId===null||p.status==='NOT_APPLICABLE'||(p.status==='COMPLETED')!==(p.liveStatus==='COMPLETED')))invalid();
}
class VerifiedMetadataContext {
  readonly #session:MetadataSession;
  readonly revisionCount:number;
  readonly periodCount:number;
  readonly pauseCount:number;
  readonly provenance="LOCKED_DATABASE_STORED_METADATA";
  constructor(token:object,session:MetadataSession,revisions:number,rows:number,pauses:number){if(token!==key)invalid();this.#session=session;this.revisionCount=revisions;this.periodCount=rows;this.pauseCount=pauses;Object.freeze(this);}
  static valid(v:unknown):v is VerifiedMetadataContext{return v instanceof VerifiedMetadataContext&&#session in v;}
  session(){return this.#session;}
}
export type {VerifiedMetadataContext};
function context(value:unknown):VerifiedMetadataContext{if(!VerifiedMetadataContext.valid(value))throw new MetadataIncomplete('INCOMPLETE_CONTEXT');return value;}

export async function verifyStoredMetadata(input:MetadataSession):Promise<VerifiedMetadataContext>{
  const db=requireMetadataSession(input);await db.assertCurrent();let previous:RevisionFact|null=null,revisions=0,rows=0,pauses=0,open=0;
  for await(const r of revisionFacts(db)){
    coordinate(r.effectiveSequenceNo);coordinate(r.firstOccurrenceIndex);businessDate(r.effectiveFrom);
    if(r.revisionNo!==++revisions||r.planId!==db.binding.planId||(previous&&r.effectiveSequenceNo<previous.effectiveSequenceNo)||(!previous&&(r.effectiveSequenceNo!==ONE||r.firstOccurrenceIndex!==ONE))||occurrenceDate(r.anchorDate,r.interval,r.firstOccurrenceIndex)<r.effectiveFrom)invalid();
    const holes=inherited(db,r)[Symbol.asyncIterator]();let next:IteratorResult<HoleFact>;
    try{
      next=await holes.next();let rank=ZERO,previousS=ZERO;
      for await(const p of periods(db,ONE,MAX_COORDINATE,r.id)){
        const s=BigInt(p.sequenceNo);if(s<=previousS)invalid();
        while(!next.done&&BigInt(next.value.sequenceNo)<s){if(next.value.revisionNo>=r.revisionNo||next.value.revisionId===r.id||BigInt(next.value.sequenceNo)<r.effectiveSequenceNo)invalid();rank++;next=await holes.next();}
        validatePeriod(p,r,rank,db);previousS=s;rows++;
      }
    }finally{await holes.return?.(undefined);}
    previous=r;
  }
  if(!previous||previous.id!==db.binding.revisionId||revisions!==db.binding.revisionNo)invalid();
  let lastInstant:string|null=null,lastId=ZERO;
  for await(const p of pauseFacts(db)){
    if(p.planId!==db.binding.planId||p.from>db.binding.today||p.through!==null&&(p.through<p.from||p.through>db.binding.today)||lastInstant!==null&&(p.instant<lastInstant||p.instant===lastInstant&&p.id<=lastId))invalid();
    if(p.through===null){open++;if(db.binding.purpose==='RESUME'&&(p.id!==db.binding.pauseId||p.from!==db.binding.pauseDate))invalid();}
    lastInstant=p.instant;lastId=p.id;pauses++;
  }
  if(open!==(db.binding.state==='PAUSED'?1:0))invalid();await db.assertCurrent();return new VerifiedMetadataContext(key,db,revisions,rows,pauses);
}
export type CoverageFact=Readonly<{kind:'PERIOD';period:PeriodFact;owner:RevisionFact;rankBefore:bigint}|{kind:'GAP';owner:RevisionFact;gap:RankedGapInput;physicalThrough:bigint;calendarExhausted:false}|{kind:'CALENDAR_EXHAUSTED';owner:RevisionFact;first:bigint;last:bigint}>;
function gapFact(r:RevisionFact,first:bigint,last:bigint,rank:bigint):CoverageFact {
  const single={...r,first,last:first,inheritedRankBefore:rank},firstK=occurrenceForRankedGap(single,first),max=maxOccurrence(r.anchorDate,r.interval);
  if(firstK>max)return Object.freeze({kind:'CALENDAR_EXHAUSTED',owner:r,first,last});
  const remaining=max-firstK,end=last-first>remaining?first+remaining:last;
  return Object.freeze({kind:'GAP',owner:r,gap:Object.freeze({...r,first,last:end,inheritedRankBefore:rank}),physicalThrough:last,calendarExhausted:false});
}
async function* owners(db:MetadataSession){let pending:RevisionFact|null=null;for await(const r of revisionFacts(db)){if(pending&&r.effectiveSequenceNo>pending.effectiveSequenceNo)yield{r:pending,last:r.effectiveSequenceNo-ONE};pending=r;}if(pending)yield{r:pending,last:MAX_COORDINATE};}
export async function* walkVerifiedCoverage(value:VerifiedMetadataContext):AsyncGenerator<CoverageFact>{
  const ctx=context(value),db=ctx.session();await db.assertCurrent();let previousDate:BusinessDate|null=null;
  for await(const {r,last}of owners(db)){
    let next=r.effectiveSequenceNo,rank=ZERO;
    for await(const p of periods(db,r.effectiveSequenceNo,last)){
      const s=BigInt(p.sequenceNo);if(s<next)invalid();
      if(s>next){const gap=gapFact(r,next,s-ONE,rank);if(gap.kind==='GAP'){const firstDate=occurrenceDate(r.anchorDate,r.interval,occurrenceForRankedGap(gap.gap,gap.gap.first));if(previousDate!==null&&firstDate<=previousDate)invalid();previousDate=occurrenceDate(r.anchorDate,r.interval,occurrenceForRankedGap(gap.gap,gap.gap.last));}yield gap;}
      if(p.status==='NOT_APPLICABLE'){
        // Original revision membership was validated in the complete stored pass.
        if(p.revisionId!==r.id)rank++;
      }else{if(p.revisionId!==r.id||previousDate!==null&&p.dueDate<=previousDate)invalid();previousDate=p.dueDate;}
      yield Object.freeze({kind:'PERIOD',period:p,owner:r,rankBefore:rank});next=s+ONE;
    }
    if(next<=last){const gap=gapFact(r,next,last,rank);if(gap.kind==='GAP'){const firstDate=occurrenceDate(r.anchorDate,r.interval,occurrenceForRankedGap(gap.gap,gap.gap.first));if(previousDate!==null&&firstDate<=previousDate)invalid();previousDate=occurrenceDate(r.anchorDate,r.interval,occurrenceForRankedGap(gap.gap,gap.gap.last));}yield gap;}
  }
  await db.assertCurrent();
}
// Exact disjoint local interval union, streamed by pause start. Counts supplement
// actual identity partition/membership checks; they never replace them.
export async function gapObligations(value:VerifiedMetadataContext,r:RevisionFact,gap:RankedGapInput,through:BusinessDate){
  const db=context(value).session(),firstK=occurrenceForRankedGap(gap,gap.first),lastK=occurrenceForRankedGap(gap,gap.last);
  const end=searchOccurrence(r.anchorDate,r.interval,through,'AT_OR_BEFORE');db.chargeProbes(end.probes);
  if(!end.occurrence||end.occurrence.occurrenceIndex<firstK)return{uncovered:ZERO,firstUncovered:null,lastDueSequence:null,skipped:ZERO};
  const upper=end.occurrence.occurrenceIndex<lastK?end.occurrence.occurrenceIndex:lastK;let next=firstK,count=ZERO,first:bigint|null=null,skipped=ZERO;
  for await(const p of pauseFacts(db)){
    const a=searchOccurrence(r.anchorDate,r.interval,p.from,'AFTER'),b=searchOccurrence(r.anchorDate,r.interval,p.through??db.binding.today,'AT_OR_BEFORE');db.chargeProbes(a.probes+b.probes);
    if(!a.occurrence||!b.occurrence||b.occurrence.occurrenceIndex<next||a.occurrence.occurrenceIndex>upper)continue;
    const lo=a.occurrence.occurrenceIndex,hi=b.occurrence.occurrenceIndex<upper?b.occurrence.occurrenceIndex:upper;
    if(lo>hi)continue;
    if(lo>next){if(first===null)first=next;count+=lo-next;next=lo;}
    if(next<=hi){
      const start=globalForRankedGap(gap,next),last=globalForRankedGap(gap,hi);
      const raw=calculateSkipFromGap({revision:r,gap:{...gap,first:start,last},pause:{from:p.from,through:p.through??db.binding.today},asOfDate:db.binding.today,horizon:db.binding.today,endedOn:null});
      if(!raw||raw.firstK!==next||raw.lastK!==hi)invalid();db.chargeProbes(raw.arithmeticProbes,hi-next+ONE);skipped+=hi-next+ONE;next=hi+ONE;
    }
    if(next>upper)break;
  }
  if(next<=upper){if(first===null)first=next;count+=upper-next+ONE;}
  return{uncovered:count,firstUncovered:first===null?null:globalForRankedGap(gap,first),lastDueSequence:globalForRankedGap(gap,upper),skipped};
}
export async function periodSkipped(value:VerifiedMetadataContext,date:BusinessDate){const db=context(value).session();for await(const p of pauseFacts(db))if(p.from<date&&date<=(p.through??db.binding.today))return true;return false;}
export function metadataUnknown(error:unknown){if(error instanceof MetadataIncomplete)return{kind:'UNKNOWN' as const,reason:error.reason};if(error instanceof ScheduleDomainError)return{kind:'UNKNOWN' as const,reason:'INCONSISTENT_FACTS' as const};throw error;}

const resumeSeal=Object.freeze({});
class ResumeContextProof {
  readonly #context:VerifiedMetadataContext;
  readonly summary:Readonly<{retainedDebt:bigint;firstDebt:bigint|null;classifiedThrough:bigint;skipped:bigint;historyGuards:number}>;
  constructor(token:object,ctx:VerifiedMetadataContext,summary:ResumeContextProof['summary']){if(token!==resumeSeal)invalid();this.#context=ctx;this.summary=Object.freeze(summary);Object.freeze(this);}
  static valid(v:unknown):v is ResumeContextProof{return v instanceof ResumeContextProof&&#context in v;}
  async assertValid(session:MetadataSession){if(requireMetadataSession(session)!==this.#context.session())throw new MetadataIncomplete('SNAPSHOT_DRIFT');await session.assertCurrent();}
}
export type {ResumeContextProof};
export async function verifyResumeContext(session:MetadataSession){
  try{
    const db=requireMetadataSession(session);if(db.binding.purpose!=='RESUME'||db.binding.pauseDate===null)throw new MetadataIncomplete('INCOMPLETE_CONTEXT');
    if(await db.inProgress())throw new MetadataIncomplete('INCONSISTENT_FACTS');
    await verifyPersistedCheckpoint(db);
    const horizon=dayDifference(db.binding.today,MAX_DATE)<7?MAX_DATE:addDays(db.binding.today,7);
    const ctx=await verifyStoredMetadata(db);let debt=ZERO,first:bigint|null=null,cursor=BigInt(db.binding.originalCursor),blocked=false,skipped=ZERO,guards=0;
    for await(const fact of walkVerifiedCoverage(ctx)){
      if(fact.kind==='GAP'){
        const retained=await gapObligations(ctx,fact.owner,fact.gap,db.binding.pauseDate);debt+=retained.uncovered;if(first===null&&retained.firstUncovered!==null)first=retained.firstUncovered;
        const classified=await gapObligations(ctx,fact.owner,fact.gap,db.binding.today);skipped+=classified.skipped;
        if(!blocked&&fact.gap.first<=cursor+ONE&&fact.gap.last>cursor){const prefix=fact.gap.first<cursor+ONE?await gapObligations(ctx,fact.owner,{...fact.gap,first:cursor+ONE},db.binding.today):classified;const through=prefix.firstUncovered!==null?prefix.firstUncovered-ONE:prefix.lastDueSequence??cursor;if(through>cursor)cursor=through;if(through<fact.physicalThrough)blocked=true;}
      }else if(fact.kind==='PERIOD'){
        const p=fact.period,s=BigInt(p.sequenceNo),excluded=p.status==='NOT_APPLICABLE';
        if(p.status==='OPEN'&&await periodSkipped(ctx,p.dueDate))invalid();
        if(p.status==='OPEN'&&p.dueDate<=db.binding.pauseDate){debt++;if(first===null)first=s;}
        if(p.anyHistory)guards++;
        if(!blocked&&s===cursor+ONE){if(excluded||p.dueDate<=horizon&&(p.status==='COMPLETED'||p.anyHistory))cursor=s;else blocked=true;}
      }else if(!blocked&&fact.first<=cursor+ONE)blocked=true;
    }
    await db.assertCurrent();return{kind:'VERIFIED_RESUME_CONTEXT' as const,proof:new ResumeContextProof(resumeSeal,ctx,{retainedDebt:debt,firstDebt:first,classifiedThrough:cursor,skipped,historyGuards:guards}),metrics:db.metrics()};
  }catch(error){return metadataUnknown(error);}
}
export async function assertResumeProof(session:MetadataSession,value:unknown){if(!ResumeContextProof.valid(value))throw new MetadataIncomplete('INCOMPLETE_CONTEXT');await value.assertValid(session);}
export async function produceResumeVerification(tx:MaintenanceTx,actor:Actor,input:MetadataRequest,budget:MetadataBudget){try{return await verifyResumeContext(await openMetadataSession(tx,actor,input,budget));}catch(error){return metadataUnknown(error);}}
Object.freeze(VerifiedMetadataContext.prototype);Object.freeze(VerifiedMetadataContext);Object.freeze(ResumeContextProof.prototype);Object.freeze(ResumeContextProof);
