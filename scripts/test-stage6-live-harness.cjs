'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const {spawnSync}=require('node:child_process');
const file=path.resolve(__dirname,'test-merchant-live-auth-playwright.cjs');
test('Stage 6 live harness parses, refreshes tokens and signs out isolated contexts',()=>{
 const check=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
 assert.equal(check.status,0,check.stderr);
 const src=fs.readFileSync(file,'utf8');
 assert.match(src,/getToken\(\{skipCache:true\}\)/);
 assert.match(src,/const token=await resolveToken\(source\)/);
 assert.match(src,/await clerk\.signOut\(\)/);
 assert.match(src,/await endSession\(s\.page\)/);
 assert.match(src,/await verifyW06StorageHttp\(sessions\[0\],sessions\[1\],sessions\[2\],fixture\)/);
 const storage=fs.readFileSync(path.resolve(__dirname,'lib/stage6-retained-storage.cjs'),'utf8');
 assert.doesNotMatch(storage,/method:\s*['"]DELETE['"]/);
 assert.match(storage,/let own=await get\('owner'\)/);
 assert.match(storage,/entries\.length,0/);
 assert.match(src,/'x-upsert'\]='false'/);
});


test('retained Storage fixture rejects foreign projects, businesses and invalid owners',()=>{
 const {retainedKey}=require('./lib/stage6-retained-storage.cjs');
 const project='https://jfqmdnffqwkqevdhmtfi.supabase.co';
 const business='6b092933-1b0e-4db8-91ec-e14733353736';
 assert.match(retainedKey(project,business,'user_Test123'),/business-verifications\/.*\/user_Test123\/[a-f0-9]{48}\.pdf$/);
 assert.throws(()=>retainedKey('https://example.invalid',business,'user_Test123'),/approved Development/);
 assert.throws(()=>retainedKey(project,'00000000-0000-4000-8000-000000000000','user_Test123'),/approved QA business/);
 assert.throws(()=>retainedKey(project,'ea9a5297-c677-4e61-84c9-94414fe8ec74','user_Test123'),/approved QA business/);
 assert.throws(()=>retainedKey(project,business,'../../not-an-owner'),/Invalid QA owner/);
});

function storageMock({reviewer=false,legacy=false,initial=null}={}){
 const {retainedKey}=require('./lib/stage6-retained-storage.cjs');
 const project='https://jfqmdnffqwkqevdhmtfi.supabase.co';
 const business='6b092933-1b0e-4db8-91ec-e14733353736';
 const owner='user_Test123';
 const key=retainedKey(project,business,owner);
 const state={bytes:initial,uploads:0,serial:0,expired:false,leakRead:false,leakList:false,
   malformed:false,expiryAllowed:false,wrongRead:false,conflict:false,expiredStatus:400,expiryMessage:'jwt expired',guestAuth400:false,checks:[]};
 const signed=new Map();
 const json=(data,status=200)=>new Response(JSON.stringify(data),{status});
 const deny=()=>json({code:'AccessDenied'},403);
 const missing=()=>legacy?json({statusCode:'404',error:'not_found',message:'Object not found'},400):json({code:'NoSuchKey'},404);
 const request=async(actor,pathname,opts)=>{
  const allowed=actor==='owner'||(actor==='candidate'&&reviewer);
  if(actor==='guest'&&state.guestAuth400)return json({code:'InvalidJWT'},400);
  state.checks.push(actor+':'+opts.method+':'+(pathname.includes('/list/')?'list':pathname.includes('/sign/')?'sign':'object'));
  if(pathname.includes('/list/'))return json(state.leakList?[{name:key.split('/').pop()}]:[]);
  if(pathname.includes('/sign/')){
   if(!allowed)return state.malformed?json({code:'InvalidRequest'},400):deny();
   const token='local-test-'+(++state.serial);
   signed.set(token,opts.json.expiresIn);
   return json({signedURL:'/object/sign/wow-verification-evidence/'+key+'?token='+token});
  }
  if(opts.bytes){
   assert.equal(actor,'owner');assert.equal(state.bytes,null);state.uploads++;state.bytes=Buffer.from(opts.bytes);
   return state.conflict?json({error:'Duplicate',message:'The resource already exists'},400):json({});
  }
  if(!allowed&&!state.leakRead)return deny();
  if(actor==='owner'&&state.wrongRead)return json({code:'InvalidJWT'},401);
  return state.bytes?new Response(state.bytes,{status:200}):missing();
 };
 const download=async url=>{
  const duration=signed.get(url.searchParams.get('token'));
  if(duration===5&&state.expired&&!state.expiryAllowed)return json({code:'InvalidJWT',message:state.expiryMessage},state.expiredStatus);
  return new Response(state.bytes,{status:200});
 };
 return {state,args:{project,business,owner,reviewer,request,download,sleep:async()=>{state.expired=true;}}};
}

test('retained exact-key Storage lifecycle creates once and reuses without relying on denied listing',async()=>{
 const {verifyRetainedStorage}=require('./lib/stage6-retained-storage.cjs');
 for(const options of [{reviewer:false},{reviewer:true,legacy:true}]){
  const {state,args}=storageMock(options);
  assert.deepEqual(await verifyRetainedStorage(args),{created:true});
  state.expired=false;
  assert.deepEqual(await verifyRetainedStorage(args),{created:false});
  assert.equal(state.uploads,1);
  const original=state.bytes;state.bytes=Buffer.from('wrong');
  await assert.rejects(verifyRetainedStorage(args),/unexpected bytes/);
  state.bytes=original;state.wrongRead=true;
  await assert.rejects(verifyRetainedStorage(args),/preflight read failed/);
  assert.equal(state.uploads,1);
 }
});
test('retained upload conflict only reuses matching immutable content',async()=>{
 const {verifyRetainedStorage}=require('./lib/stage6-retained-storage.cjs');
 const {state,args}=storageMock({legacy:true});
 state.conflict=true;
 assert.deepEqual(await verifyRetainedStorage(args),{created:false});
 assert.equal(state.uploads,1);
});
test('Storage aggregate detects enumeration, read exposure, malformed denial and unused URL still valid',async()=>{
 const {verifyRetainedStorage}=require('./lib/stage6-retained-storage.cjs');
 const {state,args}=storageMock();
 await verifyRetainedStorage(args);
 state.leakRead=true;state.leakList=true;state.malformed=true;state.expiryAllowed=true;
 await assert.rejects(verifyRetainedStorage(args),err=>{
  assert.match(err.message,/owner listing hidden/);
  assert.match(err.message,/guest listing hidden/);
  assert.match(err.message,/nonowner exact read denied/);
  assert.match(err.message,/nonowner signing denied/);
  assert.match(err.message,/unused signed URL expiry/);
  return true;
 });
 assert.equal(state.uploads,1);
});

test('Storage handles legacy expiry timestamp and guest missing-JWT responses without treating signed actors as guests',async()=>{
 const {verifyRetainedStorage}=require('./lib/stage6-retained-storage.cjs');
 const {state,args}=storageMock({legacy:true});
 state.expiryMessage='"exp" claim timestamp check failed';state.guestAuth400=true;
 assert.deepEqual(await verifyRetainedStorage(args),{created:true});
 assert.equal(state.uploads,1);
});
