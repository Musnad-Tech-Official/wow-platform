'use strict';
// Repository integrity: runtime paths, package metadata and public-only configuration.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const exists = p => fs.existsSync(path.join(root,p));

test('three applications have valid Expo resources and public-only env examples', () => {
  for(const app of ['customer','merchant','admin']){
    const cfg = JSON.parse(read('apps/'+app+'/app.json')).expo;
    assert.match(cfg.name,/WOW/);
    assert.equal(cfg.android.adaptiveIcon.backgroundColor,'#FACC15');
    const imgs = [
      cfg.icon,
      cfg.ios.icon,
      cfg.android.adaptiveIcon.foregroundImage,
      cfg.web.favicon,
      cfg.plugins.find(x=>Array.isArray(x)&&x[0]==='expo-splash-screen')[1].image
    ];
    for(const p of imgs) {
      assert(p.startsWith('./assets/'),'Unexpected asset path: '+p);
      assert(exists('apps/'+app+'/'+p.slice(2)),'Missing '+app+' asset '+p);
    }
    assert.equal(cfg.plugins.find(x=>Array.isArray(x)&&x[0]==='expo-splash-screen')[1].backgroundColor,'#FACC15');
    const e=read('apps/'+app+'/.env.example');
    assert.match(e,/EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=/);
    assert.match(e,/EXPO_PUBLIC_SUPABASE_URL=/);
    assert.match(e,/EXPO_PUBLIC_SUPABASE_KEY=/);
    assert.doesNotMatch(e,/service_role|db_password|private_key/i);
  }
});
test('workspace dependencies and declared package entry points actually exist', () => {
  const lock=read('pnpm-lock.yaml');
  assert.match(lock,/lockfileVersion: '9\.0'/);
  const apps=['customer','merchant','admin'];
  for(const app of apps){
    const pkg=JSON.parse(read('apps/'+app+'/package.json'));
    assert.match(pkg.dependencies.expo,/58\.0\./);
    assert.equal(pkg.scripts['reset-project'],undefined);
    assert(!pkg.dependencies['@wow/types']&&!pkg.dependencies['@wow/utils']);
    for(const [name,version] of Object.entries(pkg.dependencies)){
      if(!name.startsWith('@wow/'))continue;
      assert.equal(version,'workspace:*');
      const dir='packages/'+name.split('/')[1];
      assert(exists(dir+'/package.json'),name+' package missing');
      const internal=JSON.parse(read(dir+'/package.json'));
      const main=(internal.main||'./src/index.ts').replace(/^\.\//,'');
      assert(exists(dir+'/'+main),name+' entry missing '+main);
    }
  }
  assert(!exists('packages/types/package.json')&&!exists('packages/utils/package.json'));
  assert.doesNotMatch(lock,/packages\/(?:types|utils)\b|\@wow\/(?:types|utils)/);
});

test('lockfile registry tarball entries have verified integrity', () => {
  const lock = read('pnpm-lock.yaml');
  const resolutions = lock.match(/^\s+resolution: \{[^}\n]+\}$/gm) ?? [];
  const explicitTarballs = resolutions.filter(line => /\btarball:/.test(line));
  for (const resolution of explicitTarballs) {
    assert.match(
      resolution,
      /\bintegrity: sha(?:256|384|512)-[A-Za-z0-9+/]+={0,2}/,
      'Tarball entry must include a verifiable integrity checksum: ' + resolution
    );
  }
  const picker = lock.match(/^  expo-document-picker@58\.0\.5:\n    resolution: \{([^}\n]+)\}/m);
  assert(picker, 'Missing pinned expo-document-picker@58.0.5');
  assert.match(picker[1], /integrity: sha512-[A-Za-z0-9+/]+={0,2}/);
});

// Approved protected job snapshots (canonical LF text, trailing whitespace trimmed).
// A workflow change affecting these jobs requires independent security review.
const protectedCIPolicies = [
  {
    "id": "merchant-live-clerk-auth",
    "input": "run_live_auth",
    "step": "Verify real Clerk sessions, Supabase RLS, and W06 reviewer UI",
    "script": "scripts/test-merchant-live-auth-playwright.cjs",
    "names": [
      "WOW_E2E_CANDIDATE_EMAIL",
      "WOW_E2E_CANDIDATE_USER_ID",
      "WOW_E2E_NONOWNER_EMAIL",
      "WOW_E2E_NONOWNER_USER_ID",
      "WOW_E2E_OWNER_EMAIL",
      "WOW_E2E_OWNER_USER_ID",
      "WOW_E2E_TEST_OTP"
    ],
    "sha256": "6837496dc21373f39fc89edcbd9ca356bf4369e664aed867e57105616cb246e7"
  },
  {
    "id": "stage6-batch1-extended",
    "input": "run_extended_batch1",
    "step": "Execute approved synthetic fixture acceptance",
    "script": "scripts/test-stage6-batch1-matrix-playwright.cjs",
    "names": [
      "WOW_E2E_TEST_OTP",
      "WOW_EXTENDED_FIXTURES_JSON",
      "WOW_EXTENDED_ROLES_JSON"
    ],
    "sha256": "c466565d7cc29522e5a1b0793f8112c5aa38945739d1d9f147e05d7d6a412080"
  }
];
const hashCIBlock = text => require('node:crypto').createHash('sha256').update(text,'utf8').digest('hex');

function parseCanonicalJobs(ci){
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 const lines=ci.replace(/\r\n/g,"\n").split("\n");
 check(!lines.some(l=>/[\r\t]/.test(l)),"Workflow must use canonical spaces and line endings");
 const top=lines.filter(l=>l.length&&!/^[ #]/.test(l));
 const keys=top.map(l=>l.match(/^([a-z-]+):(?: |$)/)?.[1]);
 check(JSON.stringify(keys)===JSON.stringify(["name","on","permissions","concurrency","jobs"]),"Unexpected or duplicate workflow top-level key");
 const start=lines.indexOf("jobs:");
 check(start>=0,"Missing canonical jobs map");
 const jobs=new Map();let current=null;
 for(let i=start+1;i<lines.length;i++){
  const l=lines[i];const m=l.match(/^  ([a-z][a-z0-9-]*):$/);
  if(m){check(!jobs.has(m[1]),"Duplicate workflow job: "+m[1]);current={start:i,lines:[l]};jobs.set(m[1],current);continue}
  if(l.trim()&&!l.trimStart().startsWith("#"))check(current&&/^ {4}\S|^ {5,}\S/.test(l),"Noncanonical job boundary");
  if(current)current.lines.push(l);
 }
 return {lines,jobs};
}

function assertProtectedCI(ci, hash, policies){
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 const {lines,jobs}=parseCanonicalJobs(ci);
 check(!/supabase db push|service_role|deploy:|\bpull_request_target\b/i.test(ci),"Forbidden privileged workflow operation or trigger");
 check(/^  pull_request:\n    branches: \[main\]$/m.test(ci),"Missing main PR gate");
 check(/^  push:\n    branches: \[main\]$/m.test(ci),"Missing main push gate");
 const scopeInput="      extended_rpc_only:\n        description: 'Limit separately authorized extended Batch 1 run to signed RPC checks (requires run_extended_batch1)'\n        required: false\n        type: boolean\n        default: false";
 check(ci.includes("  workflow_dispatch:\n    inputs:\n") && ci.split(scopeInput).length===2 && lines.filter(l=>l.trim()==="extended_rpc_only:").length===1 && ci.indexOf(scopeInput)<ci.indexOf("\npermissions:"),"RPC-only scope must be a single explicit default-false manual input");
 const privacyInput="      extended_privacy_only:\n        description: 'Run only signed privacy acceptance (requires run_extended_batch1)'\n        required: false\n        type: boolean\n        default: false";
 check(ci.split(privacyInput).length===2 && lines.filter(l=>l.trim()==="extended_privacy_only:").length===1 && ci.indexOf(privacyInput)<ci.indexOf("\npermissions:"),"Privacy scope must be a single explicit default-false manual input");
 const lifecycleInput="      extended_lifecycle_only:\n        description: 'Run isolated signed positive lifecycle and fresh uploads (requires run_extended_batch1)'\n        required: false\n        type: boolean\n        default: false";
 check(ci.split(lifecycleInput).length===2 && lines.filter(l=>l.trim()==="extended_lifecycle_only:").length===1 && ci.indexOf(lifecycleInput)<ci.indexOf("\npermissions:"),"Lifecycle scope must be a single explicit default-false manual input");
 const w08Input="      extended_w08_only:\n        description: 'Run fresh signed W08 rating and complaint acceptance (requires run_extended_batch1)'\n        required: false\n        type: boolean\n        default: false";
 check(ci.split(w08Input).length===2 && lines.filter(l=>l.trim()==="extended_w08_only:").length===1 && ci.indexOf(w08Input)<ci.indexOf("\npermissions:"),"W08 scope must be a single explicit default-false manual input");
 const secretLines=new Set();
 for(const policy of policies){
  const job=jobs.get(policy.id);
  check(job,"Missing protected job: "+policy.id);
  const block=job.lines.join("\n").trimEnd();
  // Pin the reviewed complete protected job, not a wildcard exception. Any
  // protected job change requires explicit review of this policy and digest.
  check(hash(block)===policy.sha256,"Protected job changed; security review required: "+policy.id);
  const guard="    if: github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && inputs."+policy.input+" == true";
  check(job.lines.filter(l=>l.startsWith("    if:")).length===1&&job.lines.includes(guard),"Incorrect dispatch guard: "+policy.id);
  check(job.lines.filter(l=>l.startsWith("    environment:")).length===1&&job.lines.includes("    environment: wow-merchant-e2e"),"Incorrect protected environment: "+policy.id);
  check(block.includes("\n    permissions:\n      contents: read\n"),"Missing least privilege permissions: "+policy.id);
  check(block.includes("\n        with:\n          persist-credentials: false\n"),"Checkout must not retain credentials: "+policy.id);
  const step=job.lines.indexOf("      - name: "+policy.step);
  check(step>=0&&job.lines[step+1]==="        env:","Missing authorized secret-bearing step: "+policy.id);
  const found=[];
  let i=step+2;
  for(;i<job.lines.length&&/^ {10}\S/.test(job.lines[i]);i++){
   const m=job.lines[i].match(/^ {10}([A-Z0-9_]+): \$\{\{ secrets\.([A-Z0-9_]+) \}\}$/);
   check(m&&m[1]===m[2],"Noncanonical secret binding: "+policy.id);
   found.push(m[1]);secretLines.add(job.start+i);
  }
  check(JSON.stringify(found.sort())===JSON.stringify(policy.names),"Secret allowlist mismatch: "+policy.id);
  check(/^ {8}run:/.test(job.lines[i]??"")&&block.includes(policy.script),"Unexpected protected command: "+policy.id);
 }
 // Inspect the whole workflow after removing only individually verified binding
 // lines. This rejects bracket notation, indirect secret contexts, global
 // secrets and any third secret-bearing job, not only dot notation.
 for(let i=0;i<lines.length;i++){
  if(!secretLines.has(i))check(!/\bsecrets\b/i.test(lines[i]),"Unexpected secret context at workflow line "+(i+1));
 }
}

function protectedCIMutations(ci){
 const protectedStart=ci.indexOf("  merchant-live-clerk-auth:\n");
 const alterProtected=(from,to)=>ci.slice(0,protectedStart)+ci.slice(protectedStart).replace(from,to);
 const secret="${"+"{ secrets.WOW_E2E_TEST_OTP }}";
 const bracket="${"+"{ secrets['WOW_E2E_TEST_OTP'] }}";
 return [
  ["missing protected job",ci.replace("  stage6-batch1-extended:\n","  changed-job:\n")],
  ["altered dispatch guard",ci.replace("inputs.run_extended_batch1 == true","inputs.run_extended_batch1 == true || true")],
  ["wrong environment",ci.replace("    environment: wow-merchant-e2e","    environment: unprotected")],
  ["RPC scope default enabled",ci.replace("      extended_rpc_only:\n        description: 'Limit separately authorized extended Batch 1 run to signed RPC checks (requires run_extended_batch1)'\n        required: false\n        type: boolean\n        default: false","      extended_rpc_only:\n        description: 'Limit separately authorized extended Batch 1 run to signed RPC checks (requires run_extended_batch1)'\n        required: false\n        type: boolean\n        default: true")],
  ["RPC scope forced",ci.replace("      WOW_EXTENDED_SCOPE: ${{ ((inputs.extended_rpc_only && inputs.extended_privacy_only) || (inputs.extended_rpc_only && inputs.extended_lifecycle_only) || (inputs.extended_privacy_only && inputs.extended_lifecycle_only) || (inputs.extended_rpc_only && inputs.extended_w08_only) || (inputs.extended_privacy_only && inputs.extended_w08_only) || (inputs.extended_lifecycle_only && inputs.extended_w08_only)) && 'invalid' || inputs.extended_w08_only && 'w08' || inputs.extended_lifecycle_only && 'lifecycle' || inputs.extended_privacy_only && 'privacy' || inputs.extended_rpc_only && 'rpc' || 'full' }}","      WOW_EXTENDED_SCOPE: rpc")],
  ["lifecycle scope default enabled",ci.replace("      extended_lifecycle_only:\n        description: 'Run isolated signed positive lifecycle and fresh uploads (requires run_extended_batch1)'\n        required: false\n        type: boolean\n        default: false","      extended_lifecycle_only:\n        description: 'Run isolated signed positive lifecycle and fresh uploads (requires run_extended_batch1)'\n        required: false\n        type: boolean\n        default: true")],
  ["lifecycle scope bypasses authorization",ci.replace("inputs.run_extended_batch1 == true","inputs.extended_lifecycle_only == true")],
  ["W08 scope default enabled",ci.replace("      extended_w08_only:\n        description: 'Run fresh signed W08 rating and complaint acceptance (requires run_extended_batch1)'\n        required: false\n        type: boolean\n        default: false","      extended_w08_only:\n        description: 'Run fresh signed W08 rating and complaint acceptance (requires run_extended_batch1)'\n        required: false\n        type: boolean\n        default: true")],
  ["W08 scope bypasses authorization",ci.replace("inputs.run_extended_batch1 == true","inputs.extended_w08_only == true")],
  ["W08 conflicting scope allowed",ci.replace(" || (inputs.extended_lifecycle_only && inputs.extended_w08_only)","")],
  ["W08 scope export guard lost",ci.replace(" && inputs.extended_w08_only != true","")],
  ["privacy scope default enabled",ci.replace("      extended_privacy_only:\n        description: 'Run only signed privacy acceptance (requires run_extended_batch1)'\n        required: false\n        type: boolean\n        default: false","      extended_privacy_only:\n        description: 'Run only signed privacy acceptance (requires run_extended_batch1)'\n        required: false\n        type: boolean\n        default: true")],
  ["privacy input bypasses authorization",ci.replace("inputs.run_extended_batch1 == true","inputs.extended_privacy_only == true")],
  ["conflicting scopes allowed",ci.replace("((inputs.extended_rpc_only && inputs.extended_privacy_only) || (inputs.extended_rpc_only && inputs.extended_lifecycle_only) || (inputs.extended_privacy_only && inputs.extended_lifecycle_only) || (inputs.extended_rpc_only && inputs.extended_w08_only) || (inputs.extended_privacy_only && inputs.extended_w08_only) || (inputs.extended_lifecycle_only && inputs.extended_w08_only)) && 'invalid' || ","")],
  ["RPC scope skips exports in full mode",ci.replace("        if: inputs.extended_rpc_only != true && inputs.extended_privacy_only != true && inputs.extended_lifecycle_only != true && inputs.extended_w08_only != true","        if: inputs.extended_rpc_only == true")],
  ["privacy scope export guard lost",ci.replace("        if: inputs.extended_rpc_only != true && inputs.extended_privacy_only != true && inputs.extended_lifecycle_only != true && inputs.extended_w08_only != true","        if: inputs.extended_rpc_only != true && inputs.extended_lifecycle_only != true")],
  ["lifecycle scope export guard lost",ci.replace("        if: inputs.extended_rpc_only != true && inputs.extended_privacy_only != true && inputs.extended_lifecycle_only != true && inputs.extended_w08_only != true","        if: inputs.extended_rpc_only != true && inputs.extended_privacy_only != true")],
  ["RPC-only input bypasses original authorization",ci.replace("inputs.run_extended_batch1 == true","inputs.extended_rpc_only == true")],
  ["excess permissions",alterProtected("    permissions:\n      contents: read","    permissions:\n      contents: write")],
  ["extra protected secret",ci.replace("          WOW_EXTENDED_ROLES_JSON:",`          EXTRA: ${secret}\n          WOW_EXTENDED_ROLES_JSON:`)],
  ["moved secret out of protected step",ci.replace("        env:\n          WOW_EXTENDED_ROLES_JSON:","      - name: Unexpected step\n        env:\n          WOW_EXTENDED_ROLES_JSON:")],
  ["global secret",ci.replace("concurrency:\n",`env:\n  EXTRA: ${secret}\nconcurrency:\n`)],
  ["third job secret",ci+`\n  unauthorized-job:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ${secret}\n`],
  ["bracket secret notation",ci+`\n  unauthorized-bracket:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ${bracket}\n`],
  ["duplicate protected job",ci+"\n  merchant-live-clerk-auth:\n    runs-on: ubuntu-latest\n"],
  ["unsafe trigger",ci.replace("  pull_request:\n","  pull_request_target:\n")],
  ["retained checkout credentials",alterProtected("          persist-credentials: false","          persist-credentials: true")]
 ];
}

test('CI public gates need no secrets; both protected jobs are explicitly isolated', () => {
  const ci=read('.github/workflows/ci.yml');
  assert.match(ci,/pull_request:/);
  assert.match(ci,/pnpm install --frozen-lockfile/);
  assert.match(ci,/scripts\/test-repository-integrity\.cjs/);
  assert.match(ci,/scripts\/test-design-foundation\.cjs/);
  assert.match(ci,/scripts\/verify-ui-v08\.sh/);
  assertProtectedCI(ci,hashCIBlock,protectedCIPolicies);
  const auth = read('scripts/test-merchant-live-auth-playwright.cjs');
  assert.doesNotMatch(auth, /\+clerk_test@|code:\s*['"]\d{6}['"]/i);
  assert.match(auth, /process\.env\.WOW_E2E_TEST_OTP/);
});

test('CI protected jobs reject adversarial workflow changes', () => {
  const ci=read('.github/workflows/ci.yml');
  for (const [name,modified] of protectedCIMutations(ci)) {
    assert.notEqual(modified,ci,name+': mutation must change workflow');
    assert.throws(()=>assertProtectedCI(modified,hashCIBlock,protectedCIPolicies),Error,name);
  }
});

test('Codex and Antigravity discover the same focused WOW skills', () => {
  const agents=read('AGENTS.md');
  for (const skill of ['wow-screen-fidelity','wow-data-security','wow-change-verification']) {
    const skillFile='.agents/skills/'+skill+'/SKILL.md';
    assert(exists(skillFile),'Missing '+skillFile);
    const content=read(skillFile);
    assert.match(content,new RegExp('^---\\s*\\nname: '+skill+'\\s*\\n', 'm'),'Missing skill name metadata: '+skill);
    assert.match(content,/^description:\s*Use when\s+.{40,}/m,'Missing trigger description: '+skill);
    assert.match(agents,new RegExp('\\b'+skill+'\\b'),'AGENTS.md must route to '+skill);
  }
});

test('established upstream skills are complete and credited', () => {
  const upstream = {
    'expo-design-system': { directory: 'references', minimum: 2 },
    'vercel-react-native-skills': { directory: 'rules', minimum: 35 },
    'supabase-postgres-best-practices': { directory: 'references', minimum: 30 },
  };
  const agentRules=read('AGENTS.md');
  const notices=read('.agents/THIRD_PARTY_NOTICES.md');
  for (const [skill, item] of Object.entries(upstream)) {
    const root='.agents/skills/'+skill+'/';
    assert(exists(root+'SKILL.md'), 'Missing '+skill+' entry point');
    const content=read(root+'SKILL.md');
    assert.match(content,new RegExp('^name: '+skill+'\\s*$', 'm'));
    assert.match(content,/^description:/m,'Missing discovery description for '+skill);
    assert.match(agentRules,new RegExp(skill));
    assert.match(notices,new RegExp(skill));
    const files=fs.readdirSync(path.join(root,item.directory)).filter(f=>f.endsWith('.md'));
    assert(files.length>=item.minimum,skill+' references incomplete');
  }
});

test('API TypeScript test harnesses resolve RN 0.88 package exports with Node16', () => {
  // A separate test-specific compile used legacy Node10 resolution even while
  // the workspace Bundler-mode typecheck passed. Keep every API compiler in
  // sync so later Customer tests do not rediscover TS7016/TS7006.
  for (const file of [
    'scripts/test-query.cjs',
    'scripts/test-integration.cjs',
    'scripts/test-customer-discovery.cjs',
  ]) {
    const source = read(file);
    assert.match(source, /['"]--module['"]\s*,\s*['"]Node16['"]/,
      file + ': node-executed TypeScript must use Node16 module output');
    assert.match(source, /['"]--moduleResolution['"]\s*,\s*['"]Node16['"]/,
      file + ': React Native types require Node16 package-exports resolution');
    assert.doesNotMatch(source, /['"]--moduleResolution['"]\s*,\s*['"]node['"]/i,
      file + ': never restore deprecated Node10 resolution');
  }
});


test('Stage 7 preflight reports missing and duplicate release configuration without inventing values', () => {
  const {evaluateReleaseConfig,loadConfigs}=require('./check-release-config.cjs');
  const names=['customer','merchant','admin'];
  const configs=Object.fromEntries(names.map((name,i)=>[name,{
    expo:{scheme:name,android:{package:'com.example.'+name},ios:{bundleIdentifier:'com.example.'+name},
      extra:{eas:{projectId:'11111111-2222-4333-8444-55555555555'+i}},web:{output:'single'}},
    eas:{build:{production:{}}}
  }]));
  const complete=evaluateReleaseConfig(configs);
  assert.equal(complete.length,18);
  assert(complete.every(row=>row.status==='PASS'));
  configs.merchant.expo.android.package=configs.customer.expo.android.package;
  configs.admin.eas=null;
  delete configs.admin.expo.extra;
  const incomplete=evaluateReleaseConfig(configs);
  assert.equal(incomplete.filter(row=>row.status==='FAIL').length,2);
  assert.equal(incomplete.filter(row=>row.status==='BLOCKED').length,2);
  const actual=evaluateReleaseConfig(loadConfigs(root));
  assert.equal(actual.length,18);
  assert(actual.every(row=>['PASS','BLOCKED','FAIL'].includes(row.status)));
  // Development CI may pass while release prerequisites are still blocked.
  console.log('Stage 7 static release inventory:', actual.map(row=>row.app+'/'+row.check+'='+row.status).join(', '));
});
