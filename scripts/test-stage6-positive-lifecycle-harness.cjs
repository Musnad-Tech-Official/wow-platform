'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runObservedLifecycle,syntheticPdf}=require('./lib/stage6-positive-lifecycle.cjs');
const uuid=i=>'11111111-1111-4111-8111-'+String(i).padStart(12,'0');
const roles=Object.fromEntries(['owner','nonowner','admViewer','admReviewer','custA'].map(k=>[k,{userId:'user_Test'+k}]));
const fixtures={bizA:uuid(1),bizASecond:uuid(2),bizB:uuid(3)};
const project='https://jfqmdnffqwkqevdhmtfi.supabase.co';
const tag='WOW QA lifecycle 123:1';
const ok=data=>({ok:true,status:200,data}),err=(status,code)=>({ok:false,status,code,data:{message:'PRIVATE_SENTINEL'}});
const ids={business:uuid(4),cat:uuid(5),branch:uuid(6),verification:uuid(7),submission:uuid(8),revision:uuid(9),offer:uuid(10),version:uuid(11),media:uuid(12),trial:uuid(13)};
function model(){
 const calls=[],logs=[],phases=[],files=new Map(),state={business:null,docs:[],verification:null,logo:null,offer:null,version:null,media:null,proof:null,approved:false,trial:false,paused:false};
 const row=(id,name,owner,status='approved')=>({id,name,owner_user_id:roles[owner].userId,status});
 const rpcResult=async(a,m,p)=>{
  calls.push([a,m,p]);
  switch(m){
   case 'wow_admin_get_effective_role': return ok(a==='admViewer'?'viewer':'reviewer');
   case 'wow_merchant_list_accessible_businesses':return ok(a==='owner'?[row(fixtures.bizA,'QA A','owner'),row(fixtures.bizASecond,'QA A second','owner','draft'),...(state.business?[state.business]:[])]:[row(fixtures.bizB,'QA B','nonowner','draft')]);
   case 'wow_get_offer_eligible_categories':return ok([{id:ids.cat}]);
   case 'wow_create_business_with_category':state.business={...row(ids.business,p.p_name,'owner','draft'),requested_category_id:p.p_requested_category_id};return ok(ids.business);
   case 'wow_public_get_business':return ok(state.trial&&!state.paused?{id:ids.business,logo_url:state.logo,branches:[{id:ids.branch}]}:null);
   case 'wow_create_branch':return ok(ids.branch);
   case 'wow_save_business_representative_draft':return ok(true);
   case 'wow_save_business_verification_draft_evidence':state.docs=p.p_documents;return ok(true);
   case 'wow_get_business_verification_draft_evidence':return ok(state.docs);
   case 'wow_submit_business_verification':
    if(a!=='owner')return err(403,'42501');
    if(!p.p_evidence_refs.every(k=>files.has('wow-verification-evidence/'+k)))return err(400,'22023');
    state.verification={id:ids.verification,business_id:ids.business,branch_id:ids.branch,request_type:'initial',status:'submitted',evidence_refs:p.p_evidence_refs,submission_history:[{id:ids.submission,evidence_refs:p.p_evidence_refs}]};state.business.status='pending_review';return ok(ids.verification);
   case 'wow_admin_get_business_verification':
    return ok(a==='admViewer'?{id:ids.verification,evidence_refs:[],evidence_count:1}:state.verification);
   case 'wow_admin_decide_business_verification_checked':
    if(a==='admViewer')return err(403,'42501');
    if(p.p_expected_submission_id!==ids.submission)return err(409,'PT409');
    state.business.status='approved';return ok(ids.verification);
   case 'wow_admin_set_business_categories':return ok(ids.business);
   case 'wow_submit_profile_revision':state.logo=p.p_patch.logo_url;return ok(ids.revision);
   case 'wow_admin_decide_profile_revision':return ok(ids.revision);
   case 'wow_activate_business_trial':
    if(!state.approved)return err(400,'22023');state.trial=true;return ok(ids.trial);
   case 'wow_create_offer_once':state.offer=ids.offer;return ok(ids.offer);
   case 'wow_save_offer_draft':state.version=ids.version;return ok(ids.version);
   case 'wow_submit_offer':return state.proof?ok(ids.version):err(400,'22023');
   case 'wow_attach_offer_media':state.media=p.p_storage_key;return ok(ids.media);
   case 'wow_save_offer_evidence_draft':state.proof=p.p_documents[0].storageKey;return ok(true);
   case 'wow_admin_decide_offer':state.approved=true;return ok(ids.version);
   case 'wow_public_get_offer':return ok(state.trial&&!state.paused?{id:ids.offer,title:tag,final_price:100}:null);
   case 'wow_public_get_offer_media':return ok(state.trial&&!state.paused?[{key:state.media,is_cover:true}]:[]);
   case 'wow_get_business_billing':return ok({has_publication_entitlement:true,subscriptions:[{id:ids.trial,kind:'trial',status:'active',starts_at:'2026-12-08T00:00:00Z',ends_at:'2027-01-07T00:00:00Z'}]});
   case 'wow_set_business_pause':assert.equal(p.p_business_id,ids.business);state.paused=true;return ok(true);
   default:throw Error('unexpected method');
  }
 };
 const response=bytes=>({ok:true,status:200,arrayBuffer:async()=>bytes});
 const requestStorage=async(a,path,o)=>{
  const key=path.replace('/storage/v1/object/','');
  if(o.bytes){assert.equal(a,'owner');assert.equal(files.has(key),false);files.set(key,o.bytes);return response(o.bytes);}
  if(key.startsWith('authenticated/'))return response(files.get(key.slice(14)));
  if(key.startsWith('sign/')){
   if(a==='custA')return {ok:false,status:403,json:async()=>({error:'AccessDenied'})};
   return {ok:true,status:200,json:async()=>({signedURL:'/object/'+key+'?token=PRIVATE_SENTINEL'})};
  }
  throw Error('unknown storage operation');
 };
 const download=async(url)=>response(files.get(url.pathname.replace('/storage/v1/object/sign/','')));
 return {calls,files,logs,phases,state,rpcResult,requestStorage,args:{roles,fixtures,project,probeNamespace:'123:1',rpcResult,requestStorage,download,setPhase:s=>phases.push(s),log:s=>logs.push(s)}};
}
test('complete positive model: all checks, four files, one new business, paused',async()=>{
 const m=model(),r=await runObservedLifecycle(m.args);
 assert.deepEqual([...r.passed].sort(),["approved-business","approved-still-hidden-without-offer","attachment-idempotency","category-assigned","customer-private-proof-denied","draft-media-hidden","draft-public-hidden","evidence-roundtrip","evidence-save","exact-owner-scope","exact-trial-30-days","existing-eligible-category","foreign-submit-denied","fresh-business-evidence-upload","fresh-business-image","fresh-offer-image","fresh-offer-proof","initial-approved","initial-submitted","missing-evidence-denied","new-business-draft","no-trial-no-publication","offer-approved","offer-idempotency","offer-proof-saved","offer-submitted","owner-pause","paused-business-hidden","post-role-admReviewer","post-role-admViewer","primary-created","profile-image-approved","public-business-logo","public-offer","public-offer-media","public-signed-media-download","reference-price-proof-required","representative-save","reviewer-downloads-actual-proof","reviewer-exact-evidence","reviewer-logo-download","reviewer-offer-image-download","reviewer-offer-proof-download","role-admReviewer","role-admViewer","stale-review-denied","trial-before-offer-denied","trial-idempotency","viewer-approval-denied","viewer-evidence-redacted"]);
 assert.equal(new Set(r.passed).size,r.passed.length);
 assert.equal(m.files.size,4);assert.equal(m.state.paused,true);
 assert.equal(m.calls.filter(([,f])=>f==='wow_create_business_with_category').length,1);
 assert.equal(m.calls.filter(([,f])=>f==='wow_set_business_pause').length,1);
 assert.ok(m.logs.every(x=>!x.includes('PRIVATE_SENTINEL')&&!x.includes('user_Test')&&!x.includes(ids.business)));
});
test('invalid scope stops before all calls',async()=>{
 const m=model();await assert.rejects(runObservedLifecycle({...m.args,project:'https://example.com'}),/configuration failed/);assert.equal(m.calls.length,0);
});
test('wrong reviewer role stops before writes',async()=>{
 const m=model(),rpcResult=async(a,f,p)=>f==='wow_admin_get_effective_role'&&a==='admReviewer'?ok('viewer'):m.rpcResult(a,f,p);
 await assert.rejects(runObservedLifecycle({...m.args,rpcResult}),/role-window failed/);assert.ok(!m.state.business);
});
test('same attempt already exists stops before duplicate business creation',async()=>{
 const m=model();m.state.business={id:ids.business,name:tag,owner_user_id:roles.owner.userId};
 await assert.rejects(runObservedLifecycle(m.args),/owner-scope failed/);assert.ok(!m.calls.some(([,f])=>f==='wow_create_business_with_category'));
});
test('ambiguous creation is not retried and does not pause unverified ID',async()=>{
 const m=model(),rpcResult=async(a,f,p)=>{const r=await m.rpcResult(a,f,p);if(f==='wow_create_business_with_category')throw Error('PRIVATE_SENTINEL');return r;};
 await assert.rejects(runObservedLifecycle({...m.args,rpcResult}),/new-business failed/);assert.equal(m.calls.filter(([,f])=>f==='wow_create_business_with_category').length,1);assert.equal(m.state.paused,false);assert.ok(m.logs.every(x=>!x.includes('PRIVATE_SENTINEL')));
});
test('failed file upload pauses only the verified new business',async()=>{
 const m=model();await assert.rejects(runObservedLifecycle({...m.args,requestStorage:async()=>({ok:false,status:500})}),/initial-upload failed/);assert.equal(m.state.paused,true);
});
test('incorrect stale approval result fails closed and pauses',async()=>{
 const m=model(),rpcResult=async(a,f,p)=>f==='wow_admin_decide_business_verification_checked'&&a==='admReviewer'&&p.p_expected_submission_id!==ids.submission?ok(ids.verification):m.rpcResult(a,f,p);
 await assert.rejects(runObservedLifecycle({...m.args,rpcResult}),/initial-review failed/);assert.equal(m.state.paused,true);assert.equal(m.files.size,1);
});
test('private evidence leak aborts and pauses before trial',async()=>{
 const m=model(),requestStorage=async(a,p,o)=>a==='custA'?{ok:true,status:200}:m.requestStorage(a,p,o);
 await assert.rejects(runObservedLifecycle({...m.args,requestStorage}),/offer-review failed/);assert.equal(m.state.trial,false);assert.equal(m.state.paused,true);
});
test('failure-path pause refusal is reported, not swallowed',async()=>{
 const m=model(),rpcResult=async(a,f,p)=>f==='wow_set_business_pause'?err(403,'42501'):m.rpcResult(a,f,p);
 await assert.rejects(runObservedLifecycle({...m.args,rpcResult,requestStorage:async()=>({ok:false,status:500})}),/cleanup pause failed/);
 assert.equal(m.state.paused,false);
});
test('synthetic proof is marked, one page, valid xref position',()=>{
 const pdf=syntheticPdf().toString('ascii'),offset=Number(pdf.match(/startxref\n(\d+)/)[1]);
 assert.ok(pdf.startsWith('%PDF-1.4'));assert.ok(pdf.includes('/Count 1'));assert.ok(pdf.includes('WOW QA ONLY'));assert.equal(pdf.slice(offset,offset+4),'xref');
});

for(const [status,code] of [[409,'40001'],[400,'PT409']]){
 test('stale response requires explicit PT409/HTTP 409; rejects '+status+'/'+code,async()=>{
  const m=model(),rpcResult=async(a,f,p)=>f==='wow_admin_decide_business_verification_checked'&&a==='admReviewer'&&p.p_expected_submission_id!==ids.submission?err(status,code):m.rpcResult(a,f,p);
  await assert.rejects(runObservedLifecycle({...m.args,rpcResult}),/initial-review failed/);assert.equal(m.state.paused,true);assert.equal(m.state.trial,false);
 });
}


test('W08 extension requires a distinct second customer before lifecycle creates any fixture',async()=>{
 const m=model();await assert.rejects(runObservedLifecycle({...m.args,extension:'w08'}),/configuration failed/);
 assert.equal(m.calls.length,0);
});
test('unknown lifecycle extension fails closed',async()=>{
 const m=model();await assert.rejects(runObservedLifecycle({...m.args,extension:'unknown'}),/configuration failed/);
 assert.equal(m.calls.length,0);
});
test('W08 extension failure still pauses exact fresh lifecycle business',async()=>{
 const m=model(),extraRoles={...roles,custB:{userId:'user_TestcustB'}};
 // Existing lifecycle model lacks the W08-specific fresh business_id public projection.
 await assert.rejects(runObservedLifecycle({...m.args,roles:extraRoles,extension:'w08'}),/fresh-tagged-business-and-offer failed/);
 assert.equal(m.state.paused,true);
 assert.equal(m.calls.filter(([,f])=>f==='wow_set_business_pause').length,1);
 assert.ok(!m.calls.some(([,f])=>f==='wow_rate_offer'));
});
require('./test-stage6-w08-positive-harness.cjs');
