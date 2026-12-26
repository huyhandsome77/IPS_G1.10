import {requireMetadataSession,openMetadataSession,type MetadataSession} from './maintenance-metadata.repository';
import type {MetadataRequest,MetadataBudget} from './maintenance-metadata.types';
import type {MaintenanceTx,Actor} from './maintenance-plan.types';
import {MetadataIncomplete,type MetadataBinding,type MetadataMetrics} from './maintenance-metadata.types';
import {verifyStoredMetadata,walkVerifiedCoverage,gapObligations,periodSkipped,metadataUnknown} from './maintenance-context-proof';
import {positiveEndBlocker} from './maintenance-end-assessment.repository';
const seal=Object.freeze({});
class GlobalObligationCertificate {
  readonly #session:MetadataSession;
  readonly binding:MetadataBinding;
  readonly coverage:Readonly<{revisionCount:number;periodCount:number;pauseCount:number;allOwnerSegmentsDrained:true;allStoredMappingsVerified:true;writerProtocol:'ASSET_PLAN_LOCKED_READ_COMMITTED';catalogProfile:'ips-maintenance-resume-runtime/1.0.0'}>;
  constructor(token:object,session:MetadataSession,coverage:GlobalObligationCertificate['coverage']){if(token!==seal)throw new MetadataIncomplete('INCOMPLETE_CONTEXT');this.#session=session;this.binding=session.binding;this.coverage=Object.freeze(coverage);Object.freeze(this);}
  static valid(v:unknown):v is GlobalObligationCertificate{return v instanceof GlobalObligationCertificate&&#session in v;}
  toJSON():never{throw new MetadataIncomplete('INCOMPLETE_CONTEXT');}
  async assertValid(session:MetadataSession){if(requireMetadataSession(session)!==this.#session)throw new MetadataIncomplete('SNAPSHOT_DRIFT');await session.assertCurrent();}
}
export type {GlobalObligationCertificate};
export type GlobalEndAssessment=
  | Readonly<{kind:'BLOCKER_FOUND';reason:'IN_PROGRESS'|'OUTSTANDING_OBLIGATION';metrics:Readonly<MetadataMetrics>}>
  | Readonly<{kind:'NO_BLOCKER_IN_COMPLETE_CONTEXT';certificate:GlobalObligationCertificate;metrics:Readonly<MetadataMetrics>}>
  | Readonly<{kind:'UNKNOWN';reason:'INCOMPLETE_CONTEXT'|'SEARCH_BUDGET'|'SNAPSHOT_DRIFT'|'INCONSISTENT_FACTS'}>;
export async function assessGlobalEnd(value:MetadataSession):Promise<GlobalEndAssessment>{
  try{
    const db=requireMetadataSession(value);if(db.binding.purpose!=='END')throw new MetadataIncomplete('INCOMPLETE_CONTEXT');
    const positive=await positiveEndBlocker(db);if(positive)return{kind:'BLOCKER_FOUND',reason:positive,metrics:db.metrics()};
    const ctx=await verifyStoredMetadata(db);
    for await(const fact of walkVerifiedCoverage(ctx)){
      if(fact.kind==='GAP'){
        const gap=await gapObligations(ctx,fact.owner,fact.gap,db.binding.today);
        if(gap.uncovered>BigInt(0)){await db.assertCurrent();return{kind:'BLOCKER_FOUND',reason:'OUTSTANDING_OBLIGATION',metrics:db.metrics()};}
      }else if(fact.kind==='PERIOD'&&fact.period.status==='OPEN'&&await periodSkipped(ctx,fact.period.dueDate))throw new MetadataIncomplete('INCONSISTENT_FACTS');
    }
    await db.assertCurrent();if(await db.inProgress())return{kind:'BLOCKER_FOUND',reason:'IN_PROGRESS',metrics:db.metrics()};await db.assertCurrent();
    return{kind:'NO_BLOCKER_IN_COMPLETE_CONTEXT',certificate:new GlobalObligationCertificate(seal,db,{revisionCount:ctx.revisionCount,periodCount:ctx.periodCount,pauseCount:ctx.pauseCount,allOwnerSegmentsDrained:true,allStoredMappingsVerified:true,writerProtocol:'ASSET_PLAN_LOCKED_READ_COMMITTED',catalogProfile:'ips-maintenance-resume-runtime/1.0.0'}),metrics:db.metrics()};
  }catch(error){return metadataUnknown(error);}
}
export async function assertEndCertificate(session:MetadataSession,value:unknown){if(!GlobalObligationCertificate.valid(value))throw new MetadataIncomplete('INCOMPLETE_CONTEXT');await value.assertValid(session);}
export async function produceGlobalEndAssessment(tx:MaintenanceTx,actor:Actor,input:MetadataRequest,budget:MetadataBudget):Promise<GlobalEndAssessment>{try{return await assessGlobalEnd(await openMetadataSession(tx,actor,input,budget));}catch(error){return metadataUnknown(error);}}
Object.freeze(GlobalObligationCertificate.prototype);Object.freeze(GlobalObligationCertificate);
