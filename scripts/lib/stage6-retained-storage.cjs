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
async function verifyRetainedStorage({project,business,owner,request,download,reviewer=false,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
 const key=retainedKey(project,business,owner);
 const filename=key.split('/').pop();
 const prefix=key.slice(0,-filename.length-1);
 const base='/storage/v1/object/';
 const get=actor=>request(actor,base+'authenticated/'+BUCKET+'/'+key,{method:'GET'});
 const list=actor=>request(actor,base+'list/'+BUCKET,{method:'POST',json:{prefix,limit:100,offset:0,search:filename}});
 const sign=(actor,seconds)=>request(actor,base+'sign/'+BUCKET+'/'+key,{method:'POST',json:{expiresIn:seconds}});
 const body=async response=>Buffer.from(await response.arrayBuffer());
 const denied=(response,label)=>{
  assert.ok([400,401,403,404].includes(response.status),label+' expected denial, got '+response.status);
  assert.equal(response.ok,false,label+' unexpectedly allowed');
 };
 const contains=async response=>{
  assert.equal(response.ok,true,'Storage list failed: '+response.status);
  const entries=await response.json();
  assert.ok(Array.isArray(entries),'Storage list did not return an array');
  return entries.some(x=>x.name===filename);
 };
 // List the exact prefix first. If the reserved object already exists, verify
 // its bytes and reuse it; never overwrite or delete an unexpected object.
 const existed=await contains(await list('owner'));
 if(!existed){
  const uploaded=await request('owner',base+BUCKET+'/'+key,{method:'POST',bytes:PDF,contentType:'application/pdf'});
  assert.equal(uploaded.ok,true,'Immutable QA upload failed: '+uploaded.status+'; inspect before retry');
 }
 const own=await get('owner');
 assert.equal(own.ok,true,'Owner read failed: '+own.status);
 assert.deepEqual(await body(own),PDF,'Reserved QA key contains unexpected bytes');
 assert.equal(await contains(await list('owner')),true,'Owner list did not include QA object');
 denied(await get('nonowner'),'Unrelated read');
 assert.equal(await contains(await list('nonowner')),false,'Unrelated list exposed QA object');
 denied(await sign('nonowner',30),'Unrelated signing');
 denied(await request('guest',base+'public/'+BUCKET+'/'+key,{method:'GET'}),'Guest public URL');
 if(reviewer){
  const read=await get('candidate');
  assert.equal(read.ok,true,'Independent reviewer read failed');
  assert.deepEqual(await body(read),PDF,'Reviewer bytes mismatch');
  assert.equal(await contains(await list('candidate')),true,'Reviewer list did not include QA object');
 }else{
  denied(await get('candidate'),'Non-admin candidate read');
  denied(await sign('candidate',30),'Non-admin candidate signing');
  assert.equal(await contains(await list('candidate')),false,'Non-admin candidate list exposed QA object');
 }
 async function signed(actor,seconds){
  const response=await sign(actor,seconds);
  assert.equal(response.ok,true,'Authorized signing failed: '+response.status);
  const data=await response.json();
  return resolveStorageSignedUrl(data.signedURL||data.signedUrl,project,BUCKET,key);
 }
 const url=await signed('owner',30);
 const content=await download(url);
 assert.equal(content.ok,true,'Signed download failed: '+content.status);
 assert.deepEqual(await body(content),PDF,'Signed bytes mismatch');
 if(reviewer){
  const reviewed=await download(await signed('candidate',30));
  assert.equal(reviewed.ok,true,'Reviewer signed download failed');
  assert.deepEqual(await body(reviewed),PDF,'Reviewer signed bytes mismatch');
 }
 // Sign a second URL and do not download it before expiry: a previously
 // cached signed response may not prove origin expiry enforcement.
 const expiring=await signed('owner',5);
 await sleep(12000);
 denied(await download(expiring),'Unused expired signed URL');
 console.log('PASS: retained Development Storage upload/reuse, exact bytes, list, read, signing, denial and unused URL expiry.');
 return {created:!existed};
}
module.exports={retainedKey,verifyRetainedStorage};
