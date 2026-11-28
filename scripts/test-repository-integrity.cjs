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

test('CI public gates need no secrets; live auth is explicitly isolated', () => {
  const ci=read('.github/workflows/ci.yml');
  assert.match(ci,/pull_request:/);
  assert.match(ci,/pnpm install --frozen-lockfile/);
  assert.match(ci,/scripts\/test-repository-integrity\.cjs/);
  assert.match(ci,/scripts\/test-design-foundation\.cjs/);
  assert.match(ci,/scripts\/verify-ui-v08\.sh/);
  // Ordinary PR/push gates must remain independent of secrets.
  const live = ci.match(/^  merchant-live-clerk-auth:\n[\s\S]*?(?=^  [a-z][a-z0-9-]*:\s*$|(?![\s\S]))/m);
  assert(live, 'Dedicated live-auth job must exist');
  assert.doesNotMatch(ci.replace(live[0], ''), /\$\{\{\s*secrets\./i);
  assert.doesNotMatch(ci, /supabase db push|service_role|deploy:|pull_request_target:/i);
  assert.match(live[0], /if: github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main' && inputs\.run_live_auth == true/);
  assert.match(live[0], /^    environment: wow-merchant-e2e$/m);
  assert.match(live[0], /^      contents: read$/m);
  const refs = [...live[0].matchAll(/\$\{\{\s*secrets\.([A-Z0-9_]+)\s*\}\}/g)].map(m => m[1]).sort();
  assert.deepEqual(refs, [
    'WOW_E2E_CANDIDATE_EMAIL', 'WOW_E2E_CANDIDATE_USER_ID',
    'WOW_E2E_NONOWNER_EMAIL', 'WOW_E2E_NONOWNER_USER_ID',
    'WOW_E2E_OWNER_EMAIL', 'WOW_E2E_OWNER_USER_ID', 'WOW_E2E_TEST_OTP',
  ]);
  const auth = read('scripts/test-merchant-live-auth-playwright.cjs');
  assert.doesNotMatch(auth, /\+clerk_test@|code:\s*['"]\d{6}['"]/i);
  assert.match(auth, /process\.env\.WOW_E2E_TEST_OTP/);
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
