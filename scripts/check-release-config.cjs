'use strict';
// Stage 7 configuration-only preflight. No network, credentials or writes.
// Passing this report is not a release approval, build or deployment.
const fs=require('node:fs');
const path=require('node:path');
const apps=['customer','merchant','admin'];
const reverseDomain=/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function evaluateReleaseConfig(configs){
 const results=[];
 const seen=new Map();
 const record=(app,check,status)=>results.push({app,check,status});
 const unique=(app,check,value,valid)=>{
  if(!valid){record(app,check,'BLOCKED');return;}
  const key=check+':'+String(value).toLowerCase();
  if(seen.has(key)){
   record(app,check,'FAIL');
   const previous=results.find(r=>r.app===seen.get(key)&&r.check===check);
   previous.status='FAIL';
  }else{seen.set(key,app);record(app,check,'PASS');}
 };
 for(const app of apps){
  const {expo={},eas=null}=configs[app]||{};
  unique(app,'scheme',expo.scheme,typeof expo.scheme==='string'&&/^[a-z][a-z0-9+.-]*$/.test(expo.scheme));
  unique(app,'android-package',expo.android?.package,reverseDomain.test(expo.android?.package||''));
  unique(app,'ios-bundle-identifier',expo.ios?.bundleIdentifier,reverseDomain.test(expo.ios?.bundleIdentifier||'')&&!expo.ios?.bundleIdentifier?.includes('_'));
  unique(app,'eas-project-id',expo.extra?.eas?.projectId,uuid.test(expo.extra?.eas?.projectId||''));
  record(app,'web-spa-output',expo.web?.output==='single'?'PASS':'BLOCKED');
  const production=eas?.build?.production;
  record(app,'eas-production-build-profile',production&&typeof production==='object'&&!Array.isArray(production)?'PASS':'BLOCKED');
 }
 return results;
}
function loadConfigs(root){
 const read=(file)=>JSON.parse(fs.readFileSync(file,'utf8'));
 return Object.fromEntries(apps.map(app=>{
  const dir=path.join(root,'apps',app);
  const easPath=path.join(dir,'eas.json');
  return [app,{expo:read(path.join(dir,'app.json')).expo,eas:fs.existsSync(easPath)?read(easPath):null}];
 }));
}
if(require.main===module){
 const root=path.resolve(__dirname,'..');
 const results=evaluateReleaseConfig(loadConfigs(root));
 console.table(results);
 const remaining=results.filter(r=>r.status!=='PASS').length;
 console.log('Static release configuration: '+(results.length-remaining)+'/'+results.length+' PASS; '+remaining+' unresolved.');
 console.log('Separate gates: provider ownership, signing, production services, deployment, restore, monitoring, physical devices and final acceptance.');
 if(process.argv.includes('--require-ready')&&remaining)process.exitCode=1;
}
module.exports={evaluateReleaseConfig,loadConfigs};
