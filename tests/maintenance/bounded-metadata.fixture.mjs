import '../allocation/register.mjs';
import {Prisma,PrismaClient} from '@prisma/client';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {foundationFixture,migrate12,stringify} from './resume-foundation.fixture.mjs';
import {prepareResumeRuntimeProfile} from '../../scripts/prepare-maintenance-resume-runtime-profile.mjs';
import {verifyResumeLocal} from '../../scripts/verify-maintenance-resume-local.mjs';
const require=createRequire(import.meta.url);
export const metadata=require('../../src/modules/maintenance/maintenance-metadata.repository.ts');
export const proof=require('../../src/modules/maintenance/maintenance-context-proof.ts');
export const end=require('../../src/modules/maintenance/maintenance-end-assessment.proof.ts');
export const codec=require('../../src/modules/maintenance/maintenance-checkpoint.codec.ts');
export const cal=require('../../src/modules/maintenance/maintenance.calendar.ts');
export const budget=Object.freeze({pageSize:64,maxFacts:1000000,maxQueries:10000,maxPayloadBytes:128*1024*1024,maxCalendarProbes:2000000,maxResidentFacts:2048,maxDurationMs:25000,statementTimeoutMs:10000});
export const evidence='docs/reports/evidence/MAINTENANCE-STEP-05.4-CONTINUATION/';
export const save=(name,data)=>writeFileSync(evidence+name,stringify(data)+'\n');
export const checklist=[{key:'inspect',label:'Inspect',required:true,measurementRequired:false}];
export async function fixture(){
  const f=await foundationFixture(),clients=[];
  try{
    migrate12(f.upgrade);f.psql(await prepareResumeRuntimeProfile({database:f.upgrade.name,port:54329,dataDirectory:f.h.directory,adminRole:'maintenance_local_admin'}));
    const profile=await verifyResumeLocal({env:f.env});
    const counters={sql:0,totalMs:0,maxMs:0},samples=new Map();
    function runtime(){const url=new URL(f.upgrade.url);url.username='ips_app_runtime_v1';url.searchParams.set('connection_limit','1');const db=new PrismaClient({datasourceUrl:url.toString(),log:[{emit:'event',level:'query'}]});
      db.$on('query',e=>{counters.sql++;counters.totalMs+=e.duration;counters.maxMs=Math.max(counters.maxMs,e.duration);if(e.query.includes('FROM public.maintenance_periods p')&&e.query.includes('LIMIT')&&!e.query.startsWith('EXPLAIN'))samples.set(e.query.includes("p.status='NOT_APPLICABLE'")?'holes':'periods',{query:e.query,params:e.params});});clients.push(db);return db;}
    const db=runtime();let userNo=0,assetNo=0,planNo=0;
    const owner=f.owner,old=new Date('2000-01-01T00:00:00Z');
    const dep=await owner.department.create({data:{departmentCode:'BM-ROOT',departmentName:'Synthetic root'}}),child=await owner.department.create({data:{departmentCode:'BM-CHILD',departmentName:'Synthetic child',parentId:dep.id}}),outside=await owner.department.create({data:{departmentCode:'BM-OUT',departmentName:'Synthetic outside'}});
    const location=await owner.location.create({data:{locationCode:'BM-ROOT',locationName:'Synthetic root',departmentId:dep.id,locationType:'WAREHOUSE'}}),locationChild=await owner.location.create({data:{locationCode:'BM-CHILD',locationName:'Synthetic child',departmentId:child.id,parentId:location.id,locationType:'ROOM'}});
    async function user(roleCode='NVKT',permissions=['maintenance.plan.manage'],scope='ALL',targets={}){
      const authUserId=randomUUID();await owner.$executeRaw`INSERT INTO auth.users(id) VALUES(${authUserId}::uuid)`;const tag='bm-'+(++userNo);
      const u=await owner.user.create({data:{fullName:tag,email:tag+'@example.invalid',username:tag,authUserId}}),role=await owner.role.upsert({where:{roleCode},create:{roleCode,roleName:roleCode},update:{}}),ur=await owner.userRole.create({data:{userId:u.id,roleId:role.id,createdAt:old}}),edges=[];
      for(const permissionCode of permissions){const p=await owner.permission.upsert({where:{permissionCode},create:{permissionCode,permissionName:permissionCode},update:{}}),rp=await owner.rolePermission.findFirst({where:{roleId:role.id,permissionId:p.id}})??await owner.rolePermission.create({data:{roleId:role.id,permissionId:p.id,createdAt:old}}),grant=await owner.permissionScopeGrant.create({data:{roleId:role.id,userRoleId:ur.id,rolePermissionId:rp.id,scopeType:scope,...targets,createdAt:old}});edges.push({p,rp,grant});}
      return{id:u.id,user:u,role,ur,edges};
    }
    const actor=await user(),modelId=(await owner.asset.findUniqueOrThrow({where:{id:f.f.assets[0]}})).modelId;
    const [date]=await owner.$queryRaw`SELECT (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS today`;
    const today=cal.businessDate(date.today);
    async function asset(extra={}){return owner.asset.create({data:{assetCode:'BM-'+(++assetNo),assetName:'Synthetic metadata',modelId,createdBy:actor.id,departmentId:dep.id,locationId:location.id,...extra}});}
    async function plan(options={}){
      const a=options.asset??await asset(),p=await owner.maintenancePlan.create({data:{assetId:a.id,planCode:'BM-'+(++planNo),name:'Synthetic metadata',createdBy:actor.id,updatedBy:actor.id,status:options.state??'ACTIVE',createdAt:old,updatedAt:old,generationCursorSequenceNo:options.cursor??0}});
      const anchor=options.anchor??cal.addDays(today,options.distance??-10);
      const r=await owner.maintenancePlanRevision.create({data:{planId:p.id,revisionNo:1,effectiveSequenceNo:1,firstOccurrenceIndex:1,anchorDate:new Date(anchor+'T00:00:00Z'),effectiveFrom:new Date(anchor+'T00:00:00Z'),intervalValue:options.intervalValue??1,intervalUnit:options.unit??'DAY',checklist,reason:'Synthetic',createdBy:actor.id,createdAt:old}});
      return{asset:a,plan:p,revision:r,anchor};
    }
    async function period(b,sequenceNo,status='OPEN',extra={}){
      const due=cal.occurrenceDate(b.anchor,{unit:b.revision.intervalUnit,value:b.revision.intervalValue},BigInt(sequenceNo));
      return owner.maintenancePeriod.create({data:{planId:b.plan.id,assetId:b.asset.id,revisionId:b.revision.id,sequenceNo,occurrenceIndex:sequenceNo,periodCode:'BMP-'+randomUUID(),dueDate:new Date(due+'T00:00:00Z'),status,checklist,createdAt:old,updatedAt:old,...(status==='COMPLETED'?{completedAt:old}:{}),...extra}});
    }
    async function work(p,status='CANCELLED',extra={}){
      const assigned=['ASSIGNED','IN_PROGRESS','COMPLETED'].includes(status),started=['IN_PROGRESS','COMPLETED'].includes(status);
      return owner.maintenanceWork.create({data:{assetId:p.assetId,periodId:p.id,source:'PERIODIC',workCode:'BMW-'+randomUUID(),dueDate:p.dueDate,status,checklist,createdAt:old,updatedAt:old,
        ...(status==='CANCELLED'?{cancelledBy:actor.id,cancelledAt:old,cancelReason:'Synthetic'}:{}),...(assigned?{assignedTo:actor.id,assignedBy:actor.id,assignedAt:old}:{}),...(started?{startedAt:old}:{}),...(status==='COMPLETED'?{completedAt:old}:{}),...extra}});
    }
    async function pause(b,from,through=null,instant=null){return owner.maintenancePause.create({data:{planId:b.plan.id,pausedAt:instant??new Date(from+'T00:00:00+07:00'),pausedBy:actor.id,reason:'Synthetic',...(through?{resumedAt:new Date(through+'T23:59:59+07:00'),resumedBy:actor.id}:{})}});}
    async function operation(b,p,extra={}){
      const [row]=await owner.$queryRaw`INSERT INTO public.maintenance_resume_operations(plan_id,pause_id,revision_id,initiated_by,base_lock_version,row_version,revision_no,original_generation_cursor,classified_through_sequence_no,phase,pause_business_date,verification_cursor,created_at,updated_at)
        VALUES(${b.plan.id},${p.id},${b.revision.id},${actor.id},1,1,${b.revision.revisionNo},${b.plan.generationCursorSequenceNo},${b.plan.generationCursorSequenceNo},'VERIFYING',(${p.pausedAt}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,'{}',${old},${old}) RETURNING id`;
      const pauseDate=cal.businessDateFromInstant(p.pausedAt.toISOString()),binding={planId:b.plan.id.toString(),assetId:b.asset.id.toString(),operationId:row.id.toString(),pauseId:p.id.toString(),revisionId:b.revision.id.toString(),baseLockVersion:'1',rowVersion:'1',revisionNo:b.revision.revisionNo,originalGenerationCursor:b.plan.generationCursorSequenceNo,pauseBusinessDate:pauseDate};
      const checkpoint=extra.checkpoint??codec.initialCheckpoint(binding);
      await owner.$executeRaw`UPDATE public.maintenance_resume_operations SET verification_cursor=${JSON.stringify(checkpoint)}::jsonb WHERE id=${row.id}`;
      return{id:row.id,binding,checkpoint,pause:p};
    }
    const request=(b,purpose='END',op=null)=>({planId:b.plan.id,expectedVersion:b.plan.lockVersion,expectedRevisionNo:b.revision.revisionNo,purpose,...(op?{operationId:op.id,expectedOperationVersion:1n}:{})});
    const transaction=(client,action)=>client.$transaction(action,{isolationLevel:'ReadCommitted',maxWait:15000,timeout:30000});
    async function assess(b,{who=actor,client=db,limits=budget,purpose='END',op=null,inspect}={}){
      const start=performance.now(),sql=counters.sql;let lockedAt=null,proofAt=null;
      const result=await transaction(client,async source=>{
        // Observation only: invoke the actual query on the actual caller TX,
        // then timestamp its successful asset-lock response. No SQL/result,
        // credential, isolation, or production timeout is changed by this seam.
        const tx=new Proxy(source,{get(target,key){const value=Reflect.get(target,key);if(key==='$queryRaw')return async(...args)=>{const rows=await Reflect.apply(value,target,args),text=Array.isArray(args[0])?args[0].join(''):args[0]?.strings?.join('')??'';if(lockedAt===null&&text.includes('FROM public.assets')&&text.includes('FOR UPDATE')&&rows.length)lockedAt=performance.now();return rows;};return value;}});
        const answer=inspect?await inspect(await metadata.openMetadataSession(tx,who,request(b,purpose,op),limits),tx):purpose==='END'?await end.produceGlobalEndAssessment(tx,who,request(b,purpose,op),limits):await proof.produceResumeVerification(tx,who,request(b,purpose,op),limits);proofAt=performance.now();return answer;
      });
      const committedAt=performance.now();
      return{result,elapsedMs:committedAt-start,observedSqlQueries:counters.sql-sql,lockTiming:lockedAt===null?null:{fromAssetLockResponseToProofMs:proofAt-lockedAt,throughCommitMs:committedAt-lockedAt,meaning:'Application observations after lock response and after commit response; server acquisition/release occur within response latency'}};
    }
    async function populate(b,n,status='COMPLETED'){
      await owner.$executeRaw`INSERT INTO public.maintenance_periods(plan_id,asset_id,revision_id,sequence_no,occurrence_index,period_code,due_date,status,checklist,created_at,updated_at,completed_at)
        SELECT ${b.plan.id},${b.asset.id},${b.revision.id},g,g,${'BM-BULK-'+b.plan.id+'-'}||g,${b.anchor}::date+g,${status},${JSON.stringify(checklist)}::jsonb,${old},${old},CASE WHEN ${status}='COMPLETED' THEN ${old}::timestamptz ELSE NULL END FROM generate_series(1,${n}::int)g`;
    }
    save('native-runtime-preflight.json',{profile,node:process.version,prisma:Prisma.prismaVersion.client,postgres:(await owner.$queryRaw`SELECT version() AS v`)[0].v,target:{database:f.upgrade.name,host:'127.0.0.1',port:54329,dataDirectory:f.h.directory,systemIdentifier:(await f.h.admin.$queryRaw`SELECT system_identifier::text AS id FROM pg_control_system()`)[0].id},testBudgets:budget,numericEnvelopeApprovedForProduction:false});
    return{...f,owner,db,runtime,counters,samples,user,actor,asset,plan,period,work,pause,operation,request,transaction,assess,populate,today,dep,child,outside,location,locationChild,async close(){await Promise.allSettled(clients.map(x=>x.$disconnect()));await f.close();}};
  }catch(error){await Promise.allSettled(clients.map(x=>x.$disconnect()));await f.close();throw error;}
}
