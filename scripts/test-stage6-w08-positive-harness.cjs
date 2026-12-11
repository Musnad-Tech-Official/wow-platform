'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runObservedW08}=require('./lib/stage6-w08-positive.cjs');
const uuid=i=>'11111111-1111-4111-8111-'+String(i).padStart(12,'0');
const roles=Object.fromEntries(['owner','nonowner','custA','custB','admViewer','admReviewer'].map(x=>[x,{userId:'user_Test'+x}]));
const fixture={bizA:uuid(1),bizASecond:uuid(2),bizB:uuid(3),publishedOfferId:uuid(4),pendingOfferVersionId:uuid(5),draftOfferVersionId:uuid(6),brA1:uuid(7),brA2:uuid(8)};
const ids={business:uuid(10),offer:uuid(11),version:uuid(12),branch:uuid(13),complaint:uuid(14),ratingA:uuid(15),ratingB:uuid(16),request:uuid(17),reply:uuid(18)};
const project='https://jfqmdnffqwkqevdhmtfi.supabase.co',probeNamespace='123:1',tag='WOW QA lifecycle '+probeNamespace;
const ok=data=>({ok:true,status:200,data});
const err=(status,code)=>({ok:false,status,code,data:{message:'PRIVATE_SENTINEL'}});
const invalid=()=>err(400,'22023'),deny=()=>err(403,'42501');
function model(){
 const calls=[],logs=[],phases=[],files=new Map(),ratings={},updates=[];
 const state={complaint:null,request:false,answered:false};
 const proof=new Uint8Array([37,80,68,70,45]);
 const copy=x=>JSON.parse(JSON.stringify(x));
 const rpcResult=async(a,m,p)=>{
  calls.push([a,m,p]);
  switch(m){
   case 'wow_merchant_list_accessible_businesses':return ok(a==='owner'?[{id:ids.business,name:tag,status:'approved',owner_user_id:roles.owner.userId}]:[]);
   case 'wow_public_get_offer':return ok({id:ids.offer,business_id:ids.business,title:tag});
   case 'wow_admin_get_effective_role':return ok(a==='admViewer'?'viewer':'reviewer');
   case 'wow_customer_get_assessment_offer':return ok({id:ids.offer,offer_version_id:ids.version,branches:p.p_purpose==='rating'?[]:[{id:ids.branch}]});
   case 'wow_get_my_ratings':return ok(ratings[a]?[copy(ratings[a])]:[]);
   case 'wow_rate_offer':{
    if(p.p_conformity==='could_not_verify'&&p.p_experience_stars!==null)return invalid();
    const rid=a==='custA'?ids.ratingA:ids.ratingB;
    ratings[a]={id:rid,offer_id:ids.offer,offer_version_id:ids.version,conformity:p.p_conformity,experience_stars:p.p_experience_stars,moderation_status:ratings[a]?.moderation_status||'normal'};
    return ok(rid);
   }
   case 'wow_admin_moderate_rating':if(a!=='admReviewer')return deny();ratings.custA.moderation_status=p.p_status;return ok(ids.ratingA);
   case 'wow_submit_complaint':
    if(p.p_description.length<15)return invalid();
    if(state.complaint)throw Error('unexpected duplicate create');
    state.complaint={id:ids.complaint,offer_id:ids.offer,offer_version_id:ids.version,branch_id:ids.branch,status:'new',description:p.p_description,private_evidence_keys:[]};
    return ok(ids.complaint);
   case 'wow_get_my_complaints':{
    if(a!=='custA'||!state.complaint)return ok([]);
    const {private_evidence_keys,...safe}=state.complaint;return ok([copy(safe)]);
   }
   case 'wow_merchant_get_complaint':
    if(a!=='owner')return ok(null);
    return ok({id:ids.complaint,is_owner:true,status:state.complaint.status,description:'safe',updates:copy(updates.filter(x=>x.kind==='request_info'||x.kind==='merchant_response'))});
   case 'wow_attach_complaint_evidence':
    if(a!=='custA')return deny();
    if(state.complaint.private_evidence_keys.includes(p.p_storage_key))return ok(false);
    state.complaint.private_evidence_keys.push(p.p_storage_key);return ok(true);
   case 'wow_admin_get_complaint':{
    const complaint=copy(state.complaint);
    if(a==='admViewer'){complaint.private_evidence_count=complaint.private_evidence_keys.length;delete complaint.private_evidence_keys;}
    return ok({complaint,updates:copy(updates)});
   }
   case 'wow_admin_update_complaint':
    if(a!=='admReviewer')return deny();
    if(p.p_status==='waiting'||state.complaint.status==='closed')return invalid();
    state.complaint.status=p.p_status;state.complaint.public_outcome=p.p_public_outcome;
    updates.push({kind:'status',message:p.p_note,visibility:'admin_only'});return ok(ids.complaint);
   case 'wow_admin_request_merchant_response':
    if(state.request&&!state.answered)return invalid();
    state.request=true;state.answered=false;state.complaint.status='waiting';
    updates.push({kind:'request_info',message:p.p_message,visibility:'proprietor_safe'});return ok(ids.request);
   case 'wow_merchant_respond_complaint':
    if(a!=='owner')return deny();
    if(state.complaint.status!=='waiting'||state.answered)return invalid();
    state.answered=true;state.complaint.status='investigating';
    updates.push({kind:'merchant_response',message:p.p_message,visibility:'admin_only',private_evidence_keys:p.p_evidence_keys});return ok(ids.reply);
   default:throw Error('unexpected mocked RPC');
  }
 };
 const response=bytes=>({ok:true,status:200,arrayBuffer:async()=>bytes.slice().buffer});
 const requestStorage=async(actor,path,options)=>{
  const base='/storage/v1/object/',key=path.slice(base.length);
  if(options.bytes){assert.ok(actor==='custA'||actor==='owner');assert.ok(!files.has(key));files.set(key,options.bytes);return response(options.bytes);}
  if(key.startsWith('authenticated/'))return response(files.get(key.slice('authenticated/'.length)));
  if(key.startsWith('sign/')){
   if(actor!=='admReviewer')return {ok:false,status:403,json:async()=>({error:'AccessDenied'})};
   return {ok:true,status:200,json:async()=>({signedURL:'/object/'+key+'?token=PRIVATE_SENTINEL'})};
  }
  throw Error('unexpected mocked storage');
 };
 const download=async url=>response(files.get(url.pathname.replace('/storage/v1/object/sign/','')));
 const args={roles,fixtures:fixture,probeNamespace,project,businessId:ids.business,offerId:ids.offer,versionId:ids.version,branchId:ids.branch,
  rpcResult,requestStorage,download,proof,setPhase:p=>phases.push(p),log:m=>logs.push(m)};
 return {args,calls,logs,phases,files,state,ratings,updates};
}
test('W08 fresh positive model verifies rating idempotency, private evidence, concurrent requests and closure',async()=>{
 const m=model(),r=await runObservedW08(m.args);
 assert.equal(r.passed.length,43);
 assert.equal(new Set(r.passed).size,r.passed.length);
 assert.equal(m.state.complaint.status,'closed');assert.equal(m.files.size,2);
 assert.equal(m.ratings.custA.moderation_status,'normal');assert.equal(m.ratings.custB.experience_stars,null);
 assert.equal(m.updates.filter(u=>u.kind==='merchant_response').length,1);
 assert.ok(m.logs.every(s=>!s.includes('PRIVATE_SENTINEL')&&!s.includes('user_Test')&&!s.includes(ids.complaint)));
});
test('W08 rejects wrong project, reused fixture and duplicated subject before RPC',async()=>{
 for(const change of [{project:'https://example.com'},{businessId:fixture.bizA},{offerId:fixture.publishedOfferId},{roles:{...roles,custB:roles.custA}}]){
  const m=model();await assert.rejects(runObservedW08({...m.args,...change}),{message:'W08: configuration failed'});assert.equal(m.calls.length,0);
 }
});
test('W08 mismatched fresh tag or existing customer activity stops before writes',async()=>{
 for(const mode of ['tag','activity']){
  const m=model();
  if(mode==='activity')m.ratings.custA={id:ids.ratingA,offer_id:ids.offer};
  const rpcResult=async(a,f,p)=>mode==='tag'&&f==='wow_public_get_offer'?ok({id:ids.offer,business_id:ids.business,title:'not fresh'}):m.args.rpcResult(a,f,p);
  await assert.rejects(runObservedW08({...m.args,rpcResult}),mode==='tag'?/fresh-tagged-business-and-offer failed/:/empty-fresh-activity failed/);
  assert.ok(!m.calls.some(([,f])=>f==='wow_rate_offer'||f==='wow_submit_complaint'));assert.equal(m.files.size,0);
 }
});
test('W08 wrong reviewer role prevents all writes',async()=>{
 const m=model(),rpcResult=async(a,f,p)=>a==='admReviewer'&&f==='wow_admin_get_effective_role'?ok('viewer'):m.args.rpcResult(a,f,p);
 await assert.rejects(runObservedW08({...m.args,rpcResult}),/role-admReviewer failed/);assert.ok(!m.calls.some(([,f])=>f==='wow_rate_offer'));
});
test('W08 rejects leaking viewer evidence and suppresses raw response details',async()=>{
 const m=model(),rpcResult=async(a,f,p)=>{
  const r=await m.args.rpcResult(a,f,p);
  if(a==='admViewer'&&f==='wow_admin_get_complaint')r.data.complaint.private_evidence_keys=m.state.complaint.private_evidence_keys;
  return r;
 };
 await assert.rejects(runObservedW08({...m.args,rpcResult}),{message:'W08: viewer-evidence-redacted failed'});
 assert.ok(!m.calls.some(([,f])=>f==='wow_admin_request_merchant_response'));assert.ok(m.logs.every(s=>!s.includes('user_Test')&&!s.includes(ids.complaint)));
});
test('W08 double-success request, double-success response and ambiguous create are never accepted or retried',async()=>{
 for(const target of ['wow_admin_request_merchant_response','wow_merchant_respond_complaint','wow_submit_complaint']){
  const m=model();let actualCreates=0;
  const rpcResult=async(a,f,p)=>{
   const r=await m.args.rpcResult(a,f,p);
   if(target==='wow_submit_complaint'&&f===target&&r.ok){actualCreates++;throw Error('PRIVATE_SENTINEL');}
   if(f===target&&f!=='wow_submit_complaint'&&r.code==='22023'&&
     (f==='wow_admin_request_merchant_response'||p.p_evidence_keys?.length===1))return ok(ids.reply);
   return r;
  };
  await assert.rejects(runObservedW08({...m.args,rpcResult}),target==='wow_submit_complaint'?/new-complaint failed/:target==='wow_admin_request_merchant_response'?/concurrent-request-only-one failed/:/concurrent-reply-only-one failed/);
  if(target==='wow_submit_complaint')assert.equal(actualCreates,1);
  assert.ok(m.logs.every(s=>!s.includes('PRIVATE_SENTINEL')));
 }
});
