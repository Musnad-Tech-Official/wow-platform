'use strict';
// Development-only positive journey. The operator must arm a deadline fallback
// restoring exact QA roles AND pausing the exact run-tagged synthetic business.
// No DELETE, no service-role key, no existing business mutations.
const {createHash,randomUUID}=require('node:crypto');
const {resolveStorageSignedUrl}=require('./resolve-storage-signed-url.cjs');
const {assertStorageDenied}=require('./stage6-retained-storage.cjs');
const {runObservedW08}=require('./stage6-w08-positive.cjs');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PNG=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082','hex');
const PROJECT='https://jfqmdnffqwkqevdhmtfi.supabase.co';
const actors=['owner','nonowner','admViewer','admReviewer','custA'];
const ok=r=>r?.ok===true&&r.status>=200&&r.status<300;
const denied=r=>r?.ok===false&&[401,403].includes(r.status)&&r.code==='42501';
const invalid=r=>r?.ok===false&&r.status===400&&r.code==='22023';
const uuid=r=>ok(r)&&typeof r.data==='string'&&UUID.test(r.data);
const hidden=r=>ok(r)&&r.data===null;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function syntheticPdf(){
 const stream='BT /F1 12 Tf 40 100 Td (WOW QA ONLY - synthetic evidence, not a legal document) Tj ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 150] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream'];
 let pdf='%PDF-1.4\n', offsets=[0];
 for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';}
 const xref=Buffer.byteLength(pdf);
 pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return Buffer.from(pdf);
}
async function runObservedLifecycle({roles,fixtures,probeNamespace,project,rpcResult,requestStorage,download,extension=null,setPhase=()=>{},log=()=>{}}){
 let phase='lifecycle: configuration',businessId=null,paused=false,created=false;
 const passed=[];
 const mark=n=>{phase='lifecycle: '+n;setPhase(phase);};
 const check=(name,condition)=>{if(!condition)throw Error('Lifecycle assertion failed');passed.push(name);log('PASS: lifecycle '+name);};
 const call=(actor,method,body)=>rpcResult(actor,method,body);
 const mustId=r=>{if(!uuid(r))throw Error('Invalid lifecycle identifier');return r.data;};
 const tag='WOW QA lifecycle '+probeNamespace;
 const pathToken=n=>createHash('sha256').update('wow-lifecycle-v1:'+probeNamespace+':'+n).digest('hex').slice(0,48);
 const proof=syntheticPdf();
 const storageBase='/storage/v1/object/';
 const exact=async(res,bytes)=>res.ok&&Buffer.from(await res.arrayBuffer()).equals(bytes);
 const upload=async(bucket,key,bytes,mime)=>{
  const r=await requestStorage('owner',storageBase+bucket+'/'+key,{method:'POST',bytes,contentType:mime});
  if(!r.ok)throw Error('Upload failed');
  return exact(await requestStorage('owner',storageBase+'authenticated/'+bucket+'/'+key,{method:'GET'}),bytes);
 };
 const readSigned=async(actor,bucket,key,bytes)=>{
  const r=await requestStorage(actor,storageBase+'sign/'+bucket+'/'+key,{method:'POST',json:{expiresIn:30}});
  if(!r.ok)return false;
  const j=await r.json(), url=resolveStorageSignedUrl(j.signedURL||j.signedUrl,project,bucket,key);
  return exact(await download(url),bytes);
 };
 const doc=(key)=>({storageKey:key,name:'WOW QA synthetic evidence.pdf',size:proof.length,mimeType:'application/pdf',isPrimaryRequirement:true});
 const verification=(id,decision,submission,refs,reason=null)=>({p_verification_id:id,p_decision:decision,p_reason:reason,p_expected_submission_id:submission,p_expected_evidence_refs:refs});
 const offerGet=id=>call('guest','wow_public_get_offer',{p_offer_id:id});
 const businessGet=()=>call('guest','wow_public_get_business',{p_business_id:businessId});
 const getScope=actor=>call(actor,'wow_merchant_list_accessible_businesses',{});
 const mediaGet=id=>call('guest','wow_public_get_offer_media',{p_offer_id:id});
 const publicHidden=async id=>{const media=await mediaGet(id);return hidden(await offerGet(id))&&hidden(await businessGet())&&ok(media)&&same(media.data,[]);};
 try{
  if(extension!==null&&extension!=='w08')throw Error('Unknown lifecycle extension');
  if(extension==='w08'&&(!/^user_[A-Za-z0-9]+$/.test(roles?.custB?.userId||'')||actors.some(k=>roles[k]?.userId===roles.custB.userId)))throw Error('W08 second customer scope invalid');
  if(project!==PROJECT||!/^\d{1,24}:\d{1,8}$/.test(probeNamespace||'')||actors.some(k=>!/^user_[A-Za-z0-9]+$/.test(roles?.[k]?.userId||''))||new Set(actors.map(k=>roles[k].userId)).size!==actors.length||![fixtures?.bizA,fixtures?.bizASecond,fixtures?.bizB].every(x=>UUID.test(x||''))||new Set([fixtures.bizA,fixtures.bizASecond,fixtures.bizB]).size!==3)throw Error('Scope invalid');
  mark('role-window');
  for(const [actor,role] of [['admViewer','viewer'],['admReviewer','reviewer']]){const r=await call(actor,'wow_admin_get_effective_role',{});check('role-'+actor,ok(r)&&r.data===role);}
  mark('owner-scope');
  const own=await getScope('owner'),other=await getScope('nonowner');
  check('exact-owner-scope',ok(own)&&Array.isArray(own.data)&&own.data.some(x=>x.id===fixtures.bizA&&x.owner_user_id===roles.owner.userId)&&own.data.some(x=>x.id===fixtures.bizASecond&&x.owner_user_id===roles.owner.userId)&&!own.data.some(x=>x.name===tag||x.id===fixtures.bizB)&&ok(other)&&Array.isArray(other.data)&&other.data.some(x=>x.id===fixtures.bizB&&x.owner_user_id===roles.nonowner.userId)&&!other.data.some(x=>x.id===fixtures.bizA));
  const categories=await call('owner','wow_get_offer_eligible_categories',{p_business_id:fixtures.bizA});
  check('existing-eligible-category',ok(categories)&&Array.isArray(categories.data)&&categories.data.length===1&&UUID.test(categories.data[0].id));
  const cat=categories.data[0].id;
  mark('new-business');
  businessId=mustId(await call('owner','wow_create_business_with_category',{p_name:tag,p_description:'Development synthetic acceptance only',p_requested_category_id:cat}));
  if([fixtures.bizA,fixtures.bizASecond,fixtures.bizB].includes(businessId))throw Error('Existing fixture returned');
  const scope=await getScope('owner');
  check('new-business-draft',ok(scope)&&Array.isArray(scope.data)&&scope.data.filter(x=>x.id===businessId&&x.name===tag&&x.owner_user_id===roles.owner.userId&&x.status==='draft'&&x.requested_category_id===cat).length===1);
  created=true;
  check('draft-public-hidden',hidden(await businessGet()));
  const branch=mustId(await call('owner','wow_create_branch',{p_business_id:businessId,p_name:'QA primary',p_city:'QA synthetic city',p_address_line:'QA synthetic test address'}));
  check('primary-created',UUID.test(branch));
  mark('initial-upload');
  const key='business-verifications/'+businessId+'/'+roles.owner.userId+'/'+pathToken('business-proof')+'.pdf';
  check('fresh-business-evidence-upload',await upload('wow-verification-evidence',key,proof,'application/pdf'));
  check('representative-save',(await call('owner','wow_save_business_representative_draft',{p_business_id:businessId,p_name:'QA Synthetic Representative',p_role:'owner',p_evidence_storage_key:key,p_evidence_file_name:'WOW QA synthetic evidence.pdf',p_evidence_file_size:proof.length,p_evidence_content_type:'application/pdf'})).data===true);
  check('evidence-save',(await call('owner','wow_save_business_verification_draft_evidence',{p_business_id:businessId,p_documents:[doc(key)]})).data===true);
  const docs=await call('owner','wow_get_business_verification_draft_evidence',{p_business_id:businessId});
  check('evidence-roundtrip',ok(docs)&&Array.isArray(docs.data)&&docs.data.length===1&&docs.data[0].storageKey===key&&docs.data[0].size===proof.length);
  mark('initial-submit');
  const submit={p_business_id:businessId,p_branch_id:branch,p_request_type:'initial',p_evidence_refs:[key]};
  check('foreign-submit-denied',denied(await call('nonowner','wow_submit_business_verification',submit)));
  check('missing-evidence-denied',invalid(await call('owner','wow_submit_business_verification',{...submit,p_evidence_refs:[key.replace(pathToken('business-proof'),pathToken('absent-proof'))]})));
  const vid=mustId(await call('owner','wow_submit_business_verification',submit));
  const pending=await getScope('owner');
  check('initial-submitted',ok(pending)&&pending.data.some(x=>x.id===businessId&&x.status==='pending_review'));
  mark('initial-review');
  const read=await call('admReviewer','wow_admin_get_business_verification',{p_verification_id:vid});
  check('reviewer-exact-evidence',ok(read)&&read.data?.business_id===businessId&&read.data.branch_id===branch&&read.data.request_type==='initial'&&read.data.status==='submitted'&&same(read.data.evidence_refs,[key])&&read.data.submission_history?.length===1&&UUID.test(read.data.submission_history[0].id));
  const submission=read.data.submission_history[0].id;
  const viewer=await call('admViewer','wow_admin_get_business_verification',{p_verification_id:vid});
  check('viewer-evidence-redacted',ok(viewer)&&viewer.data?.id===vid&&same(viewer.data.evidence_refs,[])&&viewer.data.evidence_count===1&&!JSON.stringify(viewer.data).includes(key));
  check('reviewer-downloads-actual-proof',await readSigned('admReviewer','wow-verification-evidence',key,proof));
  check('viewer-approval-denied',denied(await call('admViewer','wow_admin_decide_business_verification_checked',verification(vid,'approved',submission,[key]))));
  const stale=await call('admReviewer','wow_admin_decide_business_verification_checked',verification(vid,'approved',randomUUID(),[key]));
  check('stale-review-denied',stale?.ok===false&&stale.status===409&&stale.code==='PT409');
  check('initial-approved',mustId(await call('admReviewer','wow_admin_decide_business_verification_checked',verification(vid,'approved',submission,[key])))===vid);
  const approved=await getScope('owner');
  check('approved-business',ok(approved)&&approved.data.some(x=>x.id===businessId&&x.status==='approved'));
  check('approved-still-hidden-without-offer',hidden(await businessGet()));
  mark('category-and-logo');
  check('category-assigned',mustId(await call('admReviewer','wow_admin_set_business_categories',{p_business_id:businessId,p_category_ids:[cat],p_primary_category_id:cat,p_reason:'QA isolated lifecycle category'}))===businessId);
  const logo=businessId+'/'+roles.owner.userId+'/'+pathToken('business-image')+'.png';
  check('fresh-business-image',await upload('wow-business-media',logo,PNG,'image/png'));
  const rev=mustId(await call('owner','wow_submit_profile_revision',{p_business_id:businessId,p_branch_id:null,p_patch:{logo_url:logo}}));
  check('reviewer-logo-download',await readSigned('admReviewer','wow-business-media',logo,PNG));
  check('profile-image-approved',mustId(await call('admReviewer','wow_admin_decide_profile_revision',{p_revision_id:rev,p_decision:'approved',p_reason:null}))===rev);
  mark('new-offer');
  check('trial-before-offer-denied',invalid(await call('owner','wow_activate_business_trial',{p_business_id:businessId})));
  const request=randomUUID(),offer=mustId(await call('owner','wow_create_offer_once',{p_business_id:businessId,p_request_id:request}));
  check('offer-idempotency',mustId(await call('owner','wow_create_offer_once',{p_business_id:businessId,p_request_id:request}))===offer);
  const start=new Date(Date.now()-3600000).toISOString(),end=new Date(Date.now()+3600000).toISOString();
  const payload={title:tag,description:'QA synthetic offer only',offer_kind:'product',category_id:cat,original_price:150,final_price:100,currency:'YER',starts_at:start,ends_at:end,items:[{item_type:'product',name:'QA synthetic item'}],branches:[branch]};
  const version=mustId(await call('owner','wow_save_offer_draft',{p_offer_id:offer,p_payload:payload}));
  check('reference-price-proof-required',invalid(await call('owner','wow_submit_offer',{p_offer_id:offer})));
  const image=businessId+'/'+version+'/'+roles.owner.userId+'/'+pathToken('offer-image')+'.png';
  const offerProof='offer-verifications/'+businessId+'/'+roles.owner.userId+'/'+pathToken('offer-proof')+'.pdf';
  check('fresh-offer-image',await upload('wow-offer-media',image,PNG,'image/png'));
  check('fresh-offer-proof',await upload('wow-verification-evidence',offerProof,proof,'application/pdf'));
  const mediaArgs={p_version_id:version,p_storage_key:image,p_item_id:null,p_alt_text:'QA synthetic cover',p_is_cover:true,p_sort_order:0};
  const media=mustId(await call('owner','wow_attach_offer_media',mediaArgs));
  check('attachment-idempotency',mustId(await call('owner','wow_attach_offer_media',mediaArgs))===media);
  check('offer-proof-saved',(await call('owner','wow_save_offer_evidence_draft',{p_offer_id:offer,p_documents:[doc(offerProof)]})).data===true);
  const hiddenMedia=await mediaGet(offer);
  check('draft-media-hidden',ok(hiddenMedia)&&same(hiddenMedia.data,[]));
  mark('offer-review');
  check('offer-submitted',mustId(await call('owner','wow_submit_offer',{p_offer_id:offer}))===version);
  check('reviewer-offer-image-download',await readSigned('admReviewer','wow-offer-media',image,PNG));
  check('reviewer-offer-proof-download',await readSigned('admReviewer','wow-verification-evidence',offerProof,proof));
  const privateSign=await requestStorage('custA',storageBase+'sign/wow-verification-evidence/'+offerProof,{method:'POST',json:{expiresIn:30}});
  await assertStorageDenied(privateSign,'Customer private offer proof');
  check('customer-private-proof-denied',true);
  check('offer-approved',mustId(await call('admReviewer','wow_admin_decide_offer',{p_version_id:version,p_decision:'approved',p_reason:null}))===version);
  check('no-trial-no-publication',await publicHidden(offer));
  mark('trial-publication');
  const trial=mustId(await call('owner','wow_activate_business_trial',{p_business_id:businessId}));
  check('trial-idempotency',mustId(await call('owner','wow_activate_business_trial',{p_business_id:businessId}))===trial);
  const billing=await call('owner','wow_get_business_billing',{p_business_id:businessId}),t=billing.data?.subscriptions?.[0];
  check('exact-trial-30-days',ok(billing)&&billing.data.has_publication_entitlement===true&&billing.data.subscriptions.length===1&&t.id===trial&&t.kind==='trial'&&t.status==='active'&&Date.parse(t.ends_at)-Date.parse(t.starts_at)===30*86400000);
  const pub=await offerGet(offer),biz=await businessGet(),images=await mediaGet(offer);
  check('public-offer',ok(pub)&&pub.data?.id===offer&&pub.data.title===tag&&Number(pub.data.final_price)===100&&!JSON.stringify(pub.data).includes(offerProof));
  check('public-business-logo',ok(biz)&&biz.data?.id===businessId&&biz.data.logo_url===logo&&biz.data.branches?.some(x=>x.id===branch));
  check('public-offer-media',ok(images)&&images.data?.length===1&&images.data[0].key===image&&images.data[0].is_cover===true);
  check('public-signed-media-download',await readSigned('guest','wow-offer-media',image,PNG));
  // Explicit extension only: preserve original lifecycle scope and its 50 checks.
  let w08=null;
  if(extension==='w08'){
   mark('W08 extension');
   w08=await runObservedW08({roles,fixtures,probeNamespace,project,businessId,offerId:offer,versionId:version,branchId:branch,rpcResult,requestStorage,download,proof,
    setPhase:n=>{phase=n;setPhase(n);},log});
  }
  mark('pause-and-postflight');
  const pause=await call('owner','wow_set_business_pause',{p_business_id:businessId,p_pause:true});
  check('owner-pause',ok(pause)&&pause.data===true);
  paused=true;
  check('paused-business-hidden',await publicHidden(offer));
  for(const [actor,role] of [['admViewer','viewer'],['admReviewer','reviewer']]){const r=await call(actor,'wow_admin_get_effective_role',{});check('post-role-'+actor,ok(r)&&r.data===role);}
  return extension==='w08'?{passed,w08}: {passed};
 } catch {throw Error(phase+' failed');}
 finally{
  // Never modify an identifier unless positively verified as the newly created,
  // run-tagged QA business. Ambiguous creation is reconciled by the operator.
  if(created&&!paused){
   try{const r=await call('owner','wow_set_business_pause',{p_business_id:businessId,p_pause:true});if(!ok(r)||r.data!==true)throw Error('pause');log('PASS: lifecycle failure-path pause');}
   catch{setPhase('lifecycle: cleanup pause');throw Error('Lifecycle cleanup pause failed; operator reconciliation required');}
  }
 }
}
module.exports={runObservedLifecycle,syntheticPdf};
