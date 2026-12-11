'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runObservedTeam}=require('./lib/stage6-team-positive.cjs');
const uuid=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const roles=Object.fromEntries(['owner','nonowner','empRevoked'].map(k=>[k,{userId:'user_Test'+k}]));
const fixtures={bizA:uuid(1),bizASecond:uuid(2),bizB:uuid(3),brA1:uuid(4),publishedOfferId:uuid(5)};
const businessId=uuid(6),branchId=uuid(7),offerId=uuid(8),categoryId=uuid(9),memberId=uuid(10),versionId=uuid(11);
const project='https://jfqmdnffqwkqevdhmtfi.supabase.co',probeNamespace='123:1',tag='WOW QA lifecycle '+probeNamespace;
const ok=data=>({ok:true,status:200,data}),err=(status,code)=>({ok:false,status,code,data:{message:'PRIVATE_SENTINEL'}});
const denied=()=>err(403,'42501'),invalid=()=>err(400,'22023');
function model(){
 const calls=[],logs=[],phases=[],drafts=new Set();
 const state={member:null,saves:0};
 const owner={id:uuid(12),user_id:roles.owner.userId,role:'owner',status:'active'};
 const copy=x=>JSON.parse(JSON.stringify(x));
 const rpcResult=async(a,m,p)=>{
  calls.push([a,m,p]);
  const permitted=k=>state.member?.status==='active'&&state.member[k]===true;
  const biz={id:businessId,name:tag,status:'approved',owner_user_id:roles.owner.userId};
  switch(m){
   case 'wow_merchant_list_accessible_businesses':return ok(a==='owner'?[biz]:a==='empRevoked'&&(permitted('can_monitor')||permitted('can_draft'))?[{...biz,owner_user_id:''}]:[]);
   case 'wow_public_get_business':return ok({id:businessId,branches:[{id:branchId}]});
   case 'wow_public_get_offer':return ok({id:offerId,business_id:businessId,title:tag});
   case 'wow_list_business_team':return a==='owner'?ok([owner,...(state.member?[copy(state.member)]:[])]):denied();
   case 'wow_get_business_billing':return denied();
   case 'wow_set_employee_access':
    if(a!=='owner'||p.p_branch_ids?.some(x=>x!==branchId))return denied();
    assert.equal(p.p_business_id,businessId);assert.equal(p.p_user_id,roles.empRevoked.userId);
    if(p.p_action==='grant'&&state.member?.status==='active'||p.p_action!=='grant'&&state.member?.status!=='active')return invalid();
    state.member={id:memberId,user_id:p.p_user_id,role:'employee',status:p.p_action==='revoke'?'revoked':'active',
      ...(p.p_action==='revoke'?{can_draft:false,can_monitor:false,can_pause:false,can_submit:false}:p.p_permissions),
      branch_ids:p.p_branch_ids??[]};return ok(memberId);
   case 'wow_create_offer_once':
    if(a!=='empRevoked'||!permitted('can_draft'))return denied();
    drafts.add(p.p_request_id);return ok(p.p_request_id);
   case 'wow_save_offer_draft':
    if(!permitted('can_draft')||p.p_payload.branches.some(x=>x!==branchId))return denied();
    assert.ok(drafts.has(p.p_offer_id));state.saves++;return ok(versionId);
   case 'wow_submit_offer':case 'wow_set_offer_availability':return denied();
   default:throw Error('unexpected RPC');
  }
 };
 return {calls,logs,phases,drafts,state,rpcResult,args:{project,roles,fixtures,probeNamespace,businessId,branchId,offerId,categoryId,rpcResult,setPhase:x=>phases.push(x),log:x=>logs.push(x)}};
}
test('Team signed-scope model: grant, create/save, monitor, zero permissions and revoke exact new member',async()=>{
 const m=model(),r=await runObservedTeam(m.args);
 assert.equal(r.passed.length,29);
 assert.equal(new Set(r.passed).size,r.passed.length);
 assert.equal(m.state.member.status,'revoked');assert.deepEqual(m.state.member.branch_ids,[]);
 assert.equal(m.state.member.can_draft,false);assert.equal(m.drafts.size,1);assert.equal(m.state.saves,2);
 assert.ok(m.logs.every(x=>!x.includes('user_Test')&&!x.includes('PRIVATE_SENTINEL')&&!x.includes(memberId)));
});
test('Team rejects non-Development project, reused business/branch and duplicate identity before RPC',async()=>{
 for(const override of [{project:'https://example.com'},{businessId:fixtures.bizA},{branchId:fixtures.brA1},{roles:{...roles,empRevoked:roles.owner}}]){
  const m=model();await assert.rejects(runObservedTeam({...m.args,...override}),{message:'Team: configuration failed'});assert.equal(m.calls.length,0);
 }
});
test('Team rejects unexpected existing member before any grant or draft mutation',async()=>{
 const m=model();m.state.member={id:memberId,user_id:roles.empRevoked.userId,role:'employee',status:'active',can_draft:true};
 await assert.rejects(runObservedTeam(m.args),{message:'Team: fresh-team-empty failed'});
 assert.ok(!m.calls.some(([,f])=>f==='wow_set_employee_access'||f==='wow_create_offer_once'));
});
test('Team reconciles an ambiguous committed grant and revokes only the new exact member',async()=>{
 const m=model();let n=0;
 const rpcResult=async(a,f,p)=>{
  const r=await m.rpcResult(a,f,p);
  if(f==='wow_set_employee_access'&&a==='owner'&&p.p_action==='grant'&&r.ok){n++;throw Error('PRIVATE_SENTINEL');}
  return r;
 };
 await assert.rejects(runObservedTeam({...m.args,rpcResult}),{message:'Team: grant-exact-branch failed'});
 assert.equal(n,1);assert.equal(m.state.member.status,'revoked');assert.ok(m.logs.includes('PASS: Team failure-path exact revocation'));
 assert.ok(m.calls.filter(([,f,p])=>f==='wow_set_employee_access'&&p.p_action==='revoke').every(([,f,p])=>p.p_business_id===businessId&&p.p_user_id===roles.empRevoked.userId));
});
test('Team cleanup stops on ambiguous restoration rather than retry or claim success',async()=>{
 const m=model();
 const rpcResult=async(a,f,p)=>{
  const r=await m.rpcResult(a,f,p);
  if(f==='wow_set_employee_access'&&a==='owner'&&p.p_action==='grant'&&r.ok)throw Error('PRIVATE_SENTINEL');
  if(f==='wow_set_employee_access'&&a==='owner'&&p.p_action==='revoke')return denied();
  return r;
 };
 await assert.rejects(runObservedTeam({...m.args,rpcResult}),{message:'Team cleanup failed; operator reconciliation required'});
 assert.equal(m.calls.filter(([,f,p])=>f==='wow_set_employee_access'&&p.p_action==='revoke').length,1);
 assert.ok(!m.logs.includes('PASS: Team failure-path exact revocation'));
});
test('Team negative grant unexpected success is detected and cleaned up',async()=>{
 const m=model();
 const rpcResult=async(a,f,p)=>{
  if(a==='nonowner'&&f==='wow_set_employee_access'&&p.p_action==='grant')return m.rpcResult('owner',f,p);
  return m.rpcResult(a,f,p);
 };
 await assert.rejects(runObservedTeam({...m.args,rpcResult}),{message:'Team: foreign-grant-denied failed'});
 assert.equal(m.state.member.status,'revoked');assert.ok(m.logs.includes('PASS: Team failure-path exact revocation'));
});
