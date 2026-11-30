'use strict';
// Dedicated Clerk Development test accounts only. Real OTP, real JWT, scoped Development test fixture.
// No bearer tokens, cookie jars or session headers must be logged.
const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const {chromium}=require('playwright');
const pk=process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
const supabase=process.env.EXPO_PUBLIC_SUPABASE_URL;
const publicKey=process.env.EXPO_PUBLIC_SUPABASE_KEY;
const dir=process.env.WOW_MERCHANT_WEB_EXPORT_DIR;
if(!pk?.startsWith('pk_test_') || !supabase || !publicKey?.startsWith('sb_publishable_') || !dir)
  throw Error('Missing or invalid public development configuration.');
const domain=Buffer.from(pk.slice(8),'base64').toString('utf8').replace(/\$$/,'');
if(!/^[a-z0-9-]+\.clerk\.accounts\.dev$/.test(domain))
  throw Error('Only Clerk development domains are accepted.');
if(new URL(supabase).hostname!=='jfqmdnffqwkqevdhmtfi.supabase.co')
  throw Error('Only the approved WOW development database is accepted.');
// Credentials belong to the protected CI environment, never to the repository.
const fixtureNames=['OWNER','NONOWNER','CANDIDATE'];
const users=fixtureNames.map(name=>[
  process.env['WOW_E2E_'+name+'_EMAIL'],
  process.env['WOW_E2E_'+name+'_USER_ID'],
]);
const otp=process.env.WOW_E2E_TEST_OTP;
if(users.some(([email,id])=>!email||!id||!/^user_[A-Za-z0-9]+$/.test(id))||
   new Set(users.map(u=>u[1])).size!==3||new Set(users.map(u=>u[0])).size!==3||
   !otp||!/^\d{6}$/.test(otp)) {
  throw Error('Missing or invalid isolated Clerk test credentials. Configure protected environment secrets before running.');
}
const adminDir=process.env.WOW_ADMIN_WEB_EXPORT_DIR;
let root=path.resolve(dir);
if(!fs.existsSync(path.join(root,'index.html')))throw Error('Missing Expo web export.');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.ttf':'font/ttf','.woff2':'font/woff2','.ico':'image/x-icon'};
const html='<!doctype html><html><head><meta charset="utf-8"></head><body><script async crossorigin="anonymous" data-clerk-publishable-key="'+pk+'" src="https://'+domain+'/npm/@clerk/clerk-js@latest/dist/clerk.browser.js"></script></body></html>';
const server=http.createServer((req,res)=>{
 let p;try{p=decodeURIComponent(new URL(req.url,'http://localhost').pathname);}catch{res.writeHead(400);res.end();return;}
 if(p==='/__wow_e2e_auth'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html);return;}
 let f=path.resolve(root,p.replace(/^\/+/,''));
 if(f!==root&&!f.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');
 if(!fs.existsSync(f)&&!path.extname(f)&&fs.existsSync(f+'.html'))f+='.html';
 if(!fs.existsSync(f)){
  // Never serve HTML for missing JavaScript, fonts or other static assets.
  if(path.extname(p)){res.writeHead(404);res.end('Not found');return;}
  f=path.join(root,'index.html');
 }
 res.setHeader('Content-Type',mime[path.extname(f)]||'application/octet-stream');
 fs.createReadStream(f).on('error',()=>{if(!res.headersSent)res.writeHead(500);res.end();}).pipe(res);
});
const origin=()=> 'http://127.0.0.1:'+server.address().port;
async function resolveToken(source){
 const token=typeof source==='function'?await source():source;
 sub(token);
 return token;
}
function sessionTokenProvider(page, expectedId){
 return async()=>{
  const token=await page.evaluate(async()=> {
   const clerk=window.Clerk;
   if(!clerk?.session) throw Error('Active Clerk session required');
   return clerk.session.getToken({skipCache:true});
  });
  if(!token||sub(token)!==expectedId) throw Error('QA session subject mismatch or missing token');
  return token;
 };
}
async function endSession(page){
 await page.evaluate(async()=>{
  const clerk=window.Clerk;
  if(!clerk)throw Error('Clerk unavailable during session cleanup');
  if(clerk.session)await clerk.signOut();
  if(clerk.session)throw Error('QA session cleanup did not sign out');
 });
}
async function rows(source,table,params){
 const token=await resolveToken(source);
 const url=new URL('/rest/v1/'+table,supabase);url.searchParams.set('select','id');
 for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 const r=await fetch(url,{headers:{apikey:publicKey,Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(16000)});
 if(!r.ok)throw Error('Authenticated read '+table+' returned HTTP '+r.status);
 const data=await r.json();assert.ok(Array.isArray(data));return data;
}
async function login(page,email){
 await page.goto(origin()+'/__wow_e2e_auth',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>Boolean(window.Clerk),null,{timeout:30000});
 return page.evaluate(async ({email,otp})=>{
   const clerk=window.Clerk;if(!clerk.loaded)await clerk.load();
   const si=clerk.client.signIn;
   const created=await si.create({identifier:email});
   if(created?.error)throw Error('Sign-in create rejected: '+created.error.code);
   const flow=created&&typeof created.prepareFirstFactor==='function'?created:si;
   if(flow.emailCode&&typeof flow.emailCode.sendCode==='function'){
     const sent=await flow.emailCode.sendCode();if(sent?.error)throw Error('Email code refused: '+sent.error.code);
     const tried=await flow.emailCode.verifyCode({code:otp});if(tried?.error)throw Error('OTP rejected: '+tried.error.code);
     if(flow.status!=='complete')throw Error('OTP sign-in not complete: '+flow.status);
     await flow.finalize({navigate:async()=>{}});
   }else{
     const factor=(flow.supportedFirstFactors||[]).find(f=>f.strategy==='email_code');
     if(!factor)throw Error('Clerk email code not offered.');
     await flow.prepareFirstFactor({strategy:'email_code',emailAddressId:factor.emailAddressId});
     const result=await flow.attemptFirstFactor({strategy:'email_code',code:otp});
     if(result.status!=='complete')throw Error('OTP not complete: '+result.status);
     await clerk.setActive({session:result.createdSessionId});
   }
   const token=await clerk.session?.getToken();
   if(!token)throw Error('Clerk session token unavailable.');
   return token;
 },{email,otp});
}
function sub(token){
 const parts=token.split('.');if(parts.length!==3)throw Error('Invalid token shape');
 const c=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
 if(!c.sub || !c.exp || c.exp*1000<Date.now()+10000)throw Error('Missing subject or expired token');
 return c.sub;
}

const E2E_NAME='WOW E2E QA Business - Merchant A';
const E2E_BRANCH='WOW E2E Main Branch';
async function rpcResult(source,method,body){
 const token=await resolveToken(source);
 const r=await fetch(new URL('/rest/v1/rpc/'+method,supabase),{
  method:'POST',redirect:'error',
  headers:{apikey:publicKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify(body),signal:AbortSignal.timeout(18000)});
 const data=await r.json().catch(()=>({}));
 return {ok:r.ok,status:r.status,code:data?.code??null,data};
}
async function rpc(token,method,body){
 const r=await rpcResult(token,method,body);
 if(!r.ok)throw Error('Scoped '+method+' failed: HTTP '+r.status+' code '+String(r.code));
 return r.data;
}
function uuid(x){return typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);}
async function ensureFixture(ownerToken,ownerUserId){
 // Deliberately limited to the one managed E2E owner, in one fixed dev project.
 assert.equal(ownerUserId,users[0][1]);
 const businesses=await rows(ownerToken,'businesses',{owner_user_id:'eq.'+ownerUserId,name:'eq.'+E2E_NAME});
 if(businesses.length>1)throw Error('Multiple same-name E2E businesses: stop to avoid ambiguous fixture.');
 let businessId=businesses[0]?.id;
 if(!businessId){
  if(process.env.WOW_E2E_ALLOW_FIXTURE_CREATION!=='true')throw Error('Dedicated E2E business absent and creation was not opted in.');
  businessId=await rpc(ownerToken,'wow_create_business',{
   p_name:E2E_NAME,p_description:'Development E2E fixture only; not a real business, not for publication.'});
  assert.ok(uuid(businessId),'Business RPC did not return a UUID; inspect outcome before retrying.');
 }
 assert.deepEqual(await rows(ownerToken,'businesses',{id:'eq.'+businessId}),[{id:businessId}]);
 const branches=await rows(ownerToken,'business_branches',{business_id:'eq.'+businessId,name:'eq.'+E2E_BRANCH});
 if(branches.length>1)throw Error('Multiple same-name E2E branches: stop to avoid ambiguous fixture.');
 let branchId=branches[0]?.id;
 if(!branchId){
  if(process.env.WOW_E2E_ALLOW_FIXTURE_CREATION!=='true')throw Error('Dedicated E2E branch absent and creation not opted in.');
  branchId=await rpc(ownerToken,'wow_create_branch',{
   p_business_id:businessId,p_name:E2E_BRANCH,p_city:'صنعاء',
   p_address_line:'موقع تجريبي للاختبارات الآلية فقط',p_district:'بيانات اختبار'});
  assert.ok(uuid(branchId),'Branch RPC did not return a UUID; inspect outcome before retrying.');
 }
 assert.deepEqual(await rows(ownerToken,'business_branches',{id:'eq.'+branchId}),[{id:branchId}]);
 if(process.env.WOW_E2E_ALLOW_FIXTURE_CREATION==='true'){
   // Idempotent saved draft. No official review submission.
   const saved=await rpc(ownerToken,'wow_save_business_representative_draft',{
    p_business_id:businessId,p_name:'WOW E2E Representative',p_role:'owner'});
   assert.equal(saved,true,'Representative draft RPC must return true.');
 }
 return {businessId,branchId};
}
async function verifyIsolation(owner,nonowner,admin,fixture){
 for(const reader of [nonowner,admin]){
  assert.deepEqual(await rows(reader.token,'businesses',{id:'eq.'+fixture.businessId}),[],
    'Cross-account business exposure.');
  assert.deepEqual(await rows(reader.token,'business_branches',{id:'eq.'+fixture.branchId}),[],
    'Cross-account branch exposure.');
 }
 // Attempt to create another branch as a nonmember, and verify denial and absence.
 const deniedName='WOW E2E Forbidden Branch Attempt';
 const before=await rows(owner.token,'business_branches',{business_id:'eq.'+fixture.businessId,name:'eq.'+deniedName});
 assert.deepEqual(before,[],'Unexpected existing unauthorized branch attempt.');
 const denied=await rpcResult(nonowner.token,'wow_create_branch',{
   p_business_id:fixture.businessId,p_name:deniedName,p_city:'صنعاء',
   p_address_line:'موقع ممنوع خاص باختبار الصلاحيات'});
 assert.equal(denied.ok,false,'SECURITY: nonowner branch creation succeeded.');
 assert.equal(String(denied.code),'42501','Denial must be from authorization, not validation/schema.');
 assert.deepEqual(await rows(owner.token,'business_branches',{
  business_id:'eq.'+fixture.businessId,name:'eq.'+deniedName}),[],
  'SECURITY: denied nonowner RPC nevertheless wrote a branch.');
 const missingEvidence=await rpcResult(owner.token,'wow_submit_business_verification',{
   p_business_id:fixture.businessId,p_branch_id:fixture.branchId,
   p_request_type:'initial',p_evidence_refs:[]});
 assert.equal(missingEvidence.ok,false,'SECURITY: verification without evidence unexpectedly submitted.');
 assert.equal(String(missingEvidence.code),'22023','Expected evidence validation denial.');
}

async function verifyNoAdmin(source){
 const token=await resolveToken(source);
 const response=await fetch(new URL('/rest/v1/rpc/wow_admin_list_business_verifications',supabase),{
  method:'POST',headers:{apikey:publicKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({p_status:null,p_limit:1,p_offset:0}),signal:AbortSignal.timeout(16000)});
 if([401,403].includes(response.status))return;
 const d=await response.json().catch(()=>({}));
 if(response.status>=400&&['P0001','42501'].includes(String(d.code)))return;
 throw Error('Unprivileged account reached administrator RPC, HTTP '+response.status);
}
// W07 routine ACL check uses signed, non-admin Clerk JWTs. Read-only only.
async function verifyW07NonAdmin(token) {
  const calls=[
    ['wow_admin_list_pending_offers',{p_limit:1,p_offset:0}],
    ['wow_admin_list_categories',{}],
    ['wow_admin_search_business_categories',{p_query:'',p_limit:1}],
  ];
  for(const [name,args] of calls){
    const result=await rpcResult(token,name,args);
    assert.equal(result.ok,false,'SECURITY: non-admin Clerk account accessed W07 RPC '+name);
    assert.ok(['42501','P0001'].includes(String(result.code)),
      'W07 '+name+' denied for unexpected reason: HTTP '+result.status+' / '+String(result.code));
  }
  console.log('PASS: signed non-admin Clerk account denied all three W07 read RPCs.');
}

// Read-only cross-workstream checks using the existing three isolated sessions.
async function verifySignedReadMatrix(sessions,fixture,reviewerEnabled) {
 const page={p_limit:1,p_offset:0};
 const calls=[
  ['wow_admin_get_effective_role',{}],
  ['wow_admin_list_business_verifications',{...page,p_status:null}],
  ['wow_admin_list_profile_revisions',page],
  ['wow_admin_list_subscription_payments',{...page,p_status:null}],
  ['wow_admin_list_pending_offers',page],
  ['wow_admin_list_categories',{}],
  ['wow_admin_search_business_categories',{p_query:'',p_limit:1}],
  ['wow_admin_list_complaints',{...page,p_status:null}],
  ['wow_admin_list_ratings',{...page,p_moderation_status:null}],
 ];
 let allowed=0,denials=0;
 for(const [i,session] of sessions.entries()){
  const reviewer=reviewerEnabled&&i===2;
  for(const [name,args] of calls){
   const result=await rpcResult(session.token,name,args);
   if(reviewer){
    assert.equal(result.ok,true,name+' reviewer read failed: '+result.status);
    if(name==='wow_admin_get_effective_role')assert.equal(result.data,'reviewer');
    else assert.ok(Array.isArray(result.data),name+' reviewer result contract');
    allowed++;
   }else{
    assert.equal(result.ok,false,name+' non-admin read unexpectedly allowed');
    assert.equal(String(result.code),'42501',name+' unexpected denial reason');
    denials++;
   }
  }
  for(const name of ['wow_get_my_complaints','wow_get_my_ratings']){
   const result=await rpcResult(session.token,name,page);
   assert.equal(result.ok,true,name+' own read failed');
   assert.ok(Array.isArray(result.data),name+' own result contract');
   allowed++;
  }
  const draft=await rpcResult(session.token,'wow_get_business_verification_draft_evidence',{p_business_id:fixture.businessId});
  if(i===0){
   assert.equal(draft.ok,true,'QA owner draft read failed');
   allowed++;
  }else{
   assert.equal(draft.ok,false,'Nonowner verification draft exposed');
   assert.equal(String(draft.code),'42501');
   denials++;
  }
 }
 console.log('PASS: signed W06/W07/W08 read matrix; allowed='+allowed+' denied='+denials);
}

async function verifyW06Reviewer(reviewerToken,nonAdminToken) {
 // These are REAL Clerk development JWTs; no synthetic database claims.
 const role = await rpcResult(reviewerToken,'wow_admin_get_effective_role',{});
 assert.equal(role.ok,true,'Dedicated reviewer rejected by role RPC; HTTP '+role.status);
 assert.equal(role.data,'reviewer','Dedicated E2E account must have reviewer role only.');
 const calls = [
   ['wow_admin_list_business_verifications',{p_status:'submitted',p_limit:25,p_offset:0}],
   ['wow_admin_list_profile_revisions',{p_limit:25,p_offset:0}],
   ['wow_admin_list_subscription_payments',{p_status:'submitted',p_limit:25,p_offset:0}],
 ];
 for(const [name,args] of calls) {
   const result = await rpcResult(reviewerToken,name,args);
   assert.equal(result.ok,true,'Reviewer RPC '+name+' rejected HTTP '+result.status+' code '+result.code);
   assert.ok(Array.isArray(result.data),'Reviewer list must return an array of records.');
 }
 await verifyNoAdmin(nonAdminToken);
 const denied = await rpcResult(nonAdminToken,'wow_admin_get_effective_role',{});
 assert.equal(denied.ok,false,'Merchant account unexpectedly obtained an admin role.');
 assert.ok(['42501','P0001'].includes(String(denied.code)),
   'Non-admin role RPC failed for unexpected reason: '+denied.code);
 console.log('PASS: signed Clerk reviewer role and all three W06 read RPCs; non-admin access denied.');
}


async function captureW06AdminViews(browser, adminIdentity) {
  if (process.env.WOW_E2E_CAPTURE_ADMIN_VIEWS !== 'true') return;
  if (!adminDir || !fs.existsSync(path.join(adminDir,'index.html'))) {
    throw Error('Fresh Admin Expo export is required for W06 real-session screenshots.');
  }
  const priorRoot=root;
  root=path.resolve(adminDir);
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  const page=await context.newPage();
  const authPage=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try {
    const signed=await login(authPage,adminIdentity[0]);
    assert.equal(sub(signed),adminIdentity[1]);
    const shots=[
      ['/verifications','الأنشطة والفروع وطلبات المراجعة','01_adm03_verifications_desktop.png',1440],
      ['/verification/76500000-0000-4000-8000-000000000006','مراجعة النشاط والفرع','02_adm04_details_desktop.png',1440],
      ['/profile-revisions','مراجعة تغييرات الملف المعتمد','03_w06_profile_revisions_desktop.png',1440],
      ['/payments','الاشتراكات وتأكيد الدفعات','04_adm10_payments_desktop.png',1440],
      ['/verifications','الأنشطة والفروع وطلبات المراجعة','05_adm03_verifications_mobile.png',390],
      ['/payments','الاشتراكات وتأكيد الدفعات','06_adm10_payments_mobile.png',390],
    ];
    const dest=path.resolve('artifacts/admin-w06-real-clerk-screenshots');
    fs.mkdirSync(dest,{recursive:true});
    for (const [route,title,name,width] of shots) {
      await page.setViewportSize({width,height:width===390?844:900});
      const response=await page.goto(origin()+route,{waitUntil:'domcontentloaded'});
      assert.equal(response.status(),200,route+' failed to serve Admin app');
      await page.getByText(title,{exact:false}).first().waitFor({timeout:35000});
      assert.deepEqual(errors,[],route+' threw browser errors');
      if(width===390) {
        const over=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+2);
        assert.equal(over,false,route+' overflowed the mobile viewport');
      }
      await page.screenshot({path:path.join(dest,name),fullPage:true});
    }
    console.log('PASS: signed Clerk reviewer opened six real W06 Expo Web views.');
  } finally {
    root=priorRoot;
    try { await endSession(authPage); } finally { await context.close(); }
  }
}

// Retain the exact synthetic QA object until the pre-release cleanup gate.
// The main-only manual live-auth opt-in now includes this bounded fixture.
async function verifyW06StorageHttp(owner,nonowner,candidate,fixture) {
  const {verifyRetainedStorage,verifyAllBucketsBoundary}=require('./lib/stage6-retained-storage.cjs');
  assert.equal(owner.id,users[0][1]);
  assert.equal(nonowner.id,users[1][1]);
  assert.equal(candidate.id,users[2][1]);
  const actors={owner,nonowner,candidate};
  const request=async(actor,pathname,options)=>{
    const headers={apikey:publicKey};
    if(actor!=='guest')headers.Authorization='Bearer '+await resolveToken(actors[actor].token);
    if(options.json)headers['Content-Type']='application/json';
    if(options.bytes){
      headers['Content-Type']=options.contentType;
      headers['x-upsert']='false';
      headers['cache-control']='no-store';
    }
    return fetch(new URL(pathname,supabase),{
      method:options.method,headers,
      body:options.bytes??(options.json?JSON.stringify(options.json):undefined),
      redirect:'error',signal:AbortSignal.timeout(20000)});
  };
  await verifyRetainedStorage({
    project:supabase,business:fixture.businessId,owner:owner.id,request,
    reviewer:process.env.WOW_E2E_EXPECT_ADMIN_REVIEWER==='true',
    download:url=>fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(18000)})
  });
  await verifyAllBucketsBoundary({
    project:supabase,business:fixture.businessId,
    owner:owner.id,nonowner:nonowner.id,candidate:candidate.id,request,
  });
}

async function captureW07AdminViews(browser, reviewerToken, nonAdminToken) {
  if (process.env.WOW_E2E_CAPTURE_W07 !== 'true') return;
  if (process.env.WOW_E2E_EXPECT_ADMIN_REVIEWER !== 'true' ||
      !adminDir || !fs.existsSync(path.join(adminDir,'index.html'))) {
    throw Error('W07 real-session QA requires an authorized reviewer and fresh Admin export.');
  }
  for (const rpcName of ['wow_admin_list_pending_offers','wow_admin_list_categories','wow_admin_search_business_categories']) {
    const args=rpcName==='wow_admin_list_pending_offers'?{p_limit:10,p_offset:0}:
      rpcName==='wow_admin_list_categories'?{}:{p_query:'',p_limit:10};
    const allowed=await rpcResult(reviewerToken,rpcName,args);
    assert.equal(allowed.ok,true,'W07 reviewer RPC failed '+rpcName+': '+allowed.status);
    assert(Array.isArray(allowed.data),'W07 reviewer read returned invalid JSON: '+rpcName);
    const denied=await rpcResult(nonAdminToken,rpcName,args);
    assert.equal(denied.ok,false,'W07 API unexpectedly exposed '+rpcName+' to non-admin.');
  }
  const previousRoot=root;
  root=path.resolve(adminDir);
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  const page=await context.newPage();
  const authPage=await context.newPage();
  const issues=[];
  page.on('pageerror',e=>issues.push(e.message));
  try {
    const loginToken=await login(authPage,users[2][0]);
    assert.equal(sub(loginToken),users[2][1]);
    const shots=[
      ['/offer-review','قائمة انتظار العروض','01_w07_offers_desktop.png',1440],
      ['/categories','شجرة التصنيفات','02_w07_categories_desktop.png',1440],
      ['/offer-review','قائمة انتظار العروض','03_w07_offers_mobile.png',390],
      ['/categories','شجرة التصنيفات','04_w07_categories_mobile.png',390],
    ];
    const dir=path.resolve('artifacts/admin-w07-real-clerk-screenshots');
    fs.mkdirSync(dir,{recursive:true});
    for(const [route,label,filename,width] of shots){
      await page.setViewportSize({width,height:width===390?844:900});
      const response=await page.goto(origin()+route,{waitUntil:'domcontentloaded'});
      assert.equal(response.status(),200,'W07 Admin route did not serve '+route);
      await page.getByText(label,{exact:false}).first().waitFor({timeout:35000});
      assert.deepEqual(issues,[],'W07 route caused runtime errors '+route);
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+2);
      assert.equal(overflow,false,'W07 horizontal overflow '+route+' / '+width);
      await page.screenshot({path:path.join(dir,filename),fullPage:true});
    }
    console.log('PASS: real Clerk reviewer opens W07 offer/category routes on desktop and mobile; non-admin W07 RPCs denied.');
  }finally{
    root=previousRoot;
    try { await endSession(authPage); } finally { await context.close(); }
  }
}

test('real Clerk OTP and Supabase RLS use distinct live identities',{timeout:480000},async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 const sessions=[];
 let fixture=null;
 await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',e=>e?reject(e):resolve()));
 try{
  for(let i=0;i<users.length;i++){
    const [email,id]=users[i];
    const context=await browser.newContext({viewport:{width:390,height:844}});
    const page=await context.newPage();
    // Keep an isolated auth tab alive for fresh tokens while the UI navigates.
    const session={id,context,page,token:sessionTokenProvider(page,id)};
    sessions.push(session);
    {
      const token=await login(page,email);
      assert.equal(sub(token),id,'Test account subject changed.');
      assert.deepEqual(await rows(token,'users',{id:'eq.'+id}),[{id}]);
      if(i===0){
        fixture=await ensureFixture(session.token,id);
        const ui=await context.newPage();
        // Bounded diagnostic categories only; no raw URLs, headers, bodies,
        // error strings, screenshots or rendered user data in public logs.
        const diagnostic={pageErrors:0,errorKinds:{},failedRequests:0,httpErrors:{}};
        ui.on('pageerror',error=>{
          diagnostic.pageErrors++;
          // Emit fixed categories only, never the actual exception or stack.
          const message=String(error.message||'');
          const kind=/accessToken option|Supabase Client.*auth|accessToken.*auth/i.test(message)?'supabase-auth-proxy':
            /invalid hook call|rendered (more|fewer) hooks/i.test(message)?'react-hooks':
            /maximum update depth|too many re-renders/i.test(message)?'react-render-loop':
            /hydration|hydrating|server rendered HTML/i.test(message)?'hydration':
            /unexpected token|failed to fetch dynamically imported module|loading chunk|MIME type/i.test(message)?'bundle-load':
            /clerk/i.test(message)?'clerk-runtime':
            /cannot read properties of (undefined|null)/i.test(message)?'null-property':
            /is not a function/i.test(message)?'not-a-function':
            ['TypeError','ReferenceError','SyntaxError','RangeError'].includes(error.name)?error.name:'other';
          diagnostic.errorKinds[kind]=(diagnostic.errorKinds[kind]||0)+1;
        });
        ui.on('requestfailed',()=>{diagnostic.failedRequests++;});
        ui.on('response',response=>{
          if(response.status()<400)return;
          const host=new URL(response.url()).hostname;
          const source=host===domain?'clerk':host===new URL(supabase).hostname?'supabase':host==='127.0.0.1'?'local':'other';
          const key=source+':'+response.status();
          diagnostic.httpErrors[key]=(diagnostic.httpErrors[key]||0)+1;
        });
        let checkpoint='dashboard-navigation';
        try {
          const response=await ui.goto(origin()+'/',{waitUntil:'domcontentloaded'});
          assert.equal(response?.status(),200,'Merchant dashboard HTTP response');
          checkpoint='dashboard-heading';
          await ui.getByText('لوحة التاجر',{exact:true}).first().waitFor({timeout:30000});
          assert.equal(await ui.getByText('تسجيل الدخول مطلوب').count(),0);
          checkpoint='business-selector';
          await ui.getByText(E2E_NAME,{exact:true}).first().waitFor({timeout:30000});
          checkpoint='offers-navigation';
          const offersResponse=await ui.goto(origin()+'/offers',{waitUntil:'domcontentloaded'});
          assert.equal(offersResponse?.status(),200,'Merchant offers HTTP response');
          checkpoint='offers-heading';
          await ui.getByText('إدارة العروض',{exact:true}).first().waitFor({timeout:30000});
          checkpoint='offers-reload';
          await ui.reload({waitUntil:'domcontentloaded'});
          await ui.getByText('إدارة العروض',{exact:true}).first().waitFor({timeout:30000});
          checkpoint='dashboard-back';
          await ui.goBack({waitUntil:'domcontentloaded'});
          await ui.getByText('لوحة التاجر',{exact:true}).first().waitFor({timeout:30000});
          await ui.getByText(E2E_NAME,{exact:true}).first().waitFor({timeout:30000});
          assert.equal(diagnostic.pageErrors,0,'Authenticated route runtime error');
        } catch(error) {
          const labels={
            login:'تسجيل الدخول مطلوب',
            authLoading:'جارٍ التحقق من تسجيل الدخول...',
            dashboard:'لوحة التاجر',
            business:E2E_NAME,
            businessError:'تعذّر تحميل الأنشطة المصرح بها',
            dashboardError:'تعذر تحميل بعض بيانات النشاط. أعد المحاولة.',
            offers:'إدارة العروض',
          };
          const visible={};
          for(const [key,label] of Object.entries(labels)){
            visible[key]=await ui.getByText(label,{exact:true}).first().isVisible().catch(()=>false);
          }
          const route=await ui.evaluate(()=>{
            const pathname=window.location.pathname;
            return ['/','/offers','/auth/recovery','/business/onboarding','/business/onboarding/status','/business/status'].includes(pathname)?pathname:'other';
          }).catch(()=> 'unavailable');
          const documentState=await ui.evaluate(()=>({
            ready:['loading','interactive','complete'].includes(document.readyState)?document.readyState:'other',
            rootChildren:Math.min(document.getElementById('root')?.childElementCount??0,100),
            clerkPresent:Boolean(window.Clerk),
            clerkLoaded:Boolean(window.Clerk?.loaded),
            activeSession:Boolean(window.Clerk?.session),
          })).catch(()=>null);
          console.log('MERCHANT-LIVE-DIAGNOSTIC '+JSON.stringify({checkpoint,route,visible,documentState,...diagnostic}));
          throw error;
        } finally { await ui.close(); }
      }
    }
  }
  for(const s of sessions)for(const [,otherId] of users)
    if(s.id!==otherId)assert.deepEqual(await rows(s.token,'users',{id:'eq.'+otherId}),[],'RLS profile leak.');
  await verifyIsolation(sessions[0],sessions[1],sessions[2],fixture);
  if (process.env.WOW_E2E_EXPECT_ADMIN_REVIEWER === 'true') {
    await verifyW06Reviewer(sessions[2].token,sessions[1].token);
    await captureW06AdminViews(browser, users[2]);
    await captureW07AdminViews(browser, sessions[2].token, sessions[1].token);
  } else {
    await verifyNoAdmin(sessions[2].token);
    await verifyW07NonAdmin(sessions[2].token);
  }
  await verifySignedReadMatrix(sessions,fixture,process.env.WOW_E2E_EXPECT_ADMIN_REVIEWER==='true');
  // Identity and authorization prerequisites above remain fail-closed.
  // Once they pass, independent Storage and logout failures are both recorded.
  const remainingFailures=[];
  try {
  await verifyW06StorageHttp(sessions[0],sessions[1],sessions[2],fixture);
  } catch(error) {
    remainingFailures.push('Storage');
    console.log('FAIL: protected Storage stage ['+(error?.code==='ERR_ASSERTION'?'assertion':'runtime')+']');
  }
  // Verify the existing owner's UI becomes a guest after session termination.
  // This is separate from the already-proven distinct-browser identity checks.
  const logoutUi=await sessions[0].context.newPage();
  let logoutCheckpoint='initial-dashboard';
  try {
    await logoutUi.goto(origin()+'/',{waitUntil:'domcontentloaded'});
    await logoutUi.getByText(E2E_NAME,{exact:true}).first().waitFor({timeout:30000});
    logoutCheckpoint='end-session';
    await endSession(sessions[0].page);
    logoutCheckpoint='reload-guest-gate';
    await logoutUi.reload({waitUntil:'domcontentloaded'});
    await logoutUi.getByText('تسجيل الدخول مطلوب',{exact:true}).first().waitFor({timeout:30000});
    assert.equal(await logoutUi.getByText(E2E_NAME,{exact:true}).count(),0,'Owner data remains after logout');
    logoutCheckpoint='offers-guest-gate';
    await logoutUi.goto(origin()+'/offers',{waitUntil:'domcontentloaded'});
    await logoutUi.getByText('تسجيل الدخول مطلوب',{exact:true}).first().waitFor({timeout:30000});
    assert.equal(await logoutUi.getByText('إدارة العروض',{exact:true}).count(),0,'Workspace exposed after logout');
    logoutCheckpoint='same-browser-account-switch';
    const switchedToken=await login(sessions[0].page,users[1][0]);
    assert.equal(sub(switchedToken),users[1][1],'Switched browser session subject mismatch');
    assert.notEqual(sub(switchedToken),users[0][1],'Switched browser retained prior owner identity');
    for(const targetPath of ['/', '/?businessId='+fixture.businessId, '/offers?businessId='+fixture.businessId]){
      await logoutUi.goto(origin()+targetPath,{waitUntil:'domcontentloaded'});
      await logoutUi.waitForFunction(()=>Boolean(window.Clerk?.loaded&&window.Clerk?.session),null,{timeout:30000});
      await logoutUi.waitForFunction(()=>{
        const text=document.body?.innerText||'';
        return text.trim().length>0 && !text.includes('جارٍ التحقق من تسجيل الدخول...');
      },null,{timeout:30000});
      assert.equal(await logoutUi.getByText(E2E_NAME,{exact:true}).count(),0,'Owner business leaked after same-browser account switch on '+targetPath);
      const storageLeaks=await logoutUi.evaluate(({ownerId,businessId,businessName})=>{
        const hits=[];
        for(const storeName of ['localStorage','sessionStorage']){
          let store;try{store=window[storeName];}catch{continue;}
          if(!store)continue;
          for(let i=0;i<store.length;i++){
            const k=store.key(i);
            const v=k?store.getItem(k)||'':'';
            const isClerkKey=Boolean(k&&/^(__)?clerk/i.test(k));
            if(v.includes(businessId)||v.includes(businessName)||(!isClerkKey&&v.includes(ownerId)))hits.push(storeName+':'+k);
          }
        }
        return hits;
      },{ownerId:users[0][1],businessId:fixture.businessId,businessName:E2E_NAME});
      assert.deepEqual(storageLeaks,[],'Prior owner cache persisted in web storage after switch: '+storageLeaks.join(','));
    }
    logoutCheckpoint='switch-end-session';
    await endSession(sessions[0].page);
    await logoutUi.reload({waitUntil:'domcontentloaded'});
    await logoutUi.getByText('تسجيل الدخول مطلوب',{exact:true}).first().waitFor({timeout:30000});
    assert.equal(await logoutUi.getByText(E2E_NAME,{exact:true}).count(),0,'Owner data remains after switched logout');
    console.log('PASS: real signed owner logout, same-browser account switch cache isolation, and protected offers denial.');
  } catch(error) {
    remainingFailures.push('logout');
    console.log('FAIL: protected logout stage '+logoutCheckpoint+' ['+(error?.code==='ERR_ASSERTION'?'assertion':'runtime')+']');
  } finally {await logoutUi.close();}
  assert.equal(remainingFailures.length,0,'Protected stage failures: '+remainingFailures.join(', '));

  console.log('PASS: real OTP, profiles, actual business and branch RLS, denied unauthorized branch, evidence-required gate, and merchant UI.');
  console.log('DEDICATED_TEST_FIXTURE business='+fixture.businessId+' branch='+fixture.branchId);
 }finally{
   let cleanupFailed=false;
   for(const s of sessions){
    try{await endSession(s.page);}catch{cleanupFailed=true;}
    finally{s.token=null;await s.context.close();}
   }
   await browser.close();
   await new Promise(resolve=>server.close(resolve));
   if(cleanupFailed)throw Error('QA session cleanup failed; revoke affected dedicated test sessions before rerunning.');
 }
});
