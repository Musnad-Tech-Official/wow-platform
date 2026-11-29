'use strict';
// One retained, synthetic verification PDF per explicitly approved Development fixture.
// Uses ordinary signed-in clients supplied by the protected live harness.
// No delete permission, privileged key, overwrite, session export or production access.
const assert=require('node:assert/strict');
const {resolveStorageSignedUrl}=require('./resolve-storage-signed-url.cjs');
const PROJECT='https://jfqmdnffqwkqevdhmtfi.supabase.co';
const BUSINESS='6b092933-1b0e-4db8-91ec-e14733353736';
const BUCKET='wow-verification-evidence';
const PDF=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
function retainedKey(project,business,owner){
 assert.equal(new URL(project).origin,PROJECT,'Only approved Development project');
 assert.equal(business,BUSINESS,'Only approved QA business');
 assert.match(owner,/^user_[A-Za-z0-9]+$/,'Invalid QA owner');
 return 'business-verifications/'+business+'/'+owner+'/'+'7a'.repeat(24)+'.pdf';
}
// Storage policy permits exact-key GET/info/sign, not object.list.
// Support both modern and legacy Storage error envelopes; never log bodies.
async function storageError(response){
 const data=await response.json().catch(()=>null);
 const raw=String(data?.code??data?.error??'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const message=String(data?.message??'').toLowerCase();
 const missing=['nosuchkey','notfound','objectnotfound','resourcenotfound'].includes(raw)
   || (Number(data?.statusCode??data?.httpStatusCode)===404 && /object|resource|key/.test(message));
 const expired=/expired|expiration|\bexp\b.{0,30}timestamp check failed/.test(message)||['jwtexpired','tokenexpired','expiredtoken'].includes(raw);
 const forbidden=['accessdenied','unauthorized','forbidden','permissiondenied'].includes(raw);
 const conflict=['alreadyexists','resourcealreadyexists','keyalreadyexists','assetalreadyexists','duplicate'].includes(raw)||/already exists/.test(message);
 const authRequired=['invalidjwt','missingjwt','missingauthorization','unauthenticated'].includes(raw)||/missing (authorization|jwt)|authorization header is required/.test(message);
 return {missing,expired,forbidden,conflict,authRequired};
}
async function verifyRetainedStorage({project,business,owner,request,download,reviewer=false,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
 const key=retainedKey(project,business,owner);
 const filename=key.split('/').pop();
 const prefix=key.slice(0,-filename.length-1);
 const base='/storage/v1/object/';
 const get=actor=>request(actor,base+'authenticated/'+BUCKET+'/'+key,{method:'GET'});
 const list=actor=>request(actor,base+'list/'+BUCKET,{method:'POST',json:{prefix,limit:100,offset:0,search:filename}});
 const sign=(actor,seconds)=>request(actor,base+'sign/'+BUCKET+'/'+key,{method:'POST',json:{expiresIn:seconds}});
 const body=async response=>Buffer.from(await response.arrayBuffer());
 const exact=async(response,label)=>{
  assert.equal(response.ok,true,label+' HTTP '+response.status);
  assert.ok((await body(response)).equals(PDF),label+' unexpected bytes');
 };
 async function denied(response,label,{expiry=false,guest=false}={}){
  assert.equal(response.ok,false,label+' unexpectedly allowed');
  const detail=await storageError(response);
  const expected=expiry
    ? ([400,401,403].includes(response.status)&&detail.expired)
    : ([401,403,404].includes(response.status)||(response.status===400&&(detail.missing||detail.forbidden||(guest&&detail.authRequired))));
  assert.ok(expected,label+' unexpected denial HTTP '+response.status);
 }
 async function hiddenList(actor){
  const response=await list(actor);
  if(!response.ok){await denied(response,actor+' listing',{guest:actor==='guest'});return;}
  const entries=await response.json();
  assert.ok(Array.isArray(entries),actor+' list result not an array');
  assert.equal(entries.length,0,actor+' listing exposed entries');
 }
 // A denied list is NOT evidence of absence. Read the exact reserved key.
 let own=await get('owner');
 let created=false;
 if(!own.ok){
  const status=own.status;
  const detail=await storageError(own);
  assert.ok((status===404||status===400)&&detail.missing,'Owner preflight read failed HTTP '+status);
  const uploaded=await request('owner',base+BUCKET+'/'+key,{method:'POST',bytes:PDF,contentType:'application/pdf'});
  if(!uploaded.ok){
   const error=await storageError(uploaded);
   assert.ok([400,409].includes(uploaded.status)&&error.conflict,'Immutable QA upload failed HTTP '+uploaded.status);
   // Concurrent creation is acceptable only if the exact reserved bytes match.
  }else created=true;
  own=await get('owner');
 }
 await exact(own,'Owner reserved object');
 console.log('PASS: Storage exact-key '+(created?'created':'reused')+' and owner bytes verified.');
 async function signed(actor,seconds){
  const response=await sign(actor,seconds);
  assert.equal(response.ok,true,actor+' signing failed HTTP '+response.status);
  const data=await response.json();
  return resolveStorageSignedUrl(data.signedURL||data.signedUrl,project,BUCKET,key);
 }
 const failed=[];
 async function check(label,fn){
  try{await fn();console.log('PASS: Storage '+label);}
  catch(error){failed.push(label);const status=String(error?.message??'').match(/HTTP (\d{3})\b/)?.[1];console.log('FAIL: Storage '+label+' ['+(error?.code==='ERR_ASSERTION'?'assertion':'runtime')+(status?' HTTP '+status:'')+']');}
 }
 for(const actor of ['owner','nonowner','candidate','guest'])await check(actor+' listing hidden',()=>hiddenList(actor));
 await check('nonowner exact read denied',async()=>denied(await get('nonowner'),'Unrelated read'));
 await check('nonowner signing denied',async()=>denied(await sign('nonowner',30),'Unrelated signing'));
 await check('guest public read denied',async()=>denied(await request('guest',base+'public/'+BUCKET+'/'+key,{method:'GET'}),'Guest public URL',{guest:true}));
 await check('guest authenticated read denied',async()=>denied(await get('guest'),'Guest authenticated read',{guest:true}));
 await check('guest signing denied',async()=>denied(await sign('guest',30),'Guest signing',{guest:true}));
 if(reviewer){
  await check('reviewer exact read',async()=>exact(await get('candidate'),'Reviewer read'));
  await check('reviewer signed download',async()=>exact(await download(await signed('candidate',30)),'Reviewer signed download'));
 }else{
  await check('candidate exact read denied',async()=>denied(await get('candidate'),'Candidate read'));
  await check('candidate signing denied',async()=>denied(await sign('candidate',30),'Candidate signing'));
 }
 await check('owner signed download',async()=>exact(await download(await signed('owner',30)),'Owner signed download'));
 await check('unused signed URL expiry',async()=>{
  const expiring=await signed('owner',5);
  await sleep(15000);
  await denied(await download(expiring),'Unused expired signed URL',{expiry:true});
 });
 assert.equal(failed.length,0,'Storage failed checks: '+failed.join(', '));
 return {created};
}
module.exports={retainedKey,verifyRetainedStorage};
