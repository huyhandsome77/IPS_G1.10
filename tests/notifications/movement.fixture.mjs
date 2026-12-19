import {createRequire} from 'node:module';
import {allocationFixture} from './allocation.fixture.mjs';
const require=createRequire(import.meta.url);
export const {MovementService}=require('../../src/modules/asset-movement/movement.service.ts');
export const schemas=require('../../src/modules/asset-movement/movement.schema.ts');
export const received={result:'RECEIVED',conditionAfter:'GOOD'};
export const refused={result:'NOT_RECEIVED',note:'Private refusal not for notification'};
export const reconcile={verifiedAtSource:true,observedCondition:'GOOD',note:'Private physical verification'};
export async function movementFixture(existing){
 const f=await allocationFixture(existing);
 const recoveryReceiver=await f.user('movement-recovery-receiver');
 for(const type of ['transfer','recovery'])for(const action of ['create','update','read','deliver','cancel'])await f.grant(f.creator,'asset.'+type+'.'+action);
 for(const permission of ['asset.movement.reconcile','asset.relocation.create'])await f.grant(f.creator,permission);
 for(const permission of ['asset.transfer.read','asset.transfer.receive'])await f.grant(f.receiver,permission,'SELF',{},'NPT');
 for(const permission of ['asset.recovery.read','asset.recovery.receive'])await f.grant(recoveryReceiver,permission,'SELF');
 const service=new MovementService(f.runtime);
 const delivery={handoverBy:f.handover.id.toString(),expectedHandoverAt:'2026-12-21T02:00:00Z'};
 async function asset(extra={}){return f.asset({departmentId:f.source.id,locationId:f.warehouse.id,custodianId:f.handover.id,lifecycleStatus:'IN_USE',...extra});}
 function input(type,a,extra={}){
  return type==='TRANSFER'?schemas.CreateTransferSchema.parse({assetId:a.id.toString(),departmentId:null,custodianId:f.receiver.id.toString(),locationId:f.room.id.toString(),reason:'Fixture transfer',...extra})
   :schemas.CreateRecoverySchema.parse({assetId:a.id.toString(),departmentId:f.source.id.toString(),locationId:f.warehouse.id.toString(),expectedReceiverId:recoveryReceiver.id.toString(),expectedHandoverAt:delivery.expectedHandoverAt,reason:'Fixture recovery',...extra});
 }
 const create=(type,a,extra)=>type==='TRANSFER'?service.createTransfer(f.creator.id,input(type,a,extra)):service.createRecovery(f.creator.id,input(type,a,extra));
 const deliver=(type,id,custom=service)=>type==='TRANSFER'?custom.deliverTransfer(f.creator.id,BigInt(id),delivery):custom.deliverRecovery(f.creator.id,BigInt(id),delivery);
 const receiver=type=>type==='TRANSFER'?f.receiver:recoveryReceiver;
 const receipt=(type,id,dto=received,custom=service)=>type==='TRANSFER'?custom.receiptTransfer(receiver(type).id,BigInt(id),dto):custom.receiptRecovery(receiver(type).id,BigInt(id),dto);
 async function pending(type,extra={}){const a=await asset(extra),draft=await create(type,a),dto=await deliver(type,draft.id);return {a,draft,dto};}
 const rows=id=>f.admin.notification.findMany({where:{referenceId:BigInt(id)},orderBy:{id:'asc'}});
 async function snapshot(a,id){const state=await f.snapshot(a,id);state.notifications=id?await rows(id):await f.admin.notification.findMany({orderBy:{id:'asc'}});return state;}
 return {...f,allocationInput:f.input,allocationReceiver:f.receiver,service,recoveryReceiver,asset,input,create,deliver,delivery,receiver,receipt,pending,rows,snapshot};
}
