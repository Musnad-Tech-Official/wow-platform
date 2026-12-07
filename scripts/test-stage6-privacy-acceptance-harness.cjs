'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runObservedPrivacy}=require('./lib/stage6-privacy-acceptance.cjs');
const roles=Object.fromEntries(['custA','custB','admViewer','admReviewer','admConflict','userSuspended'].map(a=>[a,{userId:'user_Test'+a}]));
const uuid=i=>'11111111-1111-4111-8111-'+String(i).padStart(12,'0');
const ok=data=>({ok:true,status:200,data});
const deny=()=>({ok:false,status:403,code:'42501',data:{message:'PRIVATE_SENTINEL'}});
const invalid=()=>({ok:false,status:400,code:'22023',data:{message:'PRIVATE_SENTINEL'}});
function model(){
 const rows=[],calls=[],logs=[],phases=[];
 const rpcResult=async(a,m,p)=>{
  calls.push([a,m,p]);
  if(m==='wow_admin_get_effective_role')return ok({admViewer:'viewer',admReviewer:'reviewer',admConflict:'super_admin'}[a]);
  if(a==='guest'||a==='userSuspended')return deny();
  if(m==='wow_list_my_privacy_requests')return ok(rows.filter(r=>r.user_id===roles[a].userId).map(({user_id,...r})=>({...r})));
  if(m==='wow_admin_list_privacy_requests')return a==='admConflict'?ok(rows.map(r=>({...r}))):deny();
  if(m==='wow_submit_privacy_request'){
   if(!['access','correct','close'].includes(p.p_kind)||p.p_note.length>1000)return invalid();
   const existing=rows.find(r=>r.user_id===roles[a].userId&&r.kind===p.p_kind&&['submitted','in_review'].includes(r.status));
   if(existing)return ok(existing.id);
   const r={id:uuid(rows.length+1),user_id:roles[a].userId,kind:p.p_kind,status:'submitted',note:p.p_note,response:null,created_at:'2026-12-08T00:00:00Z',updated_at:'2026-12-08T00:00:00Z'};
   rows.push(r);return ok(r.id);
  }
  if(m==='wow_admin_update_privacy_request'){
   if(a!=='admConflict')return deny();
   const r=rows.find(r=>r.id===p.p_id);
   if(!r)return invalid();
   if(r.user_id===roles[a].userId)return deny();
   if(!((r.status==='submitted'&&p.p_status==='in_review')||(r.status==='in_review'&&['resolved','declined'].includes(p.p_status)&&p.p_response.trim().length>=10)))return invalid();
   r.status=p.p_status;r.response=p.p_response||null;return ok(true);
  }
  throw Error('unexpected call');
 };
 return {rows,calls,logs,phases,rpcResult,args:{roles,rpcResult,probeNamespace:'123:1',log:s=>logs.push(s),setPhase:s=>phases.push(s)}};
}
const writes=m=>m.calls.filter(([,f])=>f==='wow_submit_privacy_request'||f==='wow_admin_update_privacy_request');
test('privacy signed acceptance model verifies all transitions and exact four retained requests',async()=>{
 const m=model(),r=await runObservedPrivacy(m.args);
 assert.equal(r.passed.length,36);
 assert.equal(m.rows.length,4);
 assert.deepEqual(m.rows.map(x=>x.status),['resolved','declined','submitted','submitted']);
 assert.equal(m.calls.filter(([a,f])=>a==='admConflict'&&f==='wow_admin_get_effective_role').length,2);
 assert.ok(m.logs.every(l=>!l.includes('PRIVATE_SENTINEL')&&!l.includes('user_Test')&&!l.includes(uuid(1))&&!l.includes('123:1')));
});
test('wrong admin role fails before any writes',async()=>{
 const m=model(),rpcResult=async(a,f,p)=>a==='admConflict'&&f==='wow_admin_get_effective_role'?ok('reviewer'):m.rpcResult(a,f,p);
 await assert.rejects(runObservedPrivacy({...m.args,rpcResult}),{message:'privacy: role-window failed'});
 assert.equal(writes(m).length,0);
});
test('nonempty admin queue fails closed before any write',async()=>{
 const m=model(),rpcResult=async(a,f,p)=>a==='admConflict'&&f==='wow_admin_list_privacy_requests'?ok([{note:'PRIVATE_SENTINEL'}]):m.rpcResult(a,f,p);
 await assert.rejects(runObservedPrivacy({...m.args,rpcResult}),{message:'privacy: empty-baseline failed'});
 assert.equal(writes(m).length,0);assert.ok(m.logs.every(s=>!s.includes('PRIVATE_SENTINEL')));
});
test('ambiguous concurrent transport failure is sanitized and never retried',async()=>{
 const m=model();let n=0;
 const rpcResult=async(a,f,p)=>{if(a==='custA'&&f==='wow_submit_privacy_request'&&p.p_kind==='access'&&p.p_note.length<1001){n++;if(n===1)throw Error('PRIVATE_SENTINEL');}return m.rpcResult(a,f,p);};
 await assert.rejects(runObservedPrivacy({...m.args,rpcResult}),{message:'privacy: concurrent-intake failed'});
 assert.equal(n,2);assert.ok(m.logs.every(s=>!s.includes('PRIVATE_SENTINEL')));
});
test('duplicate intake mismatch rejects before any admin mutations',async()=>{
 const m=model();let n=0;
 const rpcResult=async(a,f,p)=>{const r=await m.rpcResult(a,f,p);if(a==='custA'&&f==='wow_submit_privacy_request'&&p.p_kind==='access'&&p.p_note.length<1001&&++n===2)return ok(uuid(99));return r;};
 await assert.rejects(runObservedPrivacy({...m.args,rpcResult}),{message:'privacy: concurrent-intake failed'});
 assert.ok(!m.calls.some(([,f])=>f==='wow_admin_update_privacy_request'));
});
test('customer projection rejects leaked user ID',async()=>{
 const m=model(),rpcResult=async(a,f,p)=>{const r=await m.rpcResult(a,f,p);if(a==='custA'&&f==='wow_list_my_privacy_requests'&&r.data?.length)r.data[0].user_id='PRIVATE_SENTINEL';return r;};
 await assert.rejects(runObservedPrivacy({...m.args,rpcResult}),{message:'privacy: own-projection failed'});
 assert.ok(m.logs.every(s=>!s.includes('PRIVATE_SENTINEL')));
});
test('reviewer cannot be accidentally granted write access',async()=>{
 const m=model(),rpcResult=async(a,f,p)=>a==='admReviewer'&&f==='wow_admin_update_privacy_request'?ok(true):m.rpcResult(a,f,p);
 await assert.rejects(runObservedPrivacy({...m.args,rpcResult}),{message:'privacy: denied-admReviewer failed'});
});
test('self-review success is rejected',async()=>{
 const m=model(),rpcResult=async(a,f,p)=>a==='admConflict'&&f==='wow_admin_update_privacy_request'&&p.p_id===uuid(4)?ok(true):m.rpcResult(a,f,p);
 await assert.rejects(runObservedPrivacy({...m.args,rpcResult}),{message:'privacy: self-review failed'});
});
test('early role revocation is not reported as success',async()=>{
 const m=model();let n=0;
 const rpcResult=async(a,f,p)=>a==='admConflict'&&f==='wow_admin_get_effective_role'&&++n===2?deny():m.rpcResult(a,f,p);
 await assert.rejects(runObservedPrivacy({...m.args,rpcResult}),{message:'privacy: role-postflight failed'});
});
test('invalid namespace or duplicate identity fails before all calls',async()=>{
 const m=model();await assert.rejects(runObservedPrivacy({...m.args,probeNamespace:'PRIVATE_SENTINEL'}),{message:'privacy: configuration failed'});
 await assert.rejects(runObservedPrivacy({...m.args,roles:{...roles,custB:roles.custA}}),{message:'privacy: configuration failed'});
 assert.equal(m.calls.length,0);
});
