'use strict';
// Candidate for the existing protected Development signed runner.
// Never print raw data, identifiers, notes, tokens, or provider errors.
// Caller must verify synthetic actors, arm a scoped deadline fallback,
// and reconcile retained requests/events after terminal completion.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTORS=['custA','custB','admViewer','admReviewer','admConflict','userSuspended','guest'];
const METHODS=['wow_admin_get_effective_role','wow_list_my_privacy_requests','wow_admin_list_privacy_requests','wow_submit_privacy_request','wow_admin_update_privacy_request'];
const CODES=new Set(['42501','22023','PGRST202','PGRST301']);
const success=r=>r?.ok===true&&Number.isInteger(r.status)&&r.status>=200&&r.status<300;
const denied=r=>r?.ok===false&&[401,403].includes(r.status)&&r.code==='42501';
const invalid=r=>r?.ok===false&&r.status===400&&r.code==='22023';
const uuid=r=>success(r)&&typeof r.data==='string'&&UUID.test(r.data);
const list=r=>success(r)&&Array.isArray(r.data);
const mine={p_limit:100,p_offset:0};
const ownKeys=['created_at','id','kind','note','response','status','updated_at'].sort().join(',');
const adminKeys=(ownKeys+',user_id').split(',').sort().join(',');
const keysMatch=(row,keys)=>row&&Object.keys(row).sort().join(',')===keys;

async function runObservedPrivacy({roles,rpcResult,probeNamespace,setPhase=()=>{},log=()=>{}}) {
 let phase='privacy: configuration';
 const passed=[];
 const mark=n=>{phase='privacy: '+n;setPhase(phase);};
 const check=(name,ok)=>{if(!ok)throw Error('Privacy assertion failed');passed.push(name);log('PASS: privacy '+name);};
 const call=async(actor,method,body)=>{
  if(!ACTORS.includes(actor)||!METHODS.includes(method))throw Error('Privacy diagnostic label rejected');
  const r=await rpcResult(actor,method,body);
  const status=Number.isInteger(r?.status)&&r.status>=100&&r.status<=599?r.status:'unknown';
  const code=CODES.has(r?.code)?r.code:r?.code==null?'none':'other';
  log('RESULT: privacy '+actor+' '+method+' HTTP '+status+' code '+code);
  return r;
 };
 const submit=(actor,kind,note)=>call(actor,'wow_submit_privacy_request',{p_kind:kind,p_note:note});
 const update=(actor,id,status,response='')=>call(actor,'wow_admin_update_privacy_request',{p_id:id,p_status:status,p_response:response});
 const own=actor=>call(actor,'wow_list_my_privacy_requests',mine);
 const queue=actor=>call(actor,'wow_admin_list_privacy_requests',mine);
 const admin='admConflict';
 try {
  const ids=ACTORS.filter(a=>a!=='guest').map(a=>roles?.[a]?.userId);
  if(!/^\d{1,24}:\d{1,8}$/.test(probeNamespace||'')||ids.some(x=>typeof x!=='string'||!/^user_[A-Za-z0-9]+$/.test(x))||new Set(ids).size!==ids.length)throw Error('Privacy config rejected');
  const note='WOW synthetic privacy QA '+probeNamespace;
  const response='QA simulated handling only; no account or personal data modification.';
  mark('role-window');
  for(const [actor,expected] of [['admViewer','viewer'],['admReviewer','reviewer'],[admin,'super_admin']]){
   const r=await call(actor,'wow_admin_get_effective_role',{});
   check('role-'+actor,success(r)&&r.data===expected);
  }
  mark('empty-baseline');
  for(const actor of ['custA','custB',admin]){
   const r=await own(actor);check('empty-'+actor,list(r)&&r.data.length===0);
  }
  const initial=await queue(admin);check('empty-admin-queue',list(initial)&&initial.data.length===0);
  mark('guest-denial');
  const guest=await own('guest');check('guest-denied',denied(guest)||(guest?.ok===false&&guest.status===404&&guest.code==='PGRST202'));
  mark('suspended-denial');
  check('suspended-denied',denied(await own('userSuspended')));
  mark('invalid-intake');
  check('invalid-kind',invalid(await submit('custA','invalid',note)));
  check('oversized-note',invalid(await submit('custA','access','x'.repeat(1001))));
  mark('concurrent-intake');
  const both=await Promise.allSettled([submit('custA','access',note),submit('custA','access',note)]);
  const [a,b]=both.map(r=>r.status==='fulfilled'?r.value:null);
  check('concurrent-idempotency',uuid(a)&&uuid(b)&&a.data===b.data);
  const access=a.data;
  mark('remaining-intake');
  const correct=await submit('custA','correct',note), close=await submit('custA','close',note);
  check('all-three-kinds',uuid(correct)&&uuid(close)&&new Set([access,correct.data,close.data]).size===3);
  const requestIds=[access,correct.data,close.data];
  const expectedKinds=new Map([[access,'access'],[correct.data,'correct'],[close.data,'close']]);
  mark('own-projection');
  const my=await own('custA');check('exact-own-list',list(my)&&my.data.length===3&&my.data.every(row=>keysMatch(row,ownKeys)&&expectedKinds.get(row.id)===row.kind&&row.status==='submitted'&&row.note===note&&row.response===null)&&new Set(my.data.map(x=>x.id)).size===3);
  mark('cross-account-isolation');
  const other=await own('custB');check('other-own-isolation',list(other)&&other.data.length===0);
  for(const actor of ['custB','admViewer','admReviewer']){
   mark('denied-'+actor);
   check('admin-list-denied-'+actor,denied(await queue(actor)));
   check('admin-write-denied-'+actor,denied(await update(actor,access,'in_review')));
  }
  mark('exact-admin-queue');
  const q=await queue(admin);check('exact-admin-queue',list(q)&&q.data.length===3&&q.data.every(row=>keysMatch(row,adminKeys)&&row.user_id===roles.custA.userId&&expectedKinds.get(row.id)===row.kind&&row.note===note&&row.status==='submitted')&&new Set(q.data.map(x=>x.id)).size===3);
  mark('invalid-transition');
  check('direct-resolution-denied',invalid(await update(admin,access,'resolved',response)));
  mark('review-resolve');
  const review=await update(admin,access,'in_review');check('review',success(review)&&review.data===true);
  check('short-response-denied',invalid(await update(admin,access,'resolved','short')));
  const resolved=await update(admin,access,'resolved',response);check('resolved',success(resolved)&&resolved.data===true);
  check('terminal-reopen-denied',invalid(await update(admin,access,'in_review')));
  mark('review-decline');
  const review2=await update(admin,correct.data,'in_review');check('review-correct',success(review2)&&review2.data===true);
  const declined=await update(admin,correct.data,'declined',response);check('declined',success(declined)&&declined.data===true);
  mark('self-review');
  const self=await submit(admin,'access',note);check('admin-own-intake',uuid(self)&&!requestIds.includes(self.data));
  check('self-review-denied',denied(await update(admin,self.data,'in_review')));
  mark('final-customer-projection');
  const final=await own('custA');
  const statusById=new Map([[access,'resolved'],[correct.data,'declined'],[close.data,'submitted']]);
  check('customer-status-and-response',list(final)&&final.data.length===3&&final.data.every(row=>keysMatch(row,ownKeys)&&statusById.get(row.id)===row.status&&row.note===note&&(row.id===close.data?row.response===null:row.response===response))&&new Set(final.data.map(row=>row.id)).size===3);
  mark('final-admin-queue');
  const all=await queue(admin);
  check('exact-retained-requests',list(all)&&all.data.length===4&&all.data.every(row=>keysMatch(row,adminKeys)&&row.note===note&&(row.id===self.data?(row.user_id===roles[admin].userId&&row.kind==='access'&&row.status==='submitted'):(row.user_id===roles.custA.userId&&expectedKinds.get(row.id)===row.kind&&statusById.get(row.id)===row.status)))&&new Set(all.data.map(row=>row.id)).size===4);
  mark('role-postflight');
  for(const [actor,expected] of [['admViewer','viewer'],['admReviewer','reviewer'],[admin,'super_admin']]){
   const r=await call(actor,'wow_admin_get_effective_role',{});check('post-role-'+actor,success(r)&&r.data===expected);
  }
  return {passed};
 } catch {throw Error(phase+' failed');}
}
module.exports={runObservedPrivacy};
