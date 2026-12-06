'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { verifyCustomerDiscovery, verifyCustomerFavorites, verifyFavoritesBrowser } = require('./lib/stage6-customer-acceptance.cjs');
const fixtures = { bizA:'11111111-1111-4111-8111-111111111111', publishedOfferId:'22222222-2222-4222-8222-222222222222' };
const roles = { custA:{ userId:'user_MockA' },custB:{ userId:'user_MockB' } };
const title = 'Synthetic offer';
const category = '33333333-3333-4333-8333-333333333333';
const published = { id:fixtures.publishedOfferId,business_id:fixtures.bizA,title,branches:[{city:'QA City',district:'QA District'}] };
const ok = data => ({ok:true,status:200,data});
function model() {
 const rows = {custA:{},custB:{}}; const writes = []; const views = [];
 const rpcResult = async (actor, fn, args) => {
  const kind = fn.replace('wow_set_saved_',''); assert.ok(['offer','business'].includes(kind));
  const target = kind==='offer'?fixtures.publishedOfferId:fixtures.bizA;
  assert.equal(args['p_'+kind+'_id'],target);
  writes.push([actor,kind,args.p_save]);
  if(args.p_save) rows[actor][kind]={id:'44444444-4444-4444-8444-444444444444',user_id:roles[actor].userId,[kind+'_id']:target,created_at:'2026-01-01T00:00:00Z'};
  else delete rows[actor][kind];
  return ok(args.p_save);
 };
 const readSaved = async (actor,kind) => ok(rows[actor][kind]?[rows[actor][kind]]:[]);
 const verifyPage = async (actor,populated) => { views.push([actor,populated]); assert.equal(Boolean(rows[actor].offer&&rows[actor].business),populated); };
 return { rows,writes,views,rpcResult,readSaved,verifyPage };
}
const args = m => ({fixtures,roles,rpcResult:m.rpcResult,readSaved:m.readSaved,verifyPage:m.verifyPage});
test('signed discovery helper checks exact public fixture and filter parameters', async()=>{
 const calls=[];
 const rpcResult=async (actor,fn,p)=>{assert.equal(actor,'guest');calls.push([fn,p]);
 if(fn==='wow_public_get_business')return ok({id:fixtures.bizA,offers:[{id:fixtures.publishedOfferId,title}],categories:[{id:category}]});
 if(fn==='wow_public_list_categories')return ok([{id:category}]);
 if(p.p_query!==title)return ok({total:0,items:[]});
 return ok({items:[{id:fixtures.bizA,offers:[{offer_id:fixtures.publishedOfferId,title}]}]});};
 assert.deepEqual(await verifyCustomerDiscovery({fixtures,published,rpcResult}),{passed:5});
 assert.equal(calls[3][1].p_city,'QA City');assert.equal(calls[3][1].p_district,'QA District');assert.equal(calls[3][1].p_category_id,category);
});
test('discovery rejects wrong result even if HTTP succeeds',async()=>{
 await assert.rejects(verifyCustomerDiscovery({fixtures,published,rpcResult:async()=>ok({id:fixtures.bizA,offers:[]})}),/public business detail failed/);
});
test('favorite lifecycle confirms independent A/B writes, UI callbacks and cleanup',async()=>{
 const m=model();assert.deepEqual(await verifyCustomerFavorites(args(m)),{passed:9,cleanupVerified:true});
 assert.deepEqual(m.rows,{custA:{},custB:{}});assert.deepEqual(m.views,[['custA',true],['custB',false],['custA',false],['custB',true]]);
});
test('nonempty baseline fails without any writes or cleanup',async()=>{
 const m=model();await m.rpcResult('custA','wow_set_saved_offer',{p_offer_id:fixtures.publishedOfferId,p_save:true});m.writes.length=0;
 await assert.rejects(verifyCustomerFavorites(args(m)),/empty baseline failed/);assert.equal(m.writes.length,0);assert.ok(m.rows.custA.offer);
});
test('cross-customer RLS leak is rejected and exact fixtures cleaned',async()=>{
 const m=model();const readSaved=async(actor,kind)=>actor==='custB'&&m.rows.custA[kind]?ok([m.rows.custA[kind]]):m.readSaved(actor,kind);
 await assert.rejects(verifyCustomerFavorites({...args(m),readSaved}),/B cannot see A failed/);assert.deepEqual(m.rows,{custA:{},custB:{}});
});
test('ambiguous write result is not retried and cleanup removes committed row',async()=>{
 const m=model();let first=true;const rpcResult=async(...a)=>{const r=await m.rpcResult(...a);if(first){first=false;throw Error('PRIVATE_SENTINEL');}return r;};
 await assert.rejects(verifyCustomerFavorites({...args(m),rpcResult}),e=>e.message==='Customer favorites: A add and idempotent retry failed');
 assert.deepEqual(m.rows,{custA:{},custB:{}});assert.equal(m.writes.filter(w=>w[2]).length,1);
});
test('browser error is redacted and cleanup still completes',async()=>{
 const m=model();await assert.rejects(verifyCustomerFavorites({...args(m),verifyPage:async()=>{throw Error('PRIVATE_SENTINEL');}}),e=>e.message==='Customer favorites: A populated browser and reload failed');
 assert.deepEqual(m.rows,{custA:{},custB:{}});
});
test('cleanup failures fail closed and remaining cleanup actions are attempted',async()=>{
 const m=model();let failed=false;const rpcResult=async(actor,fn,p)=>{if(!p.p_save&&!failed){failed=true;throw Error('PRIVATE_SENTINEL');}return m.rpcResult(actor,fn,p);};
 // Force an initial UI failure before normal removal; first cleanup write fails.
 await assert.rejects(verifyCustomerFavorites({...args(m),rpcResult,verifyPage:async()=>{throw Error('PRIVATE_SENTINEL');}}),/cleanup failed; reconcile/);
 assert.ok(m.writes.some(w=>w[0]==='custB'&&w[1]==='business'&&!w[2]));
});
test('browser helper checks exact cards in both tabs and reload, closes page',async()=>{
 const seen=[];let reloads=0,closed=0;const origin='http://127.0.0.1:1234';
 const page={goto:async()=>({status:()=>200}),reload:async()=>{reloads++;return{status:()=>200};},url:()=>origin+'/favorites',close:async()=>{closed++;},getByRole:(role,{name,exact})=>({waitFor:async()=>seen.push([role,String(name),exact]),click:async()=>{}})};
 await verifyFavoritesBrowser({context:{newPage:async()=>page},origin,names:{offer:'O',business:'B'},populated:true});
 assert.equal(reloads,1);assert.equal(closed,1);assert.equal(seen.filter(x=>x[1]==='عرض O من B'&&x[2]===true).length,2);assert.equal(seen.filter(x=>x[1]==='متجر B'&&x[2]===true).length,2);
});
test('browser wrong route fails and closes page',async()=>{
 let closed=0;const page={goto:async()=>({status:()=>200}),url:()=> 'http://127.0.0.1:1234/sign-in',close:async()=>{closed++;}};
 await assert.rejects(verifyFavoritesBrowser({context:{newPage:async()=>page},origin:'http://127.0.0.1:1234',names:{offer:'O',business:'B'},populated:true}),/browser checkpoint failed/);assert.equal(closed,1);
});
