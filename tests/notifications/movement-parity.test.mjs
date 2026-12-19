import{test}from'node:test';
import assert from'node:assert/strict';
import{movementFixture,refused}from'./movement.fixture.mjs';
test('Movement authority parity: role/hierarchy/source-destination/every-item guards and self workflows',{
 skip:!process.env.NOTIFICATION_TEST_CLUSTER_URL&&'Requires explicit isolated Notification cluster',timeout:180000,
},async t=>{
 const f=await movementFixture();
 const detail=(type,id)=>type==='TRANSFER'?f.service.detailTransfer(f.creator.id,BigInt(id)):f.service.detailRecovery(f.creator.id,BigInt(id));
 async function suspendRead(type,run){const rows=await f.admin.permissionScopeGrant.findMany({where:{userRole:{userId:f.creator.id},rolePermission:{permission:{permissionCode:'asset.'+type.toLowerCase()+'.read'}},revokedAt:null}});await f.admin.permissionScopeGrant.updateMany({where:{id:{in:rows.map(r=>r.id)}},data:{revokedAt:new Date()}});try{return await run();}finally{for(const r of rows)await f.admin.permissionScopeGrant.update({where:{id:r.id},data:{revokedAt:r.revokedAt}});}}
 async function grantRun(type,scope,targets,run,role='NVQLTS'){const g=await f.grant(f.creator,'asset.'+type.toLowerCase()+'.read',scope,targets,role);try{return await run(g);}finally{await f.admin.permissionScopeGrant.update({where:{id:g.id},data:{revokedAt:new Date()}});}}
 try{
  for(const type of ['TRANSFER','RECOVERY']){
   await t.test(type+' creator changes from NVQLTS to NVKT with DEPARTMENT_TREE covering both ends: FULL and result still allowed',async()=>{
    if(type==='TRANSFER')await f.admin.user.update({where:{id:f.receiver(type).id},data:{departmentId:f.destination.id}});
    const a=await f.asset(),draft=await f.create(type,a,type==='TRANSFER'?{departmentId:f.destination.id.toString()}:{});await f.deliver(type,draft.id);
    const roles=await f.admin.userRole.findMany({where:{userId:f.creator.id,role:{roleCode:'NVQLTS'}}});await f.admin.userRole.updateMany({where:{id:{in:roles.map(r=>r.id)}},data:{isActive:false}});
    try{await grantRun(type,'DEPARTMENT_TREE',{departmentId:f.department.id},async()=>{assert.equal((await detail(type,draft.id)).visibility,'FULL');await f.receipt(type,draft.id);assert.equal((await f.rows(draft.id)).at(-1).eventType,type+'_RECEIVED');},'NVKT');}
    finally{for(const r of roles)await f.admin.userRole.update({where:{id:r.id},data:{isActive:r.isActive}});}
   });
   await t.test(type+' LOCATION_TREE FULL, every-item outside scope and nonempty guard match actual business detail',async()=>{
    const root=await f.admin.location.create({data:{locationCode:'MP-'+type,locationName:'Fixture root',locationType:'AREA'}});await f.admin.location.updateMany({where:{id:{in:[f.warehouse.id,f.room.id]}},data:{parentId:root.id}});
    const{dto}=await f.pending(type);await f.receipt(type,dto.id);const id=BigInt(dto.id);
    await suspendRead(type,async()=>grantRun(type,'LOCATION_TREE',{locationId:root.id},async()=>{
     assert.equal((await detail(type,id)).visibility,'FULL');
     const check=()=>f.runtime.$transaction(async tx=>f.eligibility.evaluate(tx,f.creator.id,await f.repository.lockAndFindBusinessReference(tx,id),type+'_RECEIVED'));
     assert.equal((await check()).status,'ELIGIBLE');
     const outside=await f.admin.location.create({data:{locationCode:'MP-OUT-'+type,locationName:'Outside',locationType:'ROOM',departmentId:f.outside.id}}),other=await f.asset({departmentId:f.outside.id,locationId:outside.id});
     const original=await f.admin.assetTransactionItem.findFirstOrThrow({where:{transactionId:id}});let extra;
     try{
      extra=await f.admin.assetTransactionItem.create({data:{transactionId:id,assetId:other.id,fromDepartmentId:f.outside.id,toDepartmentId:f.outside.id,fromLocationId:outside.id,toLocationId:outside.id,toCustodianId:null}});
      await assert.rejects(detail(type,id),{code:type+'_NOT_FOUND'});assert.equal((await check()).reason,'RECIPIENT_OUT_OF_SCOPE');
      await f.admin.assetTransactionItem.delete({where:{id:extra.id}});extra=undefined;await f.admin.assetTransactionItem.delete({where:{id:original.id}});
      await assert.rejects(detail(type,id),{code:type+'_NOT_FOUND'});assert.equal((await check()).reason,'RECIPIENT_OUT_OF_SCOPE');
     }finally{if(extra)await f.admin.assetTransactionItem.delete({where:{id:extra.id}});if(!await f.admin.assetTransactionItem.findUnique({where:{id:original.id}}))await f.admin.assetTransactionItem.create({data:original});}
    }));
   });
   await t.test(type+' invalid creator hierarchy after business writes throws and rolls back instead of skipping',async()=>{
    const{a,dto}=await f.pending(type),before=await f.snapshot(a,dto.id);
    await suspendRead(type,async()=>grantRun(type,'DEPARTMENT_TREE',{departmentId:f.department.id},async()=>{
     await f.admin.department.update({where:{id:f.department.id},data:{isActive:false}});
     try{await assert.rejects(f.receipt(type,dto.id),{code:'INVALID_SECURITY_GRANT'});}finally{await f.admin.department.update({where:{id:f.department.id},data:{isActive:true}});}
    }));assert.deepEqual(await f.snapshot(a,dto.id),before);
   });
   await t.test(type+' valid self-recipient workflow keeps pending and result self-notifications without fanout or auto-grants',async()=>{
    await f.grant(f.creator,'asset.'+type.toLowerCase()+'.receive','SELF');const a=await f.asset(),data=type==='TRANSFER'?{custodianId:f.creator.id.toString()}:{expectedReceiverId:f.creator.id.toString()};
    const draft=await f.create(type,a,data),before=await f.admin.permissionScopeGrant.count();await f.deliver(type,draft.id);
    if(type==='TRANSFER')await f.service.receiptTransfer(f.creator.id,BigInt(draft.id),refused);else await f.service.receiptRecovery(f.creator.id,BigInt(draft.id),refused);
    const rows=await f.rows(draft.id);assert.equal(rows.length,2);assert.ok(rows.every(r=>r.recipientId===f.creator.id&&r.actorId===f.creator.id));assert.equal(await f.admin.permissionScopeGrant.count(),before);
   });
  }
  await t.test('location-only change retains business history and never creates notification',async()=>{
   const location=await f.admin.location.create({data:{locationCode:'MP-CHANGE',locationName:'Fixture location',locationType:'ROOM',departmentId:f.source.id}}),a=await f.asset(),before=await f.admin.notification.count();await f.service.changeLocation(f.creator.id,a.assetCode,{locationId:location.id.toString(),reason:'Fixture location move'});assert.equal(await f.admin.notification.count(),before);assert.equal((await f.admin.assetHistory.findFirstOrThrow({where:{assetId:a.id}})).eventType,'LOCATION_CHANGED');
  });
  assert.equal((await f.verify()).profile.pass,true);
 }finally{await f.close();}
});
