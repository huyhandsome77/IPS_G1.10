import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {movementFixture,MovementService,received,refused,reconcile} from './movement.fixture.mjs';
import {instrumentRuntime} from './allocation.fixture.mjs';
import {notificationTemplate} from './core.fixture.mjs';

test('Movement integrated workflows: six events, unchanged business and full rollback on native runtime',{
 skip:!process.env.NOTIFICATION_TEST_CLUSTER_URL&&'Requires explicit isolated Notification cluster',timeout:240000,
},async t=>{
 const f=await movementFixture(),outcomes=[];
 async function event(type,id,suffix){const rows=await f.rows(id),row=rows.find(r=>r.eventType===type+'_'+suffix);assert.ok(row);
  assert.equal(row.recipientId,suffix==='HANDOVER_PENDING'?f.receiver(type).id:f.creator.id);assert.equal(row.actorId,suffix==='HANDOVER_PENDING'?f.creator.id:f.receiver(type).id);
  assert.equal(row.referenceType,type);assert.equal(row.referenceId,BigInt(id));assert.equal(row.eventKey,`${type}:${id}:${type}_${suffix}:V1`);
  assert.deepEqual({title:row.title,message:row.message},notificationTemplate('ALLOCATION_'+suffix));return row;}
 const detail=(type,id,user=f.creator)=>type==='TRANSFER'?f.service.detailTransfer(user.id,BigInt(id)):f.service.detailRecovery(user.id,BigInt(id));
 const capture=()=>{const results=[];return{results,service:new MovementService(f.runtime,undefined,undefined,{async emitForBusinessEvent(tx,c){const result=await f.notifications.emitForBusinessEvent(tx,c);results.push(result);return result;}})};};
 async function restoreGrant(user,permission,data,run){const rows=await f.admin.permissionScopeGrant.findMany({where:{userRole:{userId:user.id},rolePermission:{permission:{permissionCode:permission}}}});await f.admin.permissionScopeGrant.updateMany({where:{id:{in:rows.map(r=>r.id)}},data});try{return await run();}finally{for(const r of rows)await f.admin.permissionScopeGrant.update({where:{id:r.id},data:{revokedAt:r.revokedAt,isActive:r.isActive,expiresAt:r.expiresAt,createdAt:r.createdAt}});}}
 try{
  for(const type of ['TRANSFER','RECOVERY']){
   await t.test(type+' DRAFT/create/edit/read have no event; deliver one persisted receiver notification and retry conflict',async()=>{
    const a=await f.asset(),draft=await f.create(type,a);assert.equal((await f.rows(draft.id)).length,0);
    const patch=type==='TRANSFER'?'patchTransfer':'patchRecovery';await f.service[patch](f.creator.id,BigInt(draft.id),{reason:'Edited fixture'});await detail(type,draft.id);assert.equal((await f.rows(draft.id)).length,0);
    const before=await f.snapshot(a,draft.id),sent=await f.deliver(type,draft.id);assert.equal(sent.id,draft.id);assert.equal(sent.status,'PENDING');
    assert.equal((await f.rows(draft.id)).length,1);await event(type,draft.id,'HANDOVER_PENDING');const after=await f.snapshot(a,draft.id);assert.deepEqual(after.asset,before.asset);assert.deepEqual(after.history,before.history);
    for(const key of ['notificationId','notificationStatus','notification'])assert.equal(Object.hasOwn(sent,key),false);
    await assert.rejects(f.deliver(type,draft.id),{code:'INVALID_TRANSACTION_STATUS'});assert.equal((await f.rows(draft.id)).length,1);
    if(type==='RECOVERY'){assert.equal(after.header.items[0].toCustodianId,null);assert.notEqual(after.header.expectedReceiverId,after.asset.custodianId);}
   });
   await t.test(type+' RECEIVED preserves asset/condition/inspection/audit/history and sends only creator result',async()=>{
    const {a,dto}=await f.pending(type),before=await f.snapshot(a,dto.id);await f.receipt(type,dto.id,received);const after=await f.snapshot(a,dto.id);
    assert.equal(after.header.status,'COMPLETED');assert.equal(after.header.receiptResult,'RECEIVED');assert.equal(after.header.respondedBy,f.receiver(type).id);
    assert.equal(after.asset.lifecycleStatus,type==='TRANSFER'?'IN_USE':'IN_STOCK');assert.equal(after.asset.custodianId,type==='TRANSFER'?f.receiver(type).id:null);
    assert.equal(after.asset.locationId,type==='TRANSFER'?f.room.id:f.warehouse.id);assert.equal(after.asset.conditionStatus,before.asset.conditionStatus);
    assert.equal(after.header.items[0].inspectionResult,before.header.items[0].inspectionResult);
    assert.equal(after.history.length,1);assert.equal(after.history[0].eventType,type==='TRANSFER'?'TRANSFERRED':'RECOVERED');assert.equal(after.history[0].createdAt.toISOString(),after.header.receivedAt.toISOString());
    assert.equal(after.notifications.length,2);await event(type,dto.id,'RECEIVED');await assert.rejects(f.receipt(type,dto.id),{code:'RECEIPT_ALREADY_CONFIRMED'});assert.deepEqual(await f.snapshot(a,dto.id),after);
   });
   await t.test(type+' NOT_RECEIVED remains PENDING with responsibility lock; reconcile closes without extra event',async()=>{
    const {a,dto}=await f.pending(type),before=await f.snapshot(a,dto.id);await f.receipt(type,dto.id,refused);let after=await f.snapshot(a,dto.id);
    assert.equal(after.header.status,'PENDING');assert.equal(after.header.receiptResult,'NOT_RECEIVED');assert.equal(after.header.receivedAt,null);assert.deepEqual(after.asset,before.asset);assert.deepEqual(after.history,before.history);
    const row=await event(type,dto.id,'NOT_RECEIVED');assert.ok(!row.message.includes(refused.note));assert.equal(after.notifications.length,2);
    await assert.rejects(f.create(type,a),{code:'ASSET_PENDING_TRANSACTION'});await f.service.reconcile(f.creator.id,BigInt(dto.id),reconcile);after=await f.snapshot(a,dto.id);
    assert.equal(after.header.status,'CANCELLED');assert.equal(after.header.receiptResult,'NOT_RECEIVED');assert.equal(after.notifications.length,2);assert.equal(after.history[0].eventType,'RECONCILED');
    await assert.rejects(f.service.reconcile(f.creator.id,BigInt(dto.id),reconcile),{code:'INVALID_TRANSACTION_STATUS'});assert.equal((await f.rows(dto.id)).length,2);
   });
   await t.test(type+' valid pending read-ineligible/unmapped skips; receive missing/inactive remain original business rejection',async()=>{
    const permission='asset.'+type.toLowerCase()+'.read',receive='asset.'+type.toLowerCase()+'.receive',user=f.receiver(type);
    for(const data of [{isActive:false},{revokedAt:new Date()},{createdAt:new Date(Date.now()-60000),expiresAt:new Date(Date.now()-1000)}])await restoreGrant(user,permission,data,async()=>{
     const a=await f.asset(),draft=await f.create(type,a),c=capture();await f.deliver(type,draft.id,c.service);assert.deepEqual(c.results,[{status:'SKIPPED',reason:'RECIPIENT_PERMISSION_DENIED'}]);assert.equal((await f.rows(draft.id)).length,0);
    });
    const a=await f.asset(),draft=await f.create(type,a);await f.admin.user.update({where:{id:user.id},data:{authUserId:null}});
    try{const c=capture();await f.deliver(type,draft.id,c.service);assert.deepEqual(c.results,[{status:'SKIPPED',reason:'RECIPIENT_UNMAPPED'}]);}finally{await f.admin.user.update({where:{id:user.id},data:{authUserId:user.authUserId}});}
    await restoreGrant(user,receive,{revokedAt:new Date()},async()=>{await assert.rejects(f.create(type,await f.asset()),{code:'AUTHORITY_FORBIDDEN'});});
    await f.admin.user.update({where:{id:user.id},data:{isActive:false}});try{await assert.rejects(f.create(type,await f.asset()),{code:'INVALID_RECIPIENT'});}finally{await f.admin.user.update({where:{id:user.id},data:{isActive:true}});}
   });
   await t.test(type+' creator loses read/inactive/unmapped: legitimate receipt commits and only result skips',async()=>{
    const permission='asset.'+type.toLowerCase()+'.read';
    await restoreGrant(f.creator,permission,{revokedAt:new Date()},async()=>{const {dto}=await f.pending(type),c=capture();await f.receipt(type,dto.id,received,c.service);assert.deepEqual(c.results,[{status:'SKIPPED',reason:'RECIPIENT_PERMISSION_DENIED'}]);assert.equal((await f.rows(dto.id)).length,1);});
    for(const [data,reason]of [[{isActive:false},'RECIPIENT_INACTIVE'],[{authUserId:null},'RECIPIENT_UNMAPPED']]){const {dto}=await f.pending(type),c=capture();await f.admin.user.update({where:{id:f.creator.id},data});try{await f.receipt(type,dto.id,refused,c.service);assert.deepEqual(c.results,[{status:'SKIPPED',reason}]);}finally{await f.admin.user.update({where:{id:f.creator.id},data:{isActive:true,authUserId:f.creator.authUserId}});}assert.equal((await f.rows(dto.id)).length,1);}
   });
   await t.test(type+' actual notification ACL/FK/CHECK failures roll back every RECEIVED field and history',async()=>{
    for(const fault of ['ACL','FK','CHECK']){
     const {a,dto}=await f.pending(type),before=await f.snapshot(a,dto.id);let attempted=false;
     const db=instrumentRuntime(f.runtime,tx=>new Proxy(tx,{get(target,key){if(key==='$queryRaw')return(parts,...values)=>{if(parts.join(' ').includes('INSERT INTO public.notifications')){attempted=true;if(fault==='FK')values[0]=9223372036854775807n;if(fault==='CHECK')values[2]='INVALID_EVENT';}return target.$queryRaw(parts,...values);};return typeof target[key]==='function'?target[key].bind(target):target[key];}}));
     if(fault==='ACL')await f.admin.$executeRawUnsafe('REVOKE INSERT ON public.notifications FROM ips_app_runtime_v1');
     try{await assert.rejects(f.receipt(type,dto.id,received,new MovementService(db)),error=>error.meta?.code===(fault==='ACL'?'42501':fault==='FK'?'23503':'23514'));}finally{if(fault==='ACL')await f.admin.$executeRawUnsafe('GRANT INSERT ON public.notifications TO ips_app_runtime_v1');}
     assert.equal(attempted,true);assert.deepEqual(await f.snapshot(a,dto.id),before);
    }
   });
   await t.test(type+' technical grant and business-history errors are not skips; NOT_RECEIVED insert fault rolls back receipt audit/guard',async()=>{
    for(const fault of ['GRANT','HISTORY','NOT_RECEIVED']){
     const {a,dto}=await f.pending(type),before=await f.snapshot(a,dto.id);let attempted=false;
     const db=instrumentRuntime(f.runtime,tx=>new Proxy(tx,{get(target,key){
      if(key==='$queryRaw')return(parts,...values)=>{const sql=parts.join(' ');if((fault==='GRANT'&&sql.includes('FROM public.permission_scope_grants')&&values[0]===f.creator.id)||(fault==='NOT_RECEIVED'&&sql.includes('INSERT INTO public.notifications'))){attempted=true;return target.$queryRaw`SELECT 1/0`;}return target.$queryRaw(parts,...values);};
      if(key==='assetHistory'&&fault==='HISTORY')return new Proxy(target.assetHistory,{get(delegate,op){if(op==='create')return()=>{attempted=true;return target.$queryRaw`SELECT 1/0`;};return typeof delegate[op]==='function'?delegate[op].bind(delegate):delegate[op];}});
      return typeof target[key]==='function'?target[key].bind(target):target[key];}}));
     await assert.rejects(f.receipt(type,dto.id,fault==='NOT_RECEIVED'?refused:received,new MovementService(db)));assert.equal(attempted,true);assert.deepEqual(await f.snapshot(a,dto.id),before);await assert.rejects(f.create(type,a),{code:'ASSET_PENDING_TRANSACTION'});
    }
   });
   await t.test(type+' mapper failure after real notification INSERT rolls back deliver and notification',async()=>{
    const a=await f.asset(),draft=await f.create(type,a),before=await f.snapshot(a,draft.id);let inserted=false;
    const db=instrumentRuntime(f.runtime,tx=>new Proxy(tx,{get(target,key){if(key==='$queryRaw')return async(parts,...values)=>{const rows=await target.$queryRaw(parts,...values);if(parts.join(' ').includes('INSERT INTO public.notifications'))inserted=rows.length===1;return rows;};if(key==='asset')return new Proxy(target.asset,{get(delegate,op){if(op==='findMany')return()=>{throw Error('Required mapper fixture');};return typeof delegate[op]==='function'?delegate[op].bind(delegate):delegate[op];}});return typeof target[key]==='function'?target[key].bind(target):target[key];}}));
    await assert.rejects(f.deliver(type,draft.id,new MovementService(db)));assert.equal(inserted,true);assert.deepEqual(await f.snapshot(a,draft.id),before);
   });
   await t.test(type+' cancel DRAFT and invalid/unauthorized transitions never emit',async()=>{
    const a=await f.asset(),draft=await f.create(type,a),cancel=type==='TRANSFER'?'cancelTransfer':'cancelRecovery';await f.service[cancel](f.creator.id,BigInt(draft.id),{reason:'Draft cancel'});assert.equal((await f.rows(draft.id)).length,0);
    await assert.rejects(f.receipt(type,draft.id),{code:'INVALID_TRANSACTION_STATUS'});await assert.rejects(f.deliver(type,draft.id),{code:'INVALID_TRANSACTION_STATUS'});assert.equal((await f.rows(draft.id)).length,0);
   });
   outcomes.push({type,sixEventContract:true,fullReceivedRollback:true,notReceivedResponsibilityPreserved:true,technicalErrorsNotSkips:true});
  }
  await t.test('transfer inspection and recovery condition semantics stay authoritative',async()=>{
   const a=await f.asset({conditionStatus:'DEGRADED'}),draft=await f.create('TRANSFER',a);await assert.rejects(f.deliver('TRANSFER',draft.id),{code:'INSPECTION_REQUIRED'});assert.equal((await f.rows(draft.id)).length,0);
   await f.service.deliverTransfer(f.creator.id,BigInt(draft.id),{...f.delivery,inspection:{result:'ELIGIBLE_FOR_TRANSFER',note:'Private inspection'}});await f.receipt('TRANSFER',draft.id);const after=await f.snapshot(a,draft.id);assert.equal(after.asset.conditionStatus,'DEGRADED');assert.equal(after.header.items[0].inspectionResult,'ELIGIBLE_FOR_TRANSFER');
   const b=await f.asset({conditionStatus:'BROKEN'}),recovery=await f.create('RECOVERY',b);await f.deliver('RECOVERY',recovery.id);await f.receipt('RECOVERY',recovery.id);assert.equal((await f.snapshot(b,recovery.id)).asset.conditionStatus,'BROKEN');
  });
  assert.equal((await f.verify()).profile.pass,true);
  if(process.env.NOTIFICATION_EVIDENCE_DIR)writeFileSync(join(process.env.NOTIFICATION_EVIDENCE_DIR,'movement-runtime.json'),JSON.stringify({runtimeIdentity:f.runtimeIdentity,stage10ProfilePass:true,outcomes,sameCallerTransaction:true,providerBanCheckedAtEmission:false,sharedDeploymentApproved:false},null,2)+'\n');
 }finally{await f.close();}
});
