import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {movementFixture,MovementService,received,refused,reconcile} from './movement.fixture.mjs';
import {AllocationService,assertWaiting} from './allocation.fixture.mjs';
import {proveContention} from '../allocation/contention.mjs';
import {deferred} from './core.fixture.mjs';
const reached=(barrier,operation)=>Promise.race([barrier.promise,operation.then(()=>{throw Error('Operation finished before barrier');})]);

test('Movement concurrency: native runtime, observed blocking edges, real final business and inbox states',{
 skip:!process.env.NOTIFICATION_TEST_CLUSTER_URL&&'Requires explicit isolated Notification cluster',timeout:300000,
},async t=>{
 const f=await movementFixture(),scenarios=[];
 function observer(){const edges=[];return{edges,db:new Proxy(f.admin,{get(target,key){if(key==='$queryRaw')return async(parts,...values)=>{const result=await target.$queryRaw(parts,...values);if(parts.join(' ').includes('pg_blocking_pids')&&result[0]?.blockers?.length)edges.push({waiterPid:values[0],blockingPids:result[0].blockers});return result;};return typeof target[key]==='function'?target[key].bind(target):target[key];}})};}
 async function contend(table,first,second){const observed=observer();const result=await proveContention(f.runtime,f.second,observed.db,table,
  db=>first(new MovementService(db)),db=>second(new MovementService(db)));
  scenarios.push({table,coordination:'Independent PIDs + existing proveContention observed pg_blocking_pids before lock release',blockingEdges:observed.edges,outcomes:result.map(r=>r.status==='fulfilled'?{status:r.status}:{status:r.status,code:r.reason.code})});return result;}
 function one(result,code){assert.equal(result.filter(r=>r.status==='fulfilled').length,1);assert.equal(result.find(r=>r.status==='rejected').reason.code,code);}
 function pause(){const at=deferred(),release=deferred();return{at,release,service:new MovementService(f.runtime,undefined,undefined,{async emitForBusinessEvent(tx,c){const result=await f.notifications.emitForBusinessEvent(tx,c);const[{pid}]=await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;at.resolve({pid,result});await release.promise;return result;}})};}
 try{
  for(const type of ['TRANSFER','RECOVERY']){
   await t.test(type+' two deliver requests overlap: one pending event and original conflict',async()=>{
    const a=await f.asset(),draft=await f.create(type,a),result=await contend('asset_transactions',s=>f.deliver(type,draft.id,s),s=>f.deliver(type,draft.id,s));one(result,'INVALID_TRANSACTION_STATUS');assert.equal((await f.rows(draft.id)).length,1);
   });
   await t.test(type+' two receipts and both RECEIVED/NOT_RECEIVED winner orders exclude contradictory results',async()=>{
    for(const [first,second]of [[received,received],[received,refused],[refused,received]]){
     const {a,dto}=await f.pending(type),before=await f.snapshot(a,dto.id),result=await contend('asset_transactions',s=>f.receipt(type,dto.id,first,s),s=>f.receipt(type,dto.id,second,s));one(result,'RECEIPT_ALREADY_CONFIRMED');
     const state=await f.snapshot(a,dto.id);assert.equal(state.header.receiptResult,first.result);assert.equal(state.notifications.length,2);assert.equal(state.notifications.filter(n=>n.eventType===type+'_'+first.result).length,1);
     if(first.result==='NOT_RECEIVED'){assert.equal(state.header.status,'PENDING');assert.deepEqual(state.asset,before.asset);assert.equal(state.history.length,0);}else{assert.equal(state.header.status,'COMPLETED');assert.equal(state.history.length,1);}
    }
   });
   await t.test(type+' NOT_RECEIVED and reconcile overlap: both legal transitions commit, only one result event',async()=>{
    const {a,dto}=await f.pending(type),result=await contend('asset_transactions',s=>f.receipt(type,dto.id,refused,s),s=>s.reconcile(f.creator.id,BigInt(dto.id),reconcile));assert.equal(result.filter(r=>r.status==='fulfilled').length,2);
    const state=await f.snapshot(a,dto.id);assert.equal(state.header.status,'CANCELLED');assert.equal(state.header.receiptResult,'NOT_RECEIVED');assert.equal(state.notifications.length,2);assert.equal(state.history[0].eventType,'RECONCILED');
    await assert.rejects(f.service.reconcile(f.creator.id,BigInt(dto.id),reconcile),{code:'INVALID_TRANSACTION_STATUS'});assert.equal((await f.rows(dto.id)).length,2);
   });
   for(const mode of ['revoke','deactivate'])await t.test(type+' '+mode+' after emission waits for eligibility; before result emission causes expected skip',async()=>{
    const user=f.receiver(type),permission='asset.'+type.toLowerCase()+'.read',grant=await f.admin.permissionScopeGrant.findFirstOrThrow({where:{userRole:{userId:user.id},rolePermission:{permission:{permissionCode:permission}},revokedAt:null}});
    const a=await f.asset(),draft=await f.create(type,a),p=pause(),operation=f.deliver(type,draft.id,p.service);let writer;
    try{
     const locked=await reached(p.at,operation),started=deferred();writer=f.admin.$transaction(async tx=>{const[{pid}]=await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;started.resolve(pid);if(mode==='revoke')await tx.permissionScopeGrant.update({where:{id:grant.id},data:{revokedAt:new Date()}});else await tx.user.update({where:{id:user.id},data:{isActive:false}});});
     const waiterPid=await started.promise;const wait={...await assertWaiting(f.admin,waiterPid,locked.pid),waiterPid};p.release.resolve();await operation;await writer;assert.equal((await f.rows(draft.id)).length,1);
     scenarios.push({type,mode,order:'emission before writer',wait,notifications:1});
    }finally{p.release.resolve();await Promise.allSettled([operation,...(writer?[writer]:[])]);await f.admin.permissionScopeGrant.update({where:{id:grant.id},data:{revokedAt:grant.revokedAt}});await f.admin.user.update({where:{id:user.id},data:{isActive:true}});}
    // Result recipient is the creator; changing it must not invalidate the
    // designated receiver's legitimate business receipt before emission.
    const {dto}=await f.pending(type),ready=deferred(),release=deferred(),entered=deferred();
    const creatorGrant=await f.admin.permissionScopeGrant.findFirstOrThrow({where:{userRole:{userId:f.creator.id},rolePermission:{permission:{permissionCode:permission}},scopeType:'ALL',revokedAt:null}});
    const mutation=f.admin.$transaction(async tx=>{const[{pid}]=await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;if(mode==='deactivate')await tx.user.update({where:{id:f.creator.id},data:{isActive:false}});else await tx.permissionScopeGrant.update({where:{id:creatorGrant.id},data:{revokedAt:new Date()}});ready.resolve(pid);await release.promise;},{timeout:15000});let receipt;
    try{const pid=await ready.promise,results=[];const service=new MovementService(f.runtime,undefined,undefined,{async emitForBusinessEvent(tx,c){const[{pid}]=await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;entered.resolve(pid);const result=await f.notifications.emitForBusinessEvent(tx,c);results.push(result);return result;}});
     receipt=f.receipt(type,dto.id,received,service);const waiterPid=await reached(entered,receipt);const wait={...await assertWaiting(f.admin,waiterPid,pid),waiterPid};release.resolve();await mutation;await receipt;assert.equal(results[0].status,'SKIPPED');assert.equal((await f.rows(dto.id)).length,1);scenarios.push({type,mode,order:'writer before result eligibility',wait,business:'COMPLETED',resultNotifications:0});
    }finally{release.resolve();await Promise.allSettled([mutation,...(receipt?[receipt]:[])]);await f.admin.user.update({where:{id:f.creator.id},data:{isActive:true}});await f.admin.permissionScopeGrant.update({where:{id:creatorGrant.id},data:{revokedAt:creatorGrant.revokedAt}});}
   });
   await t.test(type+' mark-read and read-all during paused real result INSERT preserve isolation/first read',async()=>{
    const {dto}=await f.pending(type),[old]=await f.rows(dto.id),p=pause(),operation=f.receipt(type,dto.id,received,p.service);
    try{await reached(p.at,operation);assert.equal((await f.rows(dto.id)).length,1);const read=await f.notifications.markRead(f.receiver(type).id,old.id);await f.notifications.markAllRead(f.creator.id);p.release.resolve();await operation;const rows=await f.rows(dto.id);assert.equal(rows[0].readAt.toISOString(),read.readAt);assert.equal(rows[1].readAt,null);scenarios.push({type,race:'read/read-all during uncommitted result insert',barrier:'After actual INSERT before commit',newResultUnread:true});}finally{p.release.resolve();await Promise.allSettled([operation]);}
   });
  }
  await t.test('TRANSFER versus RECOVERY delivery on one asset: observed asset lock, one responsibility owner',async()=>{
   const a=await f.asset(),transfer=await f.create('TRANSFER',a),recovery=await f.create('RECOVERY',a),result=await contend('assets',s=>f.deliver('TRANSFER',transfer.id,s),s=>f.deliver('RECOVERY',recovery.id,s));one(result,'ASSET_PENDING_TRANSACTION');assert.equal((await f.rows(transfer.id)).length,1);assert.equal((await f.rows(recovery.id)).length,0);
  });
  await t.test('stale Allocation DRAFT versus valid Movement deliver shares asset locking and cannot create second pending owner',async()=>{
   const a=await f.asset({lifecycleStatus:'IN_STOCK',custodianId:null,departmentId:null}),stale=await f.business.create(f.creator.id,f.allocationInput(a,{mode:'DRAFT'})),active=await f.business.create(f.creator.id,f.allocationInput(a));await f.business.receipt(f.allocationReceiver.id,BigInt(active.id),received);
   await f.grant(f.creator,'asset.transfer.receive','SELF');const transfer=await f.create('TRANSFER',a,{custodianId:f.creator.id.toString()});
   const observed=observer();const result=await proveContention(f.runtime,f.second,observed.db,'assets',db=>new MovementService(db).deliverTransfer(f.creator.id,BigInt(transfer.id),{...f.delivery,handoverBy:f.allocationReceiver.id.toString()}),db=>new AllocationService(db).submit(f.creator.id,f.submit(stale.id)));
   assert.equal(result[0].status,'fulfilled');assert.equal(result[1].status,'rejected');assert.equal((await f.rows(stale.id)).length,0);assert.equal((await f.rows(transfer.id)).length,1);scenarios.push({race:'valid movement vs stale allocation draft',blockingEdges:observed.edges,observedAssetBlockingEdge:true,allocationOutcome:result[1].reason.code,bothWorkflowsSimultaneouslyEligible:false});
  });
  if(process.env.NOTIFICATION_EVIDENCE_DIR)writeFileSync(join(process.env.NOTIFICATION_EVIDENCE_DIR,'movement-concurrency.json'),JSON.stringify({runtimeIdentity:f.runtimeIdentity,scenarios,isolation:'READ COMMITTED',maxWait:15000,timeout:60000,unexpectedDeadlock:false,broaderDeadlockFreedomClaimed:false,finalProfilePass:(await f.verify()).profile.pass},null,2)+'\n');
 }finally{await f.close();}
});
