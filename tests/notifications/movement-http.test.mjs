import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {notificationHttpFixture} from './api.fixture.mjs';
import {movementFixture,received,refused,reconcile} from './movement.fixture.mjs';
const success=(reply,status)=>{assert.equal(reply.status,status,reply.text);assert.equal(reply.json.success,true);return reply.json.data;};

test('Movement HTTP through real Next/resolver/business/Core and dedicated native runtime',{
 skip:!process.env.NOTIFICATION_TEST_CLUSTER_URL&&'Requires explicit isolated Notification cluster',timeout:300000,
},async t=>{
 const http=await notificationHttpFixture({movementRoutes:true});let f;const workflows=[];
 try{
  f=await movementFixture(http);
  async function api(path,{actor=f.creator,method='GET',body}={}){const response=await fetch(http.app.base+path,{method,headers:{Authorization:'Bearer '+http.auth.token(actor),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});const text=await response.text();return{status:response.status,text,json:response.headers.get('content-type')?.includes('application/json')?JSON.parse(text):null};}
  const inbox=user=>f.api('',{actor:user});
  const prefix=type=>type==='TRANSFER'?'/api/transfers':'/api/recoveries';
  async function pending(type){const a=await f.asset(),draft=success(await api(prefix(type),{method:'POST',body:f.input(type,a)}),201);success(await api(prefix(type)+'/'+draft.id+'/deliver',{method:'POST',body:f.delivery}),200);return{a,draft};}
  for(const type of ['TRANSFER','RECOVERY'])for(const result of [received,refused])await t.test(type+' '+result.result+' business to inbox/target API with state/history and reconcile semantics',async()=>{
   const a=await f.asset(),draft=success(await api(prefix(type),{method:'POST',body:f.input(type,a)}),201);assert.equal((await f.rows(draft.id)).length,0);
   success(await api(prefix(type)+'/'+draft.id,{method:'PATCH',body:{reason:'Edited draft'}}),200);assert.equal((await f.rows(draft.id)).length,0);
   const beforeCount=success(await f.api('/unread-count',{actor:f.receiver(type)}),200).unreadCount;
   success(await api(prefix(type)+'/'+draft.id+'/deliver',{method:'POST',body:f.delivery}),200);
   const rows=success(await inbox(f.receiver(type)),200);assert.equal(rows.filter(n=>n.referenceId===draft.id&&n.eventType===type+'_HANDOVER_PENDING').length,1);
   assert.equal(success(await f.api('/unread-count',{actor:f.receiver(type)}),200).unreadCount,beforeCount+1);
   success(await api(prefix(type)+'/'+draft.id,{actor:f.receiver(type)}),200);
   const before=await f.snapshot(a,draft.id);const reply=success(await api(prefix(type)+'/'+draft.id+'/receipt',{actor:f.receiver(type),method:'POST',body:result}),200);
   for(const key of ['notificationId','notificationStatus','notification'])assert.equal(Object.hasOwn(reply,key),false);
   const creator=success(await inbox(f.creator),200);assert.equal(creator.filter(n=>n.referenceId===draft.id&&n.eventType===type+'_'+result.result).length,1);
   success(await api(prefix(type)+'/'+draft.id),200);let state=await f.snapshot(a,draft.id);
   if(result.result==='RECEIVED'){assert.equal(state.header.status,'COMPLETED');assert.equal(state.history[0].eventType,type==='TRANSFER'?'TRANSFERRED':'RECOVERED');assert.equal(state.asset.custodianId,type==='TRANSFER'?f.receiver(type).id:null);}
   else{assert.equal(state.header.status,'PENDING');assert.equal(state.header.receiptResult,'NOT_RECEIVED');assert.deepEqual(state.asset,before.asset);assert.equal(state.history.length,0);await assert.rejects(f.create(type,a),{code:'ASSET_PENDING_TRANSACTION'});
    success(await api('/api/movements/'+draft.id+'/reconcile',{method:'POST',body:reconcile}),200);state=await f.snapshot(a,draft.id);assert.equal(state.header.status,'CANCELLED');assert.equal(state.history[0].eventType,'RECONCILED');assert.equal(state.notifications.length,2);
   }
   workflows.push({type,result:result.result,createStatus:201,deliverStatus:200,receiptStatus:200,targetDetailStatus:200,finalStatus:state.header.status,notificationCount:state.notifications.length,assetHistory:state.history.map(h=>h.eventType)});
  });
  await t.test('business-created notifications remain self-isolated for foreign/missing/ADMIN and read-all; revoke preserves inbox but target denies',async()=>{
   const {draft}=await pending('TRANSFER'),[row]=await f.rows(draft.id);assert.equal(success(await inbox(f.empty),200).some(n=>n.id===row.id.toString()),false);
   for(const [actor,id]of [[f.empty,row.id],[f.empty,9223372036854775807n],[f.administrator,row.id]])assert.equal((await f.api('/'+id+'/read',{actor,method:'PATCH'})).status,404);
   success(await f.api('/read-all',{actor:f.empty,method:'PATCH'}),200);assert.equal((await f.rows(draft.id))[0].readAt,null);
   const grants=await f.admin.permissionScopeGrant.findMany({where:{userRole:{userId:f.receiver('TRANSFER').id},rolePermission:{permission:{permissionCode:'asset.transfer.read'}}}});
   await f.admin.permissionScopeGrant.updateMany({where:{id:{in:grants.map(g=>g.id)}},data:{revokedAt:new Date()}});
   try{assert.equal(success(await inbox(f.receiver('TRANSFER')),200).some(n=>n.id===row.id.toString()),true);success(await f.api('/'+row.id+'/read',{actor:f.receiver('TRANSFER'),method:'PATCH'}),200);assert.equal((await api('/api/transfers/'+draft.id,{actor:f.receiver('TRANSFER')})).status,403);}finally{for(const g of grants)await f.admin.permissionScopeGrant.update({where:{id:g.id},data:{revokedAt:g.revokedAt}});}
   workflows.push({flow:'isolation/revoke',foreign:404,missing:404,adminForeign:404,historicalInbox:200,targetAfterRevoke:403});
  });
  for(const type of ['TRANSFER','RECOVERY'])await t.test(type+' HTTP INSERT ACL fault returns sanitized 500 and rolls back every RECEIVED field',async()=>{
   const {a,draft}=await pending(type),before=await f.snapshot(a,draft.id);await f.admin.$executeRawUnsafe('REVOKE INSERT ON public.notifications FROM ips_app_runtime_v1');
   try{const reply=await api(prefix(type)+'/'+draft.id+'/receipt',{actor:f.receiver(type),method:'POST',body:received});assert.equal(reply.status,500);assert.equal(reply.json.success,false);assert.doesNotMatch(reply.text,/Prisma|INSERT|postgresql|permission denied|stack/i);}finally{await f.admin.$executeRawUnsafe('GRANT INSERT ON public.notifications TO ips_app_runtime_v1');}
   assert.deepEqual(await f.snapshot(a,draft.id),before);workflows.push({type,flow:'technical rollback',http:500,fullStateUnchanged:true});
  });
  await t.test('ADMIN/invalid requests do not emit or accept caller notification content',async()=>{const a=await f.asset(),count=await f.admin.notification.count();assert.equal((await api('/api/transfers',{actor:f.administrator,method:'POST',body:f.input('TRANSFER',a)})).status,403);assert.equal((await api('/api/recoveries',{method:'POST',body:{...f.input('RECOVERY',a),recipientId:'13'}})).status,400);assert.equal(await f.admin.notification.count(),count);});
  assert.equal((await f.verify()).profile.pass,true);
  if(process.env.NOTIFICATION_EVIDENCE_DIR)writeFileSync(join(process.env.NOTIFICATION_EVIDENCE_DIR,'movement-http-runtime.json'),JSON.stringify({...http.evidence,workflows,mockedBusinessService:false,mockedNotificationRepository:false,finalProfilePass:true,supabaseUsed:false,sharedDeploymentApproved:false},null,2)+'\n');
 }finally{if(f)await f.close();await http.close();}
});
