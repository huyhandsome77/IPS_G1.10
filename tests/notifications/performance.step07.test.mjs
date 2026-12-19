import{test}from'node:test';
import assert from'node:assert/strict';
import{performance}from'node:perf_hooks';
import{writeFileSync}from'node:fs';
import{join}from'node:path';
import{PrismaClient}from'@prisma/client';
import{coreFixture,NotificationService}from'./core.fixture.mjs';
test('STEP07 inbox performance plans on representative isolated data and real native runtime',{
 skip:!process.env.NOTIFICATION_TEST_CLUSTER_URL&&'Requires isolated local Notification cluster',timeout:120000,
},async()=>{
 const f=await coreFixture();let measured;
 try{
  await f.admin.$executeRaw`INSERT INTO public.notifications(recipient_id,event_type,event_key,title,message,reference_type,reference_id,created_at,read_at)
   SELECT CASE WHEN n<=40000 THEN ${f.creator.id} ELSE ${f.receiver.id} END,'ALLOCATION_RECEIVED',
    'ALLOCATION:'||n||':ALLOCATION_RECEIVED:V1','Đã tiếp nhận tài sản','Phiếu bàn giao đã được xác nhận tiếp nhận.',
    'ALLOCATION',n,now()-(n||' seconds')::interval,CASE WHEN n%3=0 THEN now() ELSE NULL END
   FROM generate_series(1,50000) AS n`;
  await f.admin.$executeRawUnsafe('ANALYZE public.notifications');
  const plans=[];
  const explain=async(name,sql,args)=>{const start=performance.now();const rows=await f.runtime.$queryRawUnsafe('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '+sql,...args);plans.push({name,clientElapsedMs:performance.now()-start,explain:rows[0]['QUERY PLAN']});};
  for(const[offset,name]of [[0,'list-first-page'],[30000,'list-offset-30000'],[2000000,'list-beyond-dataset']])await explain(name,'SELECT id,event_type,title,message,reference_type,reference_id,read_at,created_at FROM public.notifications WHERE recipient_id=$1 ORDER BY created_at DESC,id DESC LIMIT 20 OFFSET $2',[f.creator.id,offset]);
  await explain('list-unread','SELECT id FROM public.notifications WHERE recipient_id=$1 AND read_at IS NULL ORDER BY created_at DESC,id DESC LIMIT 20',[f.creator.id]);
  await explain('list-read','SELECT id FROM public.notifications WHERE recipient_id=$1 AND read_at IS NOT NULL ORDER BY created_at DESC,id DESC LIMIT 20',[f.creator.id]);
  await explain('count-unread','SELECT count(*) FROM public.notifications WHERE recipient_id=$1 AND read_at IS NULL',[f.creator.id]);
  const oldUnread=await f.runtime.notification.count({where:{recipientId:f.creator.id,readAt:null}}),sentinel=new Error('ROLLBACK_EXPLAIN_ONLY');
  await assert.rejects(f.runtime.$transaction(async tx=>{
   for(const[name,sql,args]of[
    ['mark-one','UPDATE public.notifications SET read_at=GREATEST(created_at,statement_timestamp()) WHERE id=$1 AND recipient_id=$2 AND read_at IS NULL RETURNING id',[1n,f.creator.id]],
    ['read-all','UPDATE public.notifications SET read_at=GREATEST(created_at,statement_timestamp()) WHERE recipient_id=$1 AND read_at IS NULL',[f.creator.id]],
   ]){const rows=await tx.$queryRawUnsafe('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '+sql,...args);plans.push({name,explain:rows[0]['QUERY PLAN'],rolledBack:true});}
   throw sentinel;
  },{timeout:60000}),e=>e===sentinel);
  assert.equal(await f.runtime.notification.count({where:{recipientId:f.creator.id,readAt:null}}),oldUnread);
  const url=new URL(process.env.NOTIFICATION_TEST_CLUSTER_URL);const[{name}]=await f.admin.$queryRaw`SELECT current_database() AS name`;url.pathname='/'+name;url.username='ips_app_runtime_v1';
  measured=new PrismaClient({datasourceUrl:url.toString(),log:[{emit:'event',level:'query'}]});let queries=[];measured.$on('query',event=>queries.push({kind:event.query.trim().split(/\s+/)[0],durationMs:event.duration}));
  const service=new NotificationService(measured),operations=[];
  for(const[name,call]of[['list',()=>service.list(f.creator.id,{page:1,limit:20})],['unread-count',()=>service.unreadCount(f.creator.id)],['mark-read',()=>service.markRead(f.creator.id,1n)],['mark-read-retry',()=>service.markRead(f.creator.id,1n)],['read-all',()=>service.markAllRead(f.creator.id)]]){
   queries=[];const start=performance.now(),result=await call();operations.push({name,elapsedMs:performance.now()-start,queries:[...queries],returnedCount:Array.isArray(result.data)?result.data.length:undefined,updatedCount:result.updatedCount});
  }
  assert.equal(operations[0].returnedCount,20);assert.equal((await service.unreadCount(f.creator.id)).unreadCount,0);
  const report={dataset:{total:50000,recipientRows:40000,otherRecipientRows:10000,initialUnread:oldUnread},runtime:'ips_app_runtime_v1',plans,operations,clientMemory:process.memoryUsage(),databaseMemoryMeasured:false,productionSlaClaimed:false,indexScanRequired:false,profilePass:(await f.verify()).profile.pass};
  if(process.env.NOTIFICATION_EVIDENCE_DIR)writeFileSync(join(process.env.NOTIFICATION_EVIDENCE_DIR,'performance.json'),JSON.stringify(report,null,2)+'\n');
 }finally{await measured?.$disconnect();await f.close();}
});
