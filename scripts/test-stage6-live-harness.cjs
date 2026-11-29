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
 assert.match(storage,/if\(!existed\)/);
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

test('retained Storage lifecycle creates once, reuses exact bytes, fails on unexpected content or denial',async()=>{
 const {retainedKey,verifyRetainedStorage}=require('./lib/stage6-retained-storage.cjs');
 const project='https://jfqmdnffqwkqevdhmtfi.supabase.co';
 const business='6b092933-1b0e-4db8-91ec-e14733353736';
 const owner='user_Test123';
 const key=retainedKey(project,business,owner);
 let bytes=null,uploads=0,serial=0,expired=false,leak=false;
 const signed=new Map();
 const okJson=data=>new Response(JSON.stringify(data),{status:200});
 const deny=()=>new Response(null,{status:403});
 const request=async(actor,pathname,opts)=>{
  const allowed=actor==='owner'||actor==='candidate';
  if(pathname.includes('/list/'))return okJson(allowed&&bytes?[{name:key.split('/').pop()}]:[]);
  if(pathname.includes('/sign/')){
   if(!allowed)return deny();
   const token='local-test-'+(++serial);
   signed.set(token,opts.json.expiresIn);
   return okJson({signedURL:'/object/sign/wow-verification-evidence/'+key+'?token='+token});
  }
  if(opts.bytes){
   assert.equal(actor,'owner');assert.equal(bytes,null);uploads++;bytes=Buffer.from(opts.bytes);
   return okJson({});
  }
  if(!allowed&&!leak)return deny();
  return bytes?new Response(bytes,{status:200}):deny();
 };
 const download=async url=>{
  const duration=signed.get(url.searchParams.get('token'));
  if(duration===5&&expired)return deny();
  return new Response(bytes,{status:200});
 };
 const args={project,business,owner,reviewer:true,request,download,sleep:async()=>{expired=true;}};
 assert.deepEqual(await verifyRetainedStorage(args),{created:true});
 expired=false;
 assert.deepEqual(await verifyRetainedStorage(args),{created:false});
 assert.equal(uploads,1);
 const original=bytes;bytes=Buffer.from('wrong');
 await assert.rejects(verifyRetainedStorage(args),/unexpected bytes/);
 bytes=original;leak=true;
 await assert.rejects(verifyRetainedStorage(args),/Unrelated read/);
 assert.equal(uploads,1);
});
