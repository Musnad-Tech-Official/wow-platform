'use strict';
// New, explicitly selected Development-only W08 scope. Caller owns fresh
// lifecycle creation and finally-pause; this module never touches old fixtures.
const {resolveStorageSignedUrl}=require('./resolve-storage-signed-url.cjs');
const {assertStorageDenied}=require('./stage6-retained-storage.cjs');
const PROJECT='https://jfqmdnffqwkqevdhmtfi.supabase.co';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTORS=['owner','nonowner','custA','custB','admViewer','admReviewer'];
const ok=r=>r?.ok===true&&r.status>=200&&r.status<300;
const id=r=>ok(r)&&typeof r.data==='string'&&UUID.test(r.data);
const invalid=r=>r?.ok===false&&r.status===400&&r.code==='22023';
const denied=r=>r?.ok===false&&[401,403].includes(r.status)&&r.code==='42501';
const hidden=r=>ok(r)&&r.data===null;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const isSafe=(value,markers)=>value!==undefined&&markers.every(marker=>!JSON.stringify(value).includes(marker));

async function runObservedW08({roles,fixtures,probeNamespace,project,businessId,offerId,versionId,branchId,
 rpcResult,requestStorage,download,proof,setPhase=()=>{},log=()=>{}}){
 const passed=[];
 let phase='configuration';
 const mark=name=>{phase=name;setPhase('W08: '+name);};
 const check=(name,condition)=>{mark(name);if(!condition)throw Error('W08 assertion failed');passed.push(name);log('PASS: W08 '+name);};
 const call=(actor,method,body)=>rpcResult(actor,method,body);
 const requireId=r=>{if(!id(r))throw Error('Invalid W08 identifier');return r.data;};
 const scan=async(actor,method,match)=>{
  const found=[];
  for(let offset=0;offset<=10000;offset+=100){
   const r=await call(actor,method,{p_limit:100,p_offset:offset});
   if(!ok(r)||!Array.isArray(r.data)||r.data.length>100)throw Error('W08 list response invalid');
   found.push(...r.data.filter(match));
   if(r.data.length<100)return found;
  }
  throw Error('W08 list pagination indeterminate');
 };
 const ratings=actor=>scan(actor,'wow_get_my_ratings',r=>r.offer_id===offerId);
 const complaints=actor=>scan(actor,'wow_get_my_complaints',r=>r.offer_id===offerId);
 const rating=(conformity,stars)=>({p_offer_id:offerId,p_conformity:conformity,p_experience_stars:stars});
 const moderation=(ratingId,status)=>({p_rating_id:ratingId,p_status:status,p_reason:'WOW QA synthetic moderation reason'});
 const note='WOW QA private reviewer note '+probeNamespace;
 const marker='WOW QA private customer description '+probeNamespace;
 const merchantMessage='WOW QA private proprietor response '+probeNamespace;
 const requestMessage='WOW QA request to proprietor '+probeNamespace;
 const publicOutcome='WOW QA synthetic resolution '+probeNamespace;
 const tag='WOW QA lifecycle '+probeNamespace;
 const bucket='wow-complaint-evidence',base='/storage/v1/object/';
 const bytesMatch=async res=>{if(!res.ok)return false;const bytes=new Uint8Array(await res.arrayBuffer());return bytes.length===proof.length&&bytes.every((v,i)=>v===proof[i]);};
 const sign=async(actor,key)=>requestStorage(actor,base+'sign/'+bucket+'/'+key,{method:'POST',json:{expiresIn:30}});
 const upload=async(actor,key)=>{
  const r=await requestStorage(actor,base+bucket+'/'+key,{method:'POST',bytes:proof,contentType:'application/pdf'});
  if(!r.ok)throw Error('W08 upload failed');
  return bytesMatch(await requestStorage(actor,base+'authenticated/'+bucket+'/'+key,{method:'GET'}));
 };
 const signedBytes=async(actor,key)=>{
  const r=await sign(actor,key);if(!r.ok)return false;
  const j=await r.json();return bytesMatch(await download(resolveStorageSignedUrl(j.signedURL||j.signedUrl,project,bucket,key)));
 };
 try{
  if(project!==PROJECT||! /^\d{1,24}:\d{1,8}$/.test(probeNamespace||'')||
   ACTORS.some(a=>!/^user_[A-Za-z0-9]+$/.test(roles?.[a]?.userId||''))||
   new Set(ACTORS.map(a=>roles[a].userId)).size!==ACTORS.length||
   ![businessId,offerId,versionId,branchId,fixtures?.bizA,fixtures?.bizASecond,fixtures?.bizB].every(x=>UUID.test(x||''))||
   new Set([businessId,offerId,versionId,branchId,fixtures.bizA,fixtures.bizASecond,fixtures.bizB]).size!==7||
   [fixtures.publishedOfferId,fixtures.pendingOfferVersionId,fixtures.draftOfferVersionId,fixtures.brA1,fixtures.brA2].some(x=>x&&[offerId,versionId,branchId].includes(x))||
   !proof?.length||typeof rpcResult!=='function'||typeof requestStorage!=='function'||typeof download!=='function')throw Error('W08 scope invalid');
  mark('fresh-scope');
  const owner=await call('owner','wow_merchant_list_accessible_businesses',{});
  const other=await call('nonowner','wow_merchant_list_accessible_businesses',{});
  const pub=await call('guest','wow_public_get_offer',{p_offer_id:offerId});
  check('fresh-tagged-business-and-offer',ok(owner)&&Array.isArray(owner.data)&&
   owner.data.filter(x=>x.id===businessId&&x.name===tag&&x.status==='approved'&&x.owner_user_id===roles.owner.userId).length===1&&
   ok(other)&&Array.isArray(other.data)&&!other.data.some(x=>x.id===businessId)&&
   ok(pub)&&pub.data?.id===offerId&&pub.data.business_id===businessId&&pub.data.title===tag);
  for(const [actor,role] of [['admViewer','viewer'],['admReviewer','reviewer']]){
   mark('role-'+actor);const r=await call(actor,'wow_admin_get_effective_role',{});check('role-'+actor,ok(r)&&r.data===role);
  }
  mark('empty-fresh-activity');
  check('empty-fresh-activity',(await ratings('custA')).length===0&&(await ratings('custB')).length===0&&
   (await complaints('custA')).length===0&&(await complaints('custB')).length===0);
  mark('assessment-targets');
  const assess=purpose=>call('custA','wow_customer_get_assessment_offer',{p_offer_id:offerId,p_purpose:purpose});
  const ar=await assess('rating'),ac=await assess('complaint');
  check('assessment-targets',ok(ar)&&ar.data?.id===offerId&&ar.data.offer_version_id===versionId&&equal(ar.data.branches,[])&&
   ok(ac)&&ac.data?.id===offerId&&ac.data.offer_version_id===versionId&&ac.data.branches?.some(x=>x.id===branchId));
  mark('invalid-rating');check('invalid-rating',invalid(await call('custA','wow_rate_offer',rating('could_not_verify',5))));
  mark('concurrent-rating');
  const rr=await Promise.all([call('custA','wow_rate_offer',rating('matches',5)),call('custA','wow_rate_offer',rating('matches',5))]);
  const ratingId=requireId(rr[0]);
  check('concurrent-rating-one-id',id(rr[1])&&rr[1].data===ratingId);
  const row=await ratings('custA');check('one-rating-persisted',row.length===1&&row[0].id===ratingId&&row[0].offer_version_id===versionId&&row[0].conformity==='matches'&&row[0].experience_stars===5&&row[0].moderation_status==='normal');
  mark('second-customer-rating');const second=requireId(await call('custB','wow_rate_offer',rating('could_not_verify',null)));
  const bRows=await ratings('custB');
  check('second-customer-rating-isolated',second!==ratingId&&bRows.length===1&&bRows[0].id===second&&bRows[0].experience_stars===null);
  mark('viewer-rating-denied');check('viewer-rating-denied',denied(await call('admViewer','wow_admin_moderate_rating',moderation(ratingId,'excluded'))));
  mark('reviewer-rating-moderation');
  check('reviewer-rating-under-review',requireId(await call('admReviewer','wow_admin_moderate_rating',moderation(ratingId,'under_review')))===ratingId);
  check('reviewer-rating-excluded',requireId(await call('admReviewer','wow_admin_moderate_rating',moderation(ratingId,'excluded')))===ratingId);
  check('rating-edit-id-stable',requireId(await call('custA','wow_rate_offer',rating('does_not_match',2)))===ratingId);
  const edited=await ratings('custA');
  check('rating-edit-preserves-moderation',edited.length===1&&edited[0].moderation_status==='excluded'&&edited[0].conformity==='does_not_match'&&edited[0].experience_stars===2&&
   !Object.hasOwn(edited[0],'moderation_reason')&&!Object.hasOwn(edited[0],'moderated_by_user_id'));
  check('reviewer-rating-restored',requireId(await call('admReviewer','wow_admin_moderate_rating',moderation(ratingId,'normal')))===ratingId&&
   (await ratings('custA')).some(x=>x.id===ratingId&&x.moderation_status==='normal'));
  const complaintArgs={p_offer_id:offerId,p_offer_version_id:versionId,p_branch_id:branchId,p_complaint_type:'price_mismatch',
   p_description:marker,p_incident_at:null,p_private_evidence_keys:[]};
  mark('invalid-complaint');check('invalid-complaint',invalid(await call('custA','wow_submit_complaint',{...complaintArgs,p_description:'short'})));
  mark('new-complaint');const complaintId=requireId(await call('custA','wow_submit_complaint',complaintArgs));
  const getAdmin=actor=>call(actor,'wow_admin_get_complaint',{p_complaint_id:complaintId});
  const getMerchant=actor=>call(actor,'wow_merchant_get_complaint',{p_complaint_id:complaintId});
  const customerRows=await complaints('custA');
  check('complaint-persisted-on-exact-version',customerRows.length===1&&customerRows[0].id===complaintId&&
   customerRows[0].offer_version_id===versionId&&customerRows[0].branch_id===branchId&&customerRows[0].status==='new'&&customerRows[0].description===marker);
  check('cross-customer-complaint-hidden',(await complaints('custB')).length===0);
  check('foreign-merchant-complaint-hidden',hidden(await getMerchant('nonowner')));
  const merchant=await getMerchant('owner');
  check('owner-redacted-complaint',ok(merchant)&&merchant.data?.id===complaintId&&merchant.data.is_owner===true&&isSafe(merchant.data,[marker,roles.custA.userId]));
  const ckey='complaints/'+roles.custA.userId+'/'+complaintId+'/qa-w08-'+probeNamespace.replace(':','-')+'-customer.pdf';
  const mkey='complaints/'+roles.owner.userId+'/'+complaintId+'/qa-w08-'+probeNamespace.replace(':','-')+'-merchant.pdf';
  mark('customer-evidence-upload');check('customer-evidence-upload',await upload('custA',ckey));
  const attach={p_complaint_id:complaintId,p_storage_key:ckey};
  check('foreign-customer-attach-denied',denied(await call('custB','wow_attach_complaint_evidence',attach)));
  const attached=await call('custA','wow_attach_complaint_evidence',attach);
  check('customer-evidence-attached',ok(attached)&&attached.data===true);
  const duplicate=await call('custA','wow_attach_complaint_evidence',attach);
  check('duplicate-evidence-not-repeated',ok(duplicate)&&duplicate.data===false);
  const reviewer=await getAdmin('admReviewer'),viewer=await getAdmin('admViewer');
  check('reviewer-exact-evidence',ok(reviewer)&&reviewer.data?.complaint?.id===complaintId&&equal(reviewer.data.complaint.private_evidence_keys,[ckey]));
  check('viewer-evidence-redacted',ok(viewer)&&viewer.data?.complaint?.id===complaintId&&viewer.data.complaint.private_evidence_count===1&&isSafe(viewer.data,[ckey]));
  check('reviewer-customer-proof-download',await signedBytes('admReviewer',ckey));
  for(const actor of ['admViewer','custB','owner']){
   mark('customer-proof-denied-'+actor);await assertStorageDenied(await sign(actor,ckey),'W08 private customer proof');check('customer-proof-denied-'+actor,true);
  }
  const statusArgs=(status,outcome=null)=>({p_complaint_id:complaintId,p_status:status,p_note:note,p_public_outcome:outcome});
  mark('viewer-complaint-decision-denied');check('viewer-complaint-decision-denied',denied(await call('admViewer','wow_admin_update_complaint',statusArgs('investigating'))));
  check('direct-waiting-denied',invalid(await call('admReviewer','wow_admin_update_complaint',statusArgs('waiting'))));
  check('reviewer-investigating',requireId(await call('admReviewer','wow_admin_update_complaint',statusArgs('investigating')))===complaintId);
  const reply={p_complaint_id:complaintId,p_message:merchantMessage,p_evidence_keys:[]};
  check('unsolicited-reply-denied',invalid(await call('owner','wow_merchant_respond_complaint',reply)));
  mark('concurrent-request');
  const request={p_complaint_id:complaintId,p_message:requestMessage};
  const requests=await Promise.all([call('admReviewer','wow_admin_request_merchant_response',request),call('admReviewer','wow_admin_request_merchant_response',request)]);
  check('concurrent-request-only-one',requests.filter(id).length===1&&requests.filter(invalid).length===1);
  const waiting=await getMerchant('owner');
  check('waiting-visible-without-private-note',ok(waiting)&&waiting.data?.status==='waiting'&&
   waiting.data.updates?.filter(u=>u.kind==='request_info'&&u.message===requestMessage&&u.visibility==='proprietor_safe').length===1&&isSafe(waiting.data,[note,marker,ckey]));
  check('foreign-owner-reply-denied',denied(await call('nonowner','wow_merchant_respond_complaint',reply)));
  mark('merchant-proof-upload');check('merchant-proof-upload',await upload('owner',mkey));
  mark('concurrent-reply');
  const response={...reply,p_evidence_keys:[mkey]};
  const replies=await Promise.all([call('owner','wow_merchant_respond_complaint',response),call('owner','wow_merchant_respond_complaint',response)]);
  check('concurrent-reply-only-one',replies.filter(id).length===1&&replies.filter(invalid).length===1);
  const adminAfter=await getAdmin('admReviewer');
  check('response-resumes-investigation',ok(adminAfter)&&adminAfter.data?.complaint?.status==='investigating'&&
   adminAfter.data.updates?.filter(u=>u.kind==='merchant_response'&&u.message===merchantMessage&&equal(u.private_evidence_keys,[mkey])).length===1);
  check('reviewer-merchant-proof-download',await signedBytes('admReviewer',mkey));
  mark('customer-merchant-proof-denied');await assertStorageDenied(await sign('custA',mkey),'W08 private merchant proof');check('customer-merchant-proof-denied',true);
  mark('close-complaint');check('close-complaint',requireId(await call('admReviewer','wow_admin_update_complaint',statusArgs('closed',publicOutcome)))===complaintId);
  const closed=await complaints('custA');
  check('customer-safe-closure',closed.length===1&&closed[0].id===complaintId&&closed[0].status==='closed'&&closed[0].public_outcome===publicOutcome&&
   isSafe(closed[0],[note,merchantMessage,requestMessage,ckey,mkey,roles.owner.userId,roles.admReviewer.userId]));
  check('closed-reply-denied',invalid(await call('owner','wow_merchant_respond_complaint',response)));
  check('closed-reopen-denied',invalid(await call('admReviewer','wow_admin_update_complaint',statusArgs('investigating'))));
  return {passed};
 }catch{throw Error('W08: '+phase+' failed');}
}
module.exports={runObservedW08};
