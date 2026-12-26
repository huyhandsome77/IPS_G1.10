import {checkpointSchema,checkpointBindingSchema,type CheckpointBinding,type CheckpointData} from './maintenance-checkpoint.types';
import {MetadataIncomplete} from './maintenance-metadata.types';
import {requireMetadataSession,type MetadataSession} from './maintenance-metadata.repository';
export class CheckpointInvalid extends MetadataIncomplete{constructor(){super('INCONSISTENT_FACTS');this.name='CheckpointInvalid';}}
function fail():never{throw new CheckpointInvalid();}
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function validate(data:CheckpointData){
  const {coverage:c,binding:b}=data;
  if(c.last<c.first||c.last<b.originalGenerationCursor||c.asOfDate<b.pauseBusinessDate)fail();
  if(data.stage==='INITIAL'&&(c.kind!=='PARTIAL'||c.first!==b.originalGenerationCursor||c.last!==b.originalGenerationCursor||data.carry.rank!=='0'||data.carry.previousApplicableDate!==null||data.carry.pauseThrough!==null||data.carry.pauseFrom!==null||data.carry.pending!==null||Object.values(data.sentinels).some(v=>v!=='PENDING')))fail();
  if((data.carry.pauseFrom===null)!==(data.carry.pauseThrough===null)||data.carry.pauseFrom!==null&&data.carry.pauseThrough!==null&&data.carry.pauseFrom>data.carry.pauseThrough)fail();
  if(data.stage==='RANK_SCAN'){
    if(data.carry.pending===null||data.carry.pending.revisionId!==data.position.revisionId||data.position.sequenceNo>=data.carry.pending.targetSequenceNo)fail();
  }else if(data.carry.pending!==null)fail();
  if(data.stage!=='VERIFIED_RANGE'&&c.kind!=='PARTIAL')fail();
  if(data.stage==='VERIFIED_RANGE'&&(c.kind==='PARTIAL'||data.position.throughSequenceNo!==c.last||Object.values(data.sentinels).some(v=>v!=='COMPLETE_RANGE')))fail();
  if(data.stage==='REVISION_SCAN'&&data.position.revisionNo>b.revisionNo)fail();
  return data;
}
function parsed(raw:unknown):CheckpointData{const result=checkpointSchema.safeParse(raw);if(!result.success)fail();return validate(result.data);}
function noRegression(next:CheckpointData,previous:CheckpointData){
  if(next.coverage.last<previous.coverage.last||next.coverage.asOfDate<previous.coverage.asOfDate)fail();
  if(next.stage!==previous.stage){
    const allowed:Record<CheckpointData['stage'],readonly CheckpointData['stage'][]>= {INITIAL:['REVISION_SCAN'],REVISION_SCAN:['STORED_SCAN'],STORED_SCAN:['RANK_SCAN','PAUSE_SCAN'],PAUSE_SCAN:['OWNER_SCAN'],RANK_SCAN:previous.carry.pending?.purpose==='STORED_MAPPING'?['STORED_SCAN']:['OWNER_SCAN'],OWNER_SCAN:['RANK_SCAN','VERIFIED_RANGE'],VERIFIED_RANGE:next.coverage.asOfDate>previous.coverage.asOfDate?['OWNER_SCAN']:[]};
    if(!allowed[previous.stage].includes(next.stage))fail();return;
  }
  if(next.stage==='REVISION_SCAN'&&previous.stage==='REVISION_SCAN'&&(next.position.revisionNo<previous.position.revisionNo||next.position.revisionNo===previous.position.revisionNo&&BigInt(next.position.id)<BigInt(previous.position.id)))fail();
  if(next.stage==='PAUSE_SCAN'&&previous.stage==='PAUSE_SCAN'&&(next.position.instant<previous.position.instant||next.position.instant===previous.position.instant&&BigInt(next.position.id)<BigInt(previous.position.id)))fail();
  if((next.stage==='STORED_SCAN'||next.stage==='RANK_SCAN'||next.stage==='OWNER_SCAN')&&(previous.stage==='STORED_SCAN'||previous.stage==='RANK_SCAN'||previous.stage==='OWNER_SCAN')&&next.position.revisionId===previous.position.revisionId){
    if(next.position.sequenceNo<previous.position.sequenceNo||next.position.sequenceNo===previous.position.sequenceNo&&BigInt(next.position.id)<BigInt(previous.position.id)||BigInt(next.carry.rank)<BigInt(previous.carry.rank))fail();
  }
}
export function decodeCheckpoint(raw:unknown,expected:CheckpointBinding,field:'verification_cursor'|'context_certificate'='verification_cursor',previous?:unknown):CheckpointData{
  const binding=checkpointBindingSchema.safeParse(expected);if(!binding.success)fail();const data=parsed(raw);
  if(!equal(data.binding,binding.data)||field==='context_certificate'&&data.stage!=='VERIFIED_RANGE')fail();
  if(previous!==undefined){const old=parsed(previous);const {rowVersion:oldVersion,...oldBinding}=old.binding,{rowVersion:newVersion,...newBinding}=data.binding;if(!equal(oldBinding,newBinding)||BigInt(newVersion)<BigInt(oldVersion))fail();noRegression(data,old);}
  if(Buffer.byteLength(JSON.stringify(data),'utf8')>16384)fail();return data;
}
export function encodeCheckpoint(data:CheckpointData,expected:CheckpointBinding):string{return JSON.stringify(decodeCheckpoint(data,expected));}
export function initialCheckpoint(binding:CheckpointBinding):CheckpointData{return decodeCheckpoint({schemaVersion:1,stage:'INITIAL',binding,position:{},carry:{rank:'0',previousApplicableDate:null,pauseFrom:null,pauseThrough:null,pending:null},coverage:{kind:'PARTIAL',first:binding.originalGenerationCursor,last:binding.originalGenerationCursor,asOfDate:binding.pauseBusinessDate},sentinels:{revisions:'PENDING',periods:'PENDING',pauses:'PENDING',works:'PENDING'}},binding);}
export function checkpointBinding(session:MetadataSession):CheckpointBinding{
  const db=requireMetadataSession(session),op=db.operation(),b=db.binding;if(!op||b.pauseDate===null||b.pauseId===null)fail();
  return{planId:b.planId.toString(),assetId:b.assetId.toString(),operationId:op.id.toString(),pauseId:b.pauseId.toString(),revisionId:b.revisionId.toString(),baseLockVersion:b.version.toString(),rowVersion:op.rowVersion.toString(),revisionNo:b.revisionNo,originalGenerationCursor:b.originalCursor,pauseBusinessDate:b.pauseDate};
}
export async function verifyPersistedCheckpoint(session:MetadataSession){
  const db=requireMetadataSession(session),op=db.operation();if(!op)fail();const binding=checkpointBinding(db);
  const cursor=decodeCheckpoint(op.verificationCursor,binding);if(cursor.coverage.asOfDate>db.binding.today||await db.measureJsonb(cursor)>16384)fail();
  await db.verifyCheckpointPosition(cursor);
  if(op.certificate!==null){const cert=decodeCheckpoint(op.certificate,binding,'context_certificate');if(cert.coverage.asOfDate>db.binding.today||await db.measureJsonb(cert)>16384)fail();}
  // Parsing or persisted complete sentinels never issues an in-process proof.
  // The producer performs all required DB traversal again under current locks.
  return cursor;
}
