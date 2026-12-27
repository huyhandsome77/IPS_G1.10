// Synchronize only the Work/Result sections; historical API sections stay intact.
import '../tests/allocation/register.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const require=createRequire(import.meta.url),yaml=require('js-yaml'),{z}=require('zod');
const inputs=require('../src/modules/maintenance/maintenance-work.schema.ts');
const ref=name=>({$ref:'#/components/schemas/'+name}),id=()=>ref('NotificationId');
const str=(max)=>({type:'string',...(max?{minLength:1,maxLength:max}:{})});
const nullable=s=>({anyOf:[s,{type:'null'}]}),instant=()=>({type:'string',format:'date-time'});
const array=(items)=>({type:'array',items});
const object=(properties,required=Object.keys(properties))=>({type:'object',additionalProperties:false,required,properties});
const page=()=>object({page:{type:'integer',minimum:1},limit:{type:'integer',minimum:1,maximum:100},total:{type:'integer',minimum:0},totalPages:{type:'integer',minimum:0}});
const envelope=data=>object({success:{const:true},message:str(),data},['success','data']);
const list=data=>object({success:{const:true},data:array(data),pagination:page()});
const protectedHeaders=status=>({'Cache-Control':{schema:{type:'string',const:'private, no-store'}},Pragma:{schema:{type:'string',const:'no-cache'}},
 Vary:{schema:{type:'string'},description:'Chứa Authorization.'},'X-Content-Type-Options':{schema:{type:'string',const:'nosniff'}},
 ...(Number(status)===401?{'WWW-Authenticate':{schema:{type:'string',const:'Bearer'}}}:{})});
export const workResultOperations=[
 ['get','/inspections','listMaintenanceInspections','Danh sách kiểm tra','maintenance.work.read','InspectionListQuery','MaintenanceInspectionListResponse'],
 ['post','/inspections','createMaintenanceInspection','Ghi nhận kiểm tra','maintenance.inspection.create','InspectionInput','MaintenanceInspectionResponse'],
 ['get','/inspections/{id}','getMaintenanceInspection','Chi tiết kiểm tra','maintenance.work.read',null,'MaintenanceInspectionResponse'],
 ['get','/works','listMaintenanceWorks','Danh sách công việc','maintenance.work.read','WorkListQuery','MaintenanceWorkListResponse'],
 ['post','/works','createMaintenanceConditionWork','Tạo công việc theo tình trạng','maintenance.work.create','ConditionWorkInput','MaintenanceWorkResponse'],
 ['get','/works/{id}','getMaintenanceWork','Chi tiết công việc','maintenance.work.read','WorkDetailQuery','MaintenanceWorkDetailResponse'],
 ['patch','/works/{id}/assignment','assignMaintenanceWork','Phân công hoặc đổi người','maintenance.work.assign','AssignWorkInput','MaintenanceWorkResponse'],
 ['post','/works/{id}/cancel','cancelMaintenanceWork','Hủy công việc chưa bắt đầu','maintenance.work.cancel','CancelWorkInput','MaintenanceWorkResponse'],
 ['post','/periods/{id}/replacement-work','replaceMaintenanceWork','Tạo công việc thay thế cho kỳ','maintenance.work.replace','ReplacementInput','MaintenanceWorkResponse'],
 ['post','/periods/{id}/replacement','replaceMaintenanceWorkByPeriod','Tạo việc thay thế','maintenance.work.replace','ReplacementInput','MaintenanceWorkResponse'],
 ['post','/works/{id}/start','startMaintenanceWork','Bắt đầu công việc','maintenance.work.execute','StartWorkInput','MaintenanceWorkResponse'],
 ['post','/works/{id}/continue','continueMaintenanceWork','Tiếp tục công việc','maintenance.work.execute','ContinueWorkInput','MaintenanceWorkResponse'],
 ['post','/works/{id}/results','recordMaintenanceResult','Ghi nhận kết quả','maintenance.result.create','ResultInput','MaintenanceResultResponse'],
 ['get','/works/{id}/results','listMaintenanceWorkHistory','Lịch sử kết quả của công việc','maintenance.work.read','WorkResultHistoryQuery','MaintenanceResultHistoryResponse'],
 ['get','/results','listMaintenanceResults','Lịch sử kết quả','maintenance.work.read','ResultListQuery','MaintenanceResultListResponse'],
 ['get','/results/{id}','getMaintenanceResult','Chi tiết kết quả bảo trì','maintenance.work.read',null,'MaintenanceResultDetailResponse'],
 ['get','/assets/{id}/history','listMaintenanceAssetHistory','Lịch sử bảo trì tài sản','maintenance.work.read','AssetResultHistoryQuery','MaintenanceResultHistoryResponse'],
];
const checklist=[{key:'inspect',label:'Kiểm tra thiết bị',required:true,measurementRequired:true}];
export const workResultExamples={
 InspectionInput:{assetId:'93',observedAt:'2026-12-25T09:00:00+07:00',observation:'Kiểm tra định kỳ.',measurements:[{key:'voltage',value:12.5}],finding:'MAINTENANCE_NEEDED',requestKey:'inspection-example-01'},
 ConditionWorkInput:{inspectionId:'1',dueDate:'2026-12-30',checklist,reason:'Cần thực hiện bảo trì.',requestKey:'condition-work-example-01'},
 AssignWorkInput:{assignedTo:'13',expectedWorkVersion:'1',reason:'Phân công người thực hiện.'},
 CancelWorkInput:{expectedWorkVersion:'2',reason:'Chưa bắt đầu; cần bố trí lại.'},
 ReplacementInput:{cancelledWorkId:'1',expectedWorkVersion:'3',reason:'Thay công việc đã hủy.',requestKey:'replacement-example-01'},
 StartWorkInput:{expectedWorkVersion:'2'},ContinueWorkInput:{expectedWorkVersion:'3',recheckEvidence:'Đã kiểm tra lại sau sửa chữa.'},
 ResultInput:{expectedWorkVersion:'3',performedAt:'2026-12-25T10:00:00+07:00',content:'Đã thực hiện các hạng mục.',items:[{key:'inspect',completed:true,measurement:12.5}],outcome:'PASSED',conditionAfter:'UNKNOWN',updateAssetCondition:false,resolutions:[]},
};
function inputSchema(name){
 const schema=z.toJSONSchema(inputs[name],{io:'input',unrepresentable:'any'});delete schema.$schema;
 function fix(x){if(!x||typeof x!=='object')return;for(const [key,value]of Object.entries(x.properties??{})){
  if(/Id$/.test(key)||key==='expectedWorkVersion'||key==='assignedTo')x.properties[key]=id();
  else if(['dueDate','from','to'].includes(key))x.properties[key]={type:'string',format:'date'};
  else if(key==='requestKey')x.properties[key]={type:'string',minLength:1,maxLength:128,pattern:'^[A-Za-z0-9][A-Za-z0-9_.:-]*(?![\\s\\S])'};
  else fix(value);
 }if(x.items)fix(x.items);
 for(const child of [...(x.oneOf??[]),...(x.anyOf??[])])fix(child);
 }
 fix(schema);
 if(name==='ConditionWorkInput') schema.properties.checklist.items.properties.label.pattern=inputs.workTextPattern.source;
 if(name==='ResultInput'){
  const technical=(schema.oneOf??schema.anyOf).find(branch=>branch.properties.outcome.enum?.includes('PASSED'));
  technical.allOf=[
   {if:{properties:{outcome:{const:'FOLLOW_UP'}}},then:{required:['outstanding']}},
   {if:{properties:{outcome:{const:'PASSED'}}},then:{not:{anyOf:[{required:['outstanding']},{required:['defectDescription']}]}}},
   {if:{properties:{updateAssetCondition:{const:true}},required:['updateAssetCondition']},then:{required:['conditionEvidence']}},
  ];
  technical.properties.resolutions.items.allOf=[{if:{properties:{disposition:{const:'PARTIAL'}}},then:{required:['remaining']},else:{not:{required:['remaining']}}}];
  schema.description='Result mới cần đồng thời work.execute và result.create, đúng assignee và scope. REPAIR_REQUIRED chỉ lưu phát hiện và audit dừng kỹ thuật. PASSED/FOLLOW_UP vẫn kiểm checklist, tồn tại và Repair.';
 }
 return schema;
}
export function buildWorkResultContract(){
 const schemas={};for(const name of Object.keys(workResultExamples))schemas['Maintenance'+name]=inputSchema(name);
 const scalar={anyOf:[str(2000),{type:'number'},{type:'boolean'}]};
 const inspection=object({id:id(),assetId:id(),observedAt:instant(),observation:str(),measurements:nullable(array(object({key:str(),value:scalar,note:str()},['key','value']))),finding:{enum:['MAINTENANCE_NEEDED','REPAIR_NEEDED','NO_ACTION']},createdBy:id(),createdAt:instant(),repairHandoffStatus:{enum:['UNAVAILABLE',null]}});
 const work=object({id:id(),assetId:id(),workCode:str(),source:{enum:['PERIODIC','CONDITION']},periodId:nullable(id()),inspectionId:nullable(id()),dueDate:{type:'string',format:'date'},checklist:array(ref('MaintenanceChecklistItem')),status:{enum:['UNASSIGNED','ASSIGNED','IN_PROGRESS','COMPLETED','CANCELLED']},version:id(),assignedTo:nullable(id()),assignedBy:nullable(id()),assignedAt:nullable(instant()),startedAt:nullable(instant()),completedAt:nullable(instant()),cancelledBy:nullable(id()),cancelledAt:nullable(instant()),cancelReason:nullable(str()),createdBy:nullable(id()),createdAt:instant(),updatedAt:instant()});
 const audit=object({id:id(),action:str(),actorId:nullable(id()),beforeData:{},afterData:{},reason:nullable(str()),createdAt:instant()});
 const workWithAsset=object({...work.properties,asset:nullable(ref('MaintenanceAssetProjection'))});
 const detail=object({...workWithAsset.properties,repairStatus:{enum:['UNKNOWN','OPEN','CLEAR']},blockReasons:array(str()),audit:object({data:array(audit),pagination:page()})});
 const resolution=object({sourceResultId:id(),disposition:{enum:['PARTIAL','RESOLVED']},evidence:str(),remaining:nullable(str()),createdAt:instant()});
 const item=object({key:str(),completed:{type:'boolean'},finding:str(),measurement:scalar,note:str()},['key','completed']);
 const result=object({id:id(),workId:id(),resultCode:str(),performedBy:id(),performedAt:instant(),createdAt:instant(),content:str(),items:array(item),checklistSnapshot:array(ref('MaintenanceChecklistItem')),outcome:{enum:['PASSED','FOLLOW_UP','REPAIR_REQUIRED']},conditionAfter:{enum:['UNKNOWN','GOOD','DEGRADED','BROKEN']},conditionEvidence:nullable(str()),outstanding:nullable(str()),defectDescription:nullable(str()),resolvedByResultId:nullable(id()),resolves:array(resolution)});
 result.properties.repairHandoffStatus={const:'UNAVAILABLE'};
 const historyResult=object({...result.properties,assetId:id(),periodId:nullable(id()),source:work.properties.source,
  workCode:str(),periodCode:nullable(str()),performedByName:str()});
 const mutationResult=object({...result.properties,work:object({id:id(),status:work.properties.status,version:id()}),period:nullable(object({id:id(),status:{enum:['OPEN','COMPLETED','NOT_APPLICABLE']}}))});
 for(const variant of [historyResult,mutationResult])
  variant.required=variant.required.filter(key=>key!=='repairHandoffStatus');
 Object.assign(schemas,{MaintenanceInspection:inspection,MaintenanceWork:work,MaintenanceWorkDetail:detail,MaintenanceResult:result,
  MaintenanceInspectionResponse:envelope(ref('MaintenanceInspection')),MaintenanceInspectionListResponse:list(ref('MaintenanceInspection')),
  MaintenanceWorkResponse:envelope(ref('MaintenanceWork')),MaintenanceWorkListResponse:list(workWithAsset),MaintenanceWorkDetailResponse:envelope(ref('MaintenanceWorkDetail')),
  MaintenanceResultResponse:envelope(mutationResult),MaintenanceResultListResponse:list(ref('MaintenanceResult')),
  MaintenanceResultDetailResponse:envelope(historyResult),MaintenanceResultHistoryResponse:list(historyResult)});
 const paths={};
 for(const [method,path,operationId,summary,permission,input,responseName]of workResultOperations){
  const parameters=[];if(path.includes('{id}'))parameters.push({in:'path',name:'id',required:true,schema:id()});
  if(method==='get'&&input){const q=inputSchema(input);for(const [name,schema]of Object.entries(q.properties)){
   if(['page','limit','auditPage','auditLimit'].includes(name))parameters.push({in:'query',name,required:false,schema:{type:'integer',minimum:1,maximum:/Limit$|^limit$/.test(name)?100:100000,default:/Limit$|^limit$/.test(name)?20:1}});
   else parameters.push({in:'query',name,required:false,schema});
  }}
  if(input==='ResultInput')parameters.push({in:'header',name:'Idempotency-Key',required:true,schema:inputSchema('InspectionInput').properties.requestKey});
  const created=['createMaintenanceInspection','createMaintenanceConditionWork','replaceMaintenanceWork','replaceMaintenanceWorkByPeriod','recordMaintenanceResult'].includes(operationId);
  const responses={};for(const status of (created?[200,201]:[200]))responses[status]={description:status===201?'Đã tạo.':created?'Replay của yêu cầu đã lưu.':'Thành công.',content:{'application/json':{schema:ref(responseName)}}};
  for(const status of [400,401,403,404,409,413,415,500,503])responses[status]={description:({400:'Input hoặc query không hợp lệ.',401:'Thiếu hoặc sai Bearer token.',403:'Thiếu quyền hoặc không đúng assignee.',404:'Không tìm thấy hoặc ngoài scope/visibility.',409:'Version, trạng thái, idempotency hoặc tồn tại xung đột.',413:'Body vượt 256 KiB.',415:'Content-Type không được hỗ trợ.',500:'Lỗi nội bộ; transaction rollback.',503:'Dịch vụ, runtime hoặc database chưa sẵn sàng.'})[status],content:{'application/json':{schema:ref('MaintenanceError')}}};
  for(const [status,response]of Object.entries(responses))response.headers=protectedHeaders(status);
  const op={tags:['Maintenance'],summary,operationId,security:[{SupabaseBearer:[]}],'x-required-permission':permission,parameters,responses,
   description:'Bearer bắt buộc; permission/scope hiện tại, không ADMIN bypass. Response private,no-store. ID/version là BIGINT string.'};
  if(method!=='get'&&input)op.requestBody={required:true,'x-max-bytes':262144,content:{'application/json':{schema:ref('Maintenance'+input),example:workResultExamples[input]}}};
  if(input==='StartWorkInput'||input==='ContinueWorkInput'){
   op['x-production-repair-status']='BLOCKED_FR07';
   op.description+=' Chỉ NVKT được giao thực hiện. Sau kiểm tra quyền, input, version và trạng thái, nguồn Repair chưa xác minh trả 503 REPAIR_STATUS_UNAVAILABLE. recheckEvidence hiện là ghi chú, chưa xác minh thông tin theo phiếu sửa chữa.';
   responses[409].description+=' REPAIR_OPEN khi có phiếu mở. REPAIR_RECHECK_REQUIRED khi cần bằng chứng có xác minh. UNRESOLVED_REPAIR_FINDING khi Work còn phát hiện chưa giải quyết.';
   responses[503].description+=' REPAIR_STATUS_UNAVAILABLE khi trạng thái sửa chữa chưa xác minh được.';
  }
  if(input==='ResultInput'){
   op['x-production-repair-status']='BLOCKED_FR07';
   op['x-required-permissions-all']=['maintenance.work.execute','maintenance.result.create'];
   op['x-conditional-permission']='maintenance.condition.update khi updateAssetCondition=true';
   op.description+=' Ghi mới cần cả work.execute và result.create, cùng đúng assignee. Replay đúng key/payload cần result.create còn trong phạm vi, đúng assignee và condition.update nếu payload yêu cầu. Replay trả dữ liệu đã lưu và trạng thái Work/Period hiện tại, không ghi thêm.';
   responses[201].description='Ghi kết quả mới. Trên stage 15, REPAIR_REQUIRED lưu phát hiện và audit dừng kỹ thuật, trả repairHandoffStatus=UNAVAILABLE, giữ Work IN_PROGRESS và trạng thái Period. Kết quả kỹ thuật cần nguồn FR-07 được xác minh.';
   responses[503].description+=' PASSED/FOLLOW_UP có thể trả REPAIR_STATUS_UNAVAILABLE. REPAIR_REQUIRED cần migration stage 15.';
  }
  if(operationId==='createMaintenanceInspection')
   op.description+=' Finding REPAIR_NEEDED lưu Inspection nguồn và trả repairHandoffStatus=UNAVAILABLE khi chưa có handoff.';
  if(input==='ResultListQuery')op.description+=' Bắt buộc workId hoặc assetId.';
  if(input==='WorkListQuery')
   op.description+=' q tìm theo mã công việc hoặc mã/tên tài sản. Lọc theo thông tin hồ sơ tài sản cần Data Scope asset.read độc lập.';
  if(input==='WorkResultHistoryQuery'||input==='AssetResultHistoryQuery')
   op.description+=' q tìm theo mã công việc, mã kết quả hoặc mã/tên tài sản. Lọc theo thông tin hồ sơ tài sản cần Data Scope asset.read độc lập.';
  if(operationId==='replaceMaintenanceWorkByPeriod')
   op.description+=' Dùng cùng body và idempotency với /periods/{id}/replacement-work.';
  (paths['/api/maintenance'+path]??={})[method]=op;
 }
 return {schemas,paths};
}
function block(name,value,indent){const marker=' '.repeat(indent)+'# '+name;const dump=yaml.dump(value,{noRefs:true,lineWidth:120,sortKeys:false}).trimEnd().split('\n').map(line=>' '.repeat(indent)+line).join('\n');return marker+' BEGIN\n'+dump+'\n'+marker+' END\n';}
export function synchronizeWorkResultOpenApi(check=false){
 const file='docs/api/openapi.yaml',before=readFileSync(file,'utf8'),{paths,schemas}=buildWorkResultContract();let after=before;
 for(const [name,value,indent,anchor]of [['MAINTENANCE WORK RESULT PATHS',paths,2,'components:'],['MAINTENANCE WORK RESULT SCHEMAS',schemas,4,'  examples:']]){
  const start=' '.repeat(indent)+'# '+name+' BEGIN',end=' '.repeat(indent)+'# '+name+' END';const a=after.indexOf(start),b=after.indexOf(end);
  const generated=block(name,value,indent);
  if(a>=0&&b>=a)after=after.slice(0,a)+generated+after.slice(b+end.length).replace(/^\r?\n/,'');
  else{const index=after.indexOf('\n'+anchor);if(index<0)throw Error('OpenAPI insertion anchor missing: '+anchor);after=after.slice(0,index+1)+generated+after.slice(index+1);}
 }
 const audit=/MaintenanceAudit:\r?\n[\s\S]*?(?=\r?\n    [A-Za-z][A-Za-z0-9]*:)/;
 after=after.replace(audit,section=>section.includes('            - RESULT')?section:section.replace(/(            - PAUSE\r?\n)/,'$1            - INSPECTION\n            - RESULT\n'));
 after=after.replace(/(  - name: Maintenance\r?\n    x-displayName: [^\r\n]+\r?\n    description: )[^\r\n]+/,
  (_, prefix)=>`${prefix}${11+workResultOperations.length} operations Maintenance. Stage 15 hỗ trợ lưu riêng REPAIR_REQUIRED. Thực thi kỹ thuật và chuyển sửa chữa chờ FR-07.`);
 if(check&&before!==after)throw Error('Work/Result OpenAPI is out of sync.');
 if(!check&&before!==after)writeFileSync(file,after);
 return {operations:workResultOperations.length,mode:check?'check':'write'};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(synchronizeWorkResultOpenApi(process.argv.includes('--check'))));
