'use strict';
// Candidate for later separately reviewed integration into the protected runner.
// It does not discover or activate credentials or execute on import.
// Caller must supply the newly verified lifecycle fixture and arm an independent
// deadline fallback that revokes the exact new business/employee pair.
const {randomUUID}=require('node:crypto');
const PROJECT='https://jfqmdnffqwkqevdhmtfi.supabase.co';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTORS=['owner','nonowner','empRevoked'];
const ok=r=>r?.ok===true&&r.status>=200&&r.status<300;
const isId=r=>ok(r)&&typeof r.data==='string'&&UUID.test(r.data);
const deny=r=>r?.ok===false&&[401,403].includes(r.status)&&r.code==='42501';
const invalid=r=>r?.ok===false&&r.status===400&&r.code==='22023';
const permissions=(draft,monitor)=>({can_draft:draft,can_submit:false,can_pause:false,can_monitor:monitor});
const allOff=permissions(false,false);

async function runObservedTeam({project,roles,fixtures,probeNamespace,businessId,branchId,offerId,categoryId,rpcResult,
 setPhase=()=>{},log=()=>{}}){
 let phase='configuration',attempted=false,revoked=false,scopeVerified=false;
 const passed=[];
 const mark=name=>{phase=name;setPhase('Team: '+name);};
 const check=(name,condition)=>{mark(name);if(!condition)throw Error('Team assertion failed');passed.push(name);log('PASS: Team '+name);};
 const call=(actor,method,body)=>rpcResult(actor,method,body);
 const getId=r=>{if(!isId(r))throw Error('Team identifier invalid');return r.data;};
 const scope=actor=>call(actor,'wow_merchant_list_accessible_businesses',{});
 const list=()=>call('owner','wow_list_business_team',{p_business_id:businessId});
 const target=roles?.empRevoked?.userId;
 const grantArgs=(action,perms,branches)=>({p_business_id:businessId,p_user_id:target,p_action:action,p_permissions:perms,p_branch_ids:branches});
 const noAccess=r=>ok(r)&&Array.isArray(r.data)&&!r.data.some(x=>x.id===businessId);
 const targetRows=r=>{if(!ok(r)||!Array.isArray(r.data))throw Error('Invalid team projection');return r.data.filter(x=>x.user_id===target);};
 const memberMatches=(row,id,status,perms,branches)=>row&&row.id===id&&row.role==='employee'&&row.status===status&&
  Object.entries(perms).every(([k,v])=>row[k]===v)&&Array.isArray(row.branch_ids)&&row.branch_ids.length===branches.length&&branches.every(b=>row.branch_ids.includes(b));
 const createArgs=()=>({p_business_id:businessId,p_request_id:randomUUID()});
 const tag='WOW QA lifecycle '+probeNamespace;
 const verifyScope=async()=>{
  const a=await scope('owner'),b=await scope('nonowner'),publicBusiness=await call('guest','wow_public_get_business',{p_business_id:businessId}),
    pub=await call('guest','wow_public_get_offer',{p_offer_id:offerId});
  return ok(a)&&Array.isArray(a.data)&&a.data.filter(x=>x.id===businessId&&x.name===tag&&x.owner_user_id===roles.owner.userId&&x.status==='approved').length===1&&
   noAccess(b)&&ok(publicBusiness)&&publicBusiness.data?.id===businessId&&publicBusiness.data.branches?.some(x=>x.id===branchId)&&
   ok(pub)&&pub.data?.id===offerId&&pub.data.business_id===businessId&&pub.data.title===tag;
 };
 try{
  if(project!==PROJECT||! /^\d{1,24}:\d{1,8}$/.test(probeNamespace||'')||
   ACTORS.some(a=>!/^user_[A-Za-z0-9]+$/.test(roles?.[a]?.userId||''))||new Set(ACTORS.map(a=>roles[a].userId)).size!==ACTORS.length||
   ![businessId,branchId,offerId,categoryId,fixtures?.bizA,fixtures?.bizASecond,fixtures?.bizB,fixtures?.brA1,fixtures?.publishedOfferId].every(x=>UUID.test(x||''))||
   new Set([businessId,branchId,offerId,fixtures.bizA,fixtures.bizASecond,fixtures.bizB,fixtures.brA1,fixtures.publishedOfferId]).size!==8||
   typeof rpcResult!=='function')throw Error('Team scope invalid');
  mark('fresh-scope');check('fresh-tagged-owner-and-branch',await verifyScope());scopeVerified=true;
  const before=await list();
  check('fresh-team-empty',ok(before)&&Array.isArray(before.data)&&before.data.every(x=>x.role==='owner'&&x.user_id===roles.owner.userId)&&targetRows(before).length===0);
  check('revoked-actor-no-fresh-access',noAccess(await scope('empRevoked')));
  check('pregrant-draft-denied',deny(await call('empRevoked','wow_create_offer_once',createArgs())));
  // Even a negative grant probe can unexpectedly commit. Reconcile in finally.
  attempted=true;
  check('foreign-grant-denied',deny(await call('nonowner','wow_set_employee_access',grantArgs('grant',permissions(true,true),[branchId]))));
  check('owner-cross-branch-denied',deny(await call('owner','wow_set_employee_access',grantArgs('grant',permissions(true,true),[fixtures.brA1]))));
  mark('grant-exact-branch');
  const memberId=getId(await call('owner','wow_set_employee_access',grantArgs('grant',permissions(true,true),[branchId])));
  const granted=targetRows(await list());
  check('grant-exact-branch',granted.length===1&&memberMatches(granted[0],memberId,'active',permissions(true,true),[branchId]));
  const access=await scope('empRevoked');
  check('signed-employee-access',ok(access)&&Array.isArray(access.data)&&access.data.some(x=>x.id===businessId&&x.owner_user_id===''));
  check('duplicate-grant-denied',invalid(await call('owner','wow_set_employee_access',grantArgs('grant',permissions(true,true),[branchId]))));
  check('employee-team-denied',deny(await call('empRevoked','wow_list_business_team',{p_business_id:businessId})));
  check('employee-billing-denied',deny(await call('empRevoked','wow_get_business_billing',{p_business_id:businessId})));
  mark('employee-create');
  const create=createArgs(),draftId=getId(await call('empRevoked','wow_create_offer_once',create));
  check('employee-create-idempotent',draftId===create.p_request_id&&getId(await call('empRevoked','wow_create_offer_once',create))===draftId);
  const payload={title:tag+' employee draft',description:'QA synthetic employee draft',offer_kind:'service',category_id:categoryId,
   final_price:'100.00',currency:'YER',starts_at:new Date(Date.now()-60000).toISOString(),ends_at:new Date(Date.now()+3600000).toISOString(),
   terms:'QA synthetic terms',items:[{item_type:'service',name:'QA service',quantity:'1.250',unit:'hour'}],branches:[branchId]};
  mark('employee-draft-save');
  const versionId=getId(await call('empRevoked','wow_save_offer_draft',{p_offer_id:draftId,p_payload:payload}));
  check('employee-draft-idempotent',getId(await call('empRevoked','wow_save_offer_draft',{p_offer_id:draftId,p_payload:payload}))===versionId);
  check('employee-foreign-branch-denied',deny(await call('empRevoked','wow_save_offer_draft',{p_offer_id:draftId,p_payload:{...payload,branches:[fixtures.brA1]}})));
  check('employee-submit-denied',deny(await call('empRevoked','wow_submit_offer',{p_offer_id:draftId})));
  check('employee-pause-denied',deny(await call('empRevoked','wow_set_offer_availability',{p_offer_id:offerId,p_available:false,p_paused:true})));
  mark('update-monitor-only');
  check('update-monitor-only-id',getId(await call('owner','wow_set_employee_access',grantArgs('update',permissions(false,true),[branchId])))===memberId);
  const monitor=targetRows(await list());
  check('update-monitor-exact',monitor.length===1&&memberMatches(monitor[0],memberId,'active',permissions(false,true),[branchId]));
  const monitorAccess=await scope('empRevoked');
  check('monitor-keeps-business-read',ok(monitorAccess)&&Array.isArray(monitorAccess.data)&&monitorAccess.data.some(x=>x.id===businessId));
  check('monitor-cannot-create',deny(await call('empRevoked','wow_create_offer_once',createArgs())));
  check('monitor-cannot-save',deny(await call('empRevoked','wow_save_offer_draft',{p_offer_id:draftId,p_payload:payload})));
  mark('update-zero-permissions');
  check('zero-permissions-id',getId(await call('owner','wow_set_employee_access',grantArgs('update',allOff,[branchId])))===memberId);
  const zero=targetRows(await list());
  check('zero-permissions-exact',zero.length===1&&memberMatches(zero[0],memberId,'active',allOff,[branchId]));
  check('zero-permissions-no-access',noAccess(await scope('empRevoked')));
  mark('revoke-exact-member');
  check('revoke-exact-member',getId(await call('owner','wow_set_employee_access',grantArgs('revoke',null,null)))===memberId);
  const ended=targetRows(await list());
  check('revoked-clears-permissions-and-branches',ended.length===1&&memberMatches(ended[0],memberId,'revoked',allOff,[]));
  revoked=true;
  check('same-session-postrevoke-no-access',noAccess(await scope('empRevoked')));
  check('same-session-postrevoke-create-denied',deny(await call('empRevoked','wow_create_offer_once',createArgs())));
  check('same-session-postrevoke-save-denied',deny(await call('empRevoked','wow_save_offer_draft',{p_offer_id:draftId,p_payload:payload})));
  check('duplicate-revoke-denied',invalid(await call('owner','wow_set_employee_access',grantArgs('revoke',null,null))));
  return {passed};
 }catch{throw Error('Team: '+phase+' failed');}
 finally{
  if(scopeVerified&&attempted&&!revoked){
   try{
    // Reconcile an ambiguous grant, never blindly re-grant or touch other members.
    const rows=targetRows(await list());
    if(rows.length>1||rows.some(x=>x.role!=='employee'))throw Error('Ambiguous employee');
    if(rows[0]?.status==='active'){
     const r=await call('owner','wow_set_employee_access',grantArgs('revoke',null,null));
     if(!isId(r)||r.data!==rows[0].id)throw Error('Revoke unconfirmed');
    }
    const final=targetRows(await list());
    if(final.length>1||final.some(x=>!memberMatches(x,x.id,'revoked',allOff,[])))throw Error('Restoration not confirmed');
    log('PASS: Team failure-path exact revocation');
   }catch{setPhase('Team: cleanup');throw Error('Team cleanup failed; operator reconciliation required');}
  }
 }
}
module.exports={runObservedTeam};
