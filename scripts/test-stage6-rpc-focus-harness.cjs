'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readExtendedScope,runObservedRpcMatrix} = require('./lib/stage6-rpc-focus.cjs');
const {REQUIRED_ROLES} = require('./lib/stage6-extended-config.cjs');
const roles = Object.fromEntries(REQUIRED_ROLES.map(a=>[a,{userId:'user_Test'+a}]));
const uuid = i=>'11111111-1111-4111-8111-'+String(i).padStart(12,'0');
const fixtures = Object.fromEntries(['bizA','bizB','brA1','brA2','publishedOfferId','pendingOfferVersionId','pendingVerificationId','openComplaintId','pendingPaymentId'].map((k,i)=>[k,uuid(i+1)]));
fixtures.confidentialMarker='PRIVATE_SENTINEL';
const ok = data=>({ok:true,status:200,data});
const deny = {ok:false,status:403,code:'42501',data:{message:'PRIVATE_SENTINEL'}};
function model() {
 const team = [
 ['empAssigned',true,true,true,[fixtures.brA1]],['empUnassigned',true,false,false,[fixtures.brA2]],
 ['empZero',false,false,false,[fixtures.brA1]],['admConflict',false,false,false,[fixtures.brA1]],['empRevoked',false,false,false,[]],
 ].map(([a,d,s,m,b])=>({user_id:roles[a].userId,role:'employee',status:a==='empRevoked'?'revoked':'active',can_draft:d,can_submit:s,can_monitor:m,can_pause:false,branch_ids:b}));
 const calls=[],logs=[],phases=[];
 const rpcResult=async(a,f,p)=>{
  calls.push([a,f,p]);
  if(f==='wow_admin_get_effective_role')return ok(a==='admViewer'?'viewer':'reviewer');
  if(f==='wow_list_business_team')return ok(team);
  if(a==='empUnassigned'&&f==='wow_create_offer')return ok(uuid(99));
  if(a==='custA'&&f==='wow_get_my_complaints')return ok([{id:fixtures.openComplaintId}]);
  if(a==='custB'&&f==='wow_get_my_complaints')return ok([]);
  if(a==='owner'&&f==='wow_merchant_get_complaint')return ok({id:fixtures.openComplaintId,description:'sanitized'});
  return deny;
 };
 return {team,calls,logs,phases,rpcResult,args:{fixtures,roles,rpcResult,setPhase:p=>phases.push(p),log:m=>logs.push(m)}};
}
test('RPC focus is explicit opt-in, defaults to full, rejects malformed scope without leaking value',()=>{
 assert.equal(readExtendedScope({}),'full');assert.equal(readExtendedScope({WOW_EXTENDED_SCOPE:'full'}),'full');
 assert.equal(readExtendedScope({WOW_EXTENDED_SCOPE:'rpc'}),'rpc');
 assert.equal(readExtendedScope({WOW_EXTENDED_SCOPE:'privacy'}),'privacy');
 assert.equal(readExtendedScope({WOW_EXTENDED_SCOPE:'lifecycle'}),'lifecycle');
 assert.equal(readExtendedScope({WOW_EXTENDED_SCOPE:'w08'}),'w08');
 for(const invalid of ['', 'RPC','invalid','PRIVATE_SENTINEL'])assert.throws(()=>readExtendedScope({WOW_EXTENDED_SCOPE:invalid}),{message:'Invalid protected acceptance scope'});
});
test('RPC focus preserves all six matrix groups and verifies exact roles at both boundaries',async()=>{
 const m=model();const r=await runObservedRpcMatrix(m.args);assert.equal(r.passed.length,6);
 assert.equal(m.calls.filter(([a,f])=>a==='owner'&&f==='wow_list_business_team').length,2);
 assert.equal(m.calls.filter(([a,f])=>a==='admConflict'&&f==='wow_admin_get_effective_role').length,2);
 assert.ok(m.logs.includes('PASS: RPC authorization window preflight'));
 assert.ok(m.logs.includes('PASS: RPC authorization window postflight'));
 assert.ok(m.logs.every(l=>!l.includes('PRIVATE_SENTINEL')&&!l.includes('user_Test')&&!l.includes(uuid(99))));
 assert.equal(m.calls.filter(([a,f])=>a==='empUnassigned'&&f==='wow_create_offer').length,1);
});
test('closed reviewer is rejected before any matrix mutation',async()=>{
 const m=model();const rpcResult=async(a,f,p)=>a==='admReviewer'&&f==='wow_admin_get_effective_role'?deny:m.rpcResult(a,f,p);
 await assert.rejects(runObservedRpcMatrix({...m.args,rpcResult}),{message:'RPC preflight: admReviewer wow_admin_get_effective_role failed'});
 assert.ok(!m.calls.some(([,f])=>f==='wow_create_offer'));
});
test('wrong employee permission or branch scope fails closed before matrix',async()=>{
 for(const change of [{can_draft:false},{branch_ids:[fixtures.brA2]},{status:'revoked'},{branch_ids:[fixtures.brA1,fixtures.brA2]}]){
  const m=model();Object.assign(m.team[0],change);
  await assert.rejects(runObservedRpcMatrix(m.args),{message:'RPC preflight: exact team empAssigned failed'});
  assert.ok(!m.calls.some(([,f])=>f==='wow_create_offer'));
 }
});
test('revoked employee becoming active is rejected',async()=>{
 const m=model();m.team[4].status='active';
 await assert.rejects(runObservedRpcMatrix(m.args),{message:'RPC preflight: exact team empRevoked failed'});
});
test('suspended actor active preflight is rejected',async()=>{
 const m=model();const rpcResult=async(a,f,p)=>a==='userSuspended'&&f==='wow_merchant_list_accessible_businesses'?ok([]):m.rpcResult(a,f,p);
 await assert.rejects(runObservedRpcMatrix({...m.args,rpcResult}),{message:'RPC preflight: userSuspended wow_merchant_list_accessible_businesses failed'});
 assert.ok(!m.calls.some(([,f])=>f==='wow_create_offer'));
});
test('unexpected successful forbidden RPC fails at exact actor/method without leaking payload',async()=>{
 const m=model();const rpcResult=async(a,f,p)=>a==='admConflict'&&f==='wow_admin_decide_offer'?ok('PRIVATE_SENTINEL'):m.rpcResult(a,f,p);
 await assert.rejects(runObservedRpcMatrix({...m.args,rpcResult}),{message:'RPC matrix: admConflict wow_admin_decide_offer failed'});
 assert.ok(m.logs.every(l=>!l.includes('PRIVATE_SENTINEL')));
});
test('ambiguous transport failure identifies exact call without retry or raw error',async()=>{
 const m=model();let count=0;const rpcResult=async(a,f,p)=>{
 if(a==='empUnassigned'&&f==='wow_create_offer'){count++;throw Error('PRIVATE_SENTINEL');}
 return m.rpcResult(a,f,p);};
 await assert.rejects(runObservedRpcMatrix({...m.args,rpcResult}),{message:'RPC matrix: empUnassigned wow_create_offer failed'});
 assert.equal(count,1);assert.ok(m.logs.every(l=>!l.includes('PRIVATE_SENTINEL')));
});
test('unexpected denial reason fails and unknown provider code is redacted',async()=>{
 const m=model();const rpcResult=async(a,f,p)=>a==='admConflict'&&f==='wow_admin_decide_offer'?{ok:false,status:400,code:'PRIVATE_SENTINEL'}:m.rpcResult(a,f,p);
 await assert.rejects(runObservedRpcMatrix({...m.args,rpcResult}),{message:'RPC matrix: admConflict wow_admin_decide_offer failed'});
 assert.ok(m.logs.some(l=>l.includes('HTTP 400; code other')));assert.ok(m.logs.every(l=>!l.includes('PRIVATE_SENTINEL')));
});
test('early role revocation after matrix cannot be reported as success',async()=>{
 const m=model();let teamReads=0;const rpcResult=async(a,f,p)=>{
 if(f==='wow_list_business_team'&&++teamReads===2)m.team[1].status='revoked';
 return m.rpcResult(a,f,p);
 };
 await assert.rejects(runObservedRpcMatrix({...m.args,rpcResult}),{message:'RPC postflight: exact team empUnassigned failed'});
 assert.ok(!m.logs.includes('PASS: RPC authorization window postflight'));
});
