'use strict';
// One retained, synthetic verification PDF per explicitly approved Development fixture.
// Uses ordinary signed-in clients supplied by the protected live harness.
// No delete permission, privileged key, overwrite, session export or production access.
const assert=require('node:assert/strict');
const {resolveStorageSignedUrl}=require('./resolve-storage-signed-url.cjs');
const PROJECT='https://jfqmdnffqwkqevdhmtfi.supabase.co';
const BUSINESS='6b092933-1b0e-4db8-91ec-e14733353736';
const BUCKET='wow-verification-evidence';
const ZERO_UUID='00000000-0000-4000-8000-000000000000';
const PDF=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const PNG=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082','hex');
function assertQaTarget(project,business,...users){
 assert.equal(new URL(project).origin,PROJECT,'Only approved Development project');
 assert.equal(business,BUSINESS,'Only approved QA business');
 for(const user of users)assert.match(user,/^user_[A-Za-z0-9]+$/,'Invalid QA owner');
}
function retainedKey(project,business,owner){
 assertQaTarget(project,business,owner);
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
 const bucketNotPublic=raw==='nosuchbucket'
   || (Number(data?.statusCode??data?.httpStatusCode)===404 && /bucket not found/.test(message));
 const expired=/expired|expiration|\bexp\b.{0,30}timestamp check failed/.test(message)||['jwtexpired','tokenexpired','expiredtoken'].includes(raw);
 const forbidden=['accessdenied','unauthorized','forbidden','permissiondenied'].includes(raw);
 const conflict=['alreadyexists','resourcealreadyexists','keyalreadyexists','assetalreadyexists','duplicate'].includes(raw)||/already exists/.test(message);
 const authRequired=['invalidjwt','missingjwt','missingauthorization','unauthenticated'].includes(raw)||/missing (authorization|jwt)|authorization header is required/.test(message);
 const invalidMime=raw==='invalidmimetype'||/mime type .* not supported/.test(message);
 return {missing,bucketNotPublic,expired,forbidden,conflict,authRequired,invalidMime};
}
async function assertStorageDenied(response,label,{expiry=false,guest=false,publicEndpoint=false,mimeRejected=false}={}){
 assert.equal(response.ok,false,label+' unexpectedly allowed');
 const detail=await storageError(response);
 const expected=expiry
   ? ([400,401,403].includes(response.status)&&detail.expired)
   : ([401,403,404].includes(response.status)
      ||(response.status===400&&(detail.missing||detail.forbidden||(guest&&detail.authRequired)||(publicEndpoint&&detail.bucketNotPublic)))
      ||(mimeRejected&&[400,415,422].includes(response.status)&&detail.invalidMime));
 assert.ok(expected,label+' unexpected denial HTTP '+response.status);
}
async function assertHiddenStorageList(listFn,actor){
 const response=await listFn(actor);
 if(!response.ok){await assertStorageDenied(response,actor+' listing',{guest:actor==='guest'});return;}
 const entries=await response.json();
 assert.ok(Array.isArray(entries),actor+' list result not an array');
 assert.equal(entries.length,0,actor+' listing exposed entries');
}
async function runStorageChecks(checks){
 const failed=[];
 async function check(label,fn){
  try{await fn();console.log('PASS: Storage '+label);}
  catch(error){failed.push(label);const status=String(error?.message??'').match(/HTTP (\d{3})\b/)?.[1];console.log('FAIL: Storage '+label+' ['+(error?.code==='ERR_ASSERTION'?'assertion':'runtime')+(status?' HTTP '+status:'')+']');}
 }
 for(const [label,fn] of checks)await check(label,fn);
 assert.equal(failed.length,0,'Storage failed checks: '+failed.join(', '));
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
 const denied=assertStorageDenied;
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
 const checks=[
  ...['owner','nonowner','candidate','guest'].map(actor=>[actor+' listing hidden',()=>assertHiddenStorageList(list,actor)]),
  ['nonowner exact read denied',async()=>denied(await get('nonowner'),'Unrelated read')],
  ['nonowner signing denied',async()=>denied(await sign('nonowner',30),'Unrelated signing')],
  ['guest public read denied',async()=>denied(await request('guest',base+'public/'+BUCKET+'/'+key,{method:'GET'}),'Guest public URL',{guest:true,publicEndpoint:true})],
  ['guest authenticated read denied',async()=>denied(await get('guest'),'Guest authenticated read',{guest:true})],
  ['guest signing denied',async()=>denied(await sign('guest',30),'Guest signing',{guest:true})],
  ...(reviewer
    ? [['reviewer exact read',async()=>exact(await get('candidate'),'Reviewer read')],
       ['reviewer signed download',async()=>exact(await download(await signed('candidate',30)),'Reviewer signed download')]]
    : [['candidate exact read denied',async()=>denied(await get('candidate'),'Candidate read')],
       ['candidate signing denied',async()=>denied(await sign('candidate',30),'Candidate signing')]]),
  ['owner signed download',async()=>exact(await download(await signed('owner',30)),'Owner signed download')],
  ['unused signed URL expiry',async()=>{
   const expiring=await signed('owner',5);
   await sleep(15000);
   await denied(await download(expiring),'Unused expired signed URL',{expiry:true});
  }],
 ];
 await runStorageChecks(checks);
 return {created};
}
async function verifyAllBucketsBoundary({project,business,owner,nonowner,candidate,request}){
 assertQaTarget(project,business,owner,nonowner,candidate);
 assert.equal(new Set([owner,nonowner,candidate]).size,3,'Distinct QA actors required for multi-bucket checks');
 const base='/storage/v1/object/';
 const hex='7b'.repeat(24);
 const targets=[
  {bucket:'wow-business-media',key:`${business}/${owner}/${hex}.png`,bytes:PNG,contentType:'image/png'},
  {bucket:'wow-offer-media',key:`${business}/${ZERO_UUID}/${owner}/${hex}.png`,bytes:PNG,contentType:'image/png'},
  {bucket:'wow-verification-evidence',key:`offer-verifications/${business}/${owner}/${hex}.pdf`,bytes:PDF,contentType:'application/pdf'},
  {bucket:'wow-complaint-evidence',key:`complaints/${owner}/${ZERO_UUID}/${hex}.pdf`,bytes:PDF,contentType:'application/pdf'},
  {bucket:'wow-payment-proofs',key:`payment-proofs/${business}/${owner}/${hex}.pdf`,bytes:PDF,contentType:'application/pdf'},
 ];
 const checks=[];
 for(const {bucket,key,bytes,contentType} of targets){
  const filename=key.split('/').pop();
  const prefix=key.slice(0,-filename.length-1);
  checks.push(
   [bucket+' guest public denied',async()=>assertStorageDenied(await request('guest',base+'public/'+bucket+'/'+key,{method:'GET'}),bucket+' guest public',{guest:true,publicEndpoint:true})],
   [bucket+' guest authenticated read denied',async()=>assertStorageDenied(await request('guest',base+'authenticated/'+bucket+'/'+key,{method:'GET'}),bucket+' guest read',{guest:true})],
   [bucket+' guest signing denied',async()=>assertStorageDenied(await request('guest',base+'sign/'+bucket+'/'+key,{method:'POST',json:{expiresIn:30}}),bucket+' guest sign',{guest:true})],
   [bucket+' guest listing hidden',()=>assertHiddenStorageList(actor=>request(actor,base+'list/'+bucket,{method:'POST',json:{prefix,limit:10,offset:0,search:filename}}),'guest')],
   [bucket+' guest upload denied',async()=>assertStorageDenied(await request('guest',base+bucket+'/'+key,{method:'POST',bytes,contentType}),bucket+' guest upload',{guest:true})]
  );
 }
 // Non-mutating authenticated upload refusals across the 4 writable buckets and reserved wow-payment-proofs.
 const uploadDenials=[
  ['wow-business-media nonowner upload denied','nonowner','wow-business-media',`${business}/${nonowner}/${hex}.png`,PNG,'image/png',{}],
  ['wow-business-media candidate upload denied','candidate','wow-business-media',`${business}/${candidate}/${hex}.png`,PNG,'image/png',{}],
  ['wow-business-media owner pdf mime denied','owner','wow-business-media',`${business}/${owner}/${hex}.pdf`,PDF,'application/pdf',{mimeRejected:true}],
  ['wow-offer-media owner unknown-version upload denied','owner','wow-offer-media',`${business}/${ZERO_UUID}/${owner}/${hex}.png`,PNG,'image/png',{}],
  ['wow-verification-evidence nonowner upload denied','nonowner','wow-verification-evidence',`business-verifications/${business}/${nonowner}/${hex}.pdf`,PDF,'application/pdf',{}],
  ['wow-verification-evidence nonowner offer-evidence upload denied','nonowner','wow-verification-evidence',`offer-verifications/${business}/${nonowner}/${hex}.pdf`,PDF,'application/pdf',{}],
  ['wow-complaint-evidence owner unknown-complaint upload denied','owner','wow-complaint-evidence',`complaints/${owner}/${ZERO_UUID}/${hex}.pdf`,PDF,'application/pdf',{}],
  ['wow-complaint-evidence nonowner unknown-complaint upload denied','nonowner','wow-complaint-evidence',`complaints/${nonowner}/${ZERO_UUID}/${hex}.pdf`,PDF,'application/pdf',{}],
  ['wow-payment-proofs owner upload denied','owner','wow-payment-proofs',`payment-proofs/${business}/${owner}/${hex}.pdf`,PDF,'application/pdf',{}],
  ['wow-payment-proofs nonowner upload denied','nonowner','wow-payment-proofs',`payment-proofs/${business}/${nonowner}/${hex}.pdf`,PDF,'application/pdf',{}],
 ];
 for(const [label,actor,bucket,key,bytes,contentType,opts] of uploadDenials){
  checks.push([label,async()=>assertStorageDenied(await request(actor,base+bucket+'/'+key,{method:'POST',bytes,contentType}),label,opts)]);
 }
 checks.push(
  ['wow-payment-proofs owner signed read denied',async()=>assertStorageDenied(await request('owner',base+`authenticated/wow-payment-proofs/payment-proofs/${business}/${owner}/${hex}.pdf`,{method:'GET'}),'wow-payment-proofs owner read')],
  ['wow-payment-proofs owner signing denied',async()=>assertStorageDenied(await request('owner',base+`sign/wow-payment-proofs/payment-proofs/${business}/${owner}/${hex}.pdf`,{method:'POST',json:{expiresIn:30}}),'wow-payment-proofs owner sign')]
 );
 await runStorageChecks(checks);
 return {bucketsChecked:targets.map(t=>t.bucket),denialChecks:checks.length};
}
module.exports={
 retainedKey,
 verifyRetainedStorage,
 verifyAllBucketsBoundary,
 storageError,
 assertStorageDenied,
 assertHiddenStorageList,
 runStorageChecks,
};
