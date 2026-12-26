import '../allocation/register.mjs';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),c=require('../../src/modules/maintenance/maintenance-checkpoint.codec.ts');
const {assertEndCertificate}=require('../../src/modules/maintenance/maintenance-end-assessment.proof.ts');
const binding={planId:'9007199254740993',assetId:'2',operationId:'3',pauseId:'4',revisionId:'5',baseLockVersion:'9007199254740994',rowVersion:'1',revisionNo:2,originalGenerationCursor:0,pauseBusinessDate:'2026-01-01'};
const initial=()=>c.initialCheckpoint(binding),bad=e=>e.name==='CheckpointInvalid';
test('Checkpoint V1 canonical binding, initial encode/decode and BIGINT strings remain exact',()=>{
  const data=initial();assert.deepEqual(c.decodeCheckpoint(JSON.parse(c.encodeCheckpoint(data,binding)),binding),data);assert.equal(data.binding.planId,binding.planId);
  for(const key of Object.keys(binding)){const wrong={...binding,[key]:typeof binding[key]==='number'?999:'99'};assert.throws(()=>c.decodeCheckpoint(data,wrong),bad);}
});
test('Strict stage shapes retain microseconds, reject unknown fields and malformed scalar bindings',()=>{
  const base=initial();
  const stages=[['REVISION_SCAN',{revisionNo:1,id:'1'}],['STORED_SCAN',{revisionId:'1',sequenceNo:1,id:'2'}],['PAUSE_SCAN',{instant:'2026-01-01T00:00:00.000001Z',id:'9007199254740993'}],['OWNER_SCAN',{revisionId:'1',sequenceNo:1,id:'2'}],['RANK_SCAN',{revisionId:'1',sequenceNo:1,id:'2'}]];
  for(const[stage,position]of stages){const data={...base,stage,position,carry:{...base.carry,pending:stage==='RANK_SCAN'?{purpose:'STORED_MAPPING',revisionId:'1',targetSequenceNo:2,targetPeriodId:'3'}:null}};const decoded=c.decodeCheckpoint(data,binding);assert.deepEqual(decoded.position,position);assert.throws(()=>c.decodeCheckpoint({...data,position:{...position,unexpected:true}},binding),bad);}
  for(const planId of ['0','01','-1','1e3','abc','9223372036854775808',9007199254740992])assert.throws(()=>c.decodeCheckpoint({...base,binding:{...binding,planId}},binding),bad);
  for(const raw of [null,[],{...base,schemaVersion:2},{...base,stage:'EXPIRED'},{...base,phase:'COMPLETED'},{...base,complete:true},{...base,carry:{...base.carry,metadata:[]}}, {...base,binding:{...binding,pauseBusinessDate:'2026-02-30'}}])assert.throws(()=>c.decodeCheckpoint(raw,binding),bad);
});
test('Checkpoint continuation is ordered by exact timestamp+BIGINT and coverage; rank subscan needs carry',()=>{
  const base=initial(),a={...base,stage:'PAUSE_SCAN',position:{instant:'2026-01-01T00:00:00.000002Z',id:'9007199254740993'}};
  for(const position of [{instant:'2026-01-01T00:00:00.000001Z',id:'9007199254740994'},{...a.position,id:'9007199254740992'}])assert.throws(()=>c.decodeCheckpoint({...a,position},binding,'verification_cursor',a),bad);
  assert.ok(c.decodeCheckpoint({...a,position:{...a.position,id:'9007199254740994'}},binding,'verification_cursor',a));
  assert.throws(()=>c.decodeCheckpoint({...base,stage:'RANK_SCAN',position:{revisionId:'1',sequenceNo:1,id:'2'}},binding),bad);
  assert.throws(()=>c.decodeCheckpoint(base,binding,'verification_cursor',a),bad);
  const ranked={...base,stage:'RANK_SCAN',position:{revisionId:'1',sequenceNo:2,id:'2'},carry:{...base.carry,rank:'2',pending:{purpose:'OWNER_GAP',revisionId:'1',targetSequenceNo:3,targetPeriodId:null}}};
  assert.throws(()=>c.decodeCheckpoint({...ranked,carry:{...ranked.carry,rank:'1'}},binding,'verification_cursor',ranked),bad);
});
test('Persisted complete-range JSON is data, never an End certificate or arbitrary completion flag',async()=>{
  const base=initial(),data={...base,stage:'VERIFIED_RANGE',position:{throughSequenceNo:2},coverage:{...base.coverage,kind:'COMPLETE_RANGE',first:1,last:2},sentinels:{revisions:'COMPLETE_RANGE',periods:'COMPLETE_RANGE',pauses:'COMPLETE_RANGE',works:'COMPLETE_RANGE'}};
  assert.deepEqual(c.decodeCheckpoint(data,binding,'context_certificate'),data);
  await assert.rejects(assertEndCertificate(null,JSON.parse(JSON.stringify(data))),{reason:'INCOMPLETE_CONTEXT'});
  for(const raw of [{...data,sentinels:{...data.sentinels,works:'PENDING'}},{...data,position:{throughSequenceNo:3}},{...base,coverage:{...base.coverage,kind:'COMPLETE_RANGE'}}])assert.throws(()=>c.decodeCheckpoint(raw,binding,'context_certificate'),bad);
});
test('Oversized/multibyte arbitrary payloads and unbounded arrays fail closed without reset or persistence',()=>{
  const base=initial();for(const raw of [{...base,padding:'ắ'.repeat(16385)},{...base,carry:{...base.carry,rows:Array(20001).fill(1)}},{...base,binding:{...binding,planId:'1'.repeat(20001)}}])assert.throws(()=>c.decodeCheckpoint(raw,binding),bad);
});
