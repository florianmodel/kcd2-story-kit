import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkWorkspace, compileProject, loadProject, scaffold } from './project.ts';
import { parseQuest } from './schema.ts';
import { compileGraph } from './graph.ts';
import { packMod } from './pack.ts';
import { install, uninstall } from './install.ts';
import { testQuest } from './test-fixture.ts';

function temp(t:TestContext) {
  const root=mkdtempSync(join(tmpdir(),'kit-test-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return root;
}
function seed(root:string) {
  const dir=join(root,'mod','fixture');
  mkdirSync(join(dir,'authoring'),{recursive:true});
  writeFileSync(join(dir,'kit.json'),JSON.stringify({
    id:'fixture',name:'Fixture',author:'Example',description:'Example project',
    version:'1.0.0',supports:['1.5'],languages:['English'],namespace:'nsp_fixture',quests:['intro']
  }));
  writeFileSync(join(dir,'authoring/intro.json'),JSON.stringify(testQuest()));
  return dir;
}

test('dialogue binds the player before each speaker',()=>{
  const q=parseQuest(testQuest());
  const {files}=compileGraph('demo',q);
  for(const s of q.steps) {
    const xml=files.get('demo_talk_'+s.actor)!;
    assert.match(xml,/<Response Role="HENRY" \/>\s*<Response Role="(?!HENRY)/);
  }
});

test('multi-caption replies retain first voice id and validate length',()=>{
  const q=parseQuest(testQuest());
  q.steps[0]!.reply=['Hello.','Wait here.'];
  const voices=compileGraph('demo',q).voices;
  assert.ok(voices.some(v=>v.id==='demo_reply_start' && v.text==='Hello.'));
  assert.ok(voices.some(v=>v.id==='demo_reply_start_part2' && v.text==='Wait here.'));
  q.steps[0]!.reply=['Hello.','x'.repeat(85)];
  assert.throws(()=>parseQuest(q));
});

test('skill checks preserve fallback and failure without progress',()=>{
  const q=parseQuest(testQuest());
  const dialog=()=>compileGraph('demo',parseQuest(q)).files.get('demo_talk_contact')!;
  const before=dialog();
  assert.match(before,/SkillCheck="Medium"/);
  const fail=before.match(/<Sequence Name="fail_pick_finish_press"[^>]*>[\s\S]*?<\/Sequence>/)?.[0];
  assert.ok(fail);
  assert.match(fail,/SkillcheckCondition="Fail"/);
  assert.doesNotMatch(fail,/<Triggers>/);
  assert.doesNotMatch(dialog(), /\bReputation\s*=/);
  q.steps[1]!.choices[0]!.checkDifficulty='AutoFail';
  assert.equal(dialog(),before.replace('SkillCheck="Medium"','SkillCheck="AutoFail"'));
  q.steps[1]!.choices[3]!.checkDifficulty='Easy';
  assert.throws(dialog,/checkDifficulty requires a skill check/);
});

test('branches validate edges, actors, fallback and cycles',()=>{
  function reject(change:(q:ReturnType<typeof testQuest>)=>void, error:RegExp) {
    const q=testQuest(); change(q); assert.throws(()=>parseQuest(q),error);
  }
  reject(q=>q.cast[0]!.place='missing',/missing place/);
  reject(q=>q.cast[1]!.guid=q.cast[0]!.guid,/Duplicate soul/);
  reject(q=>q.steps[0]!.choices[0]!.next='missing',/missing next step/);
  reject(q=>{q.steps[1]!.choices.pop();q.steps[1]!.choices.splice(2,1);},/unconditional way forward/);
  reject(q=>q.steps[1]!.choices[0]!.next='start',/Cycle/);
});

test('voiced dialogue rounds duration and rejects missing recordings',()=>{
  const q=parseQuest(testQuest());
  const timings=new Map(compileGraph('demo',q).voices.map(v=>[v.id,10.208]));
  const graph=compileGraph('demo',q,timings);
  assert.match(graph.module,/VoiceNamespace="true"/);
  assert.match(graph.files.get('demo_talk_guide')!,/ReferenceLength="10.3"/);
  timings.delete('demo_reply_start');
  assert.throws(()=>compileGraph('demo',q,timings),/missing line demo_reply_start/);
});

test('scaffold builds deterministically and installs without director',t=>{
  const root=temp(t);
  assert.deepEqual(checkWorkspace(root),[]);
  const fixture=scaffold('fixture',root);
  const dir=scaffold('my_mod',root);
  assert.deepEqual(checkWorkspace(root),['fixture','my_mod']);
  assert.throws(()=>scaffold('my_mod',root),/EEXIST/);
  assert.throws(()=>scaffold('../escape',root));
  const q=loadProject(dir).quests[0]!.quest;
  assert.notEqual(q.cast[0]!.guid,loadProject(fixture).quests[0]!.quest.cast[0]!.guid);
  const builds=['a','b'].map(n=>{
    const src=join(root,n);
    const {project}=compileProject(dir,src);
    const dest=join(root,'out-'+n);
    packMod(src,dest,project.id,project.languages);
    assert.ok(!existsSync(join(dest,'ipc')));
    return readFileSync(join(dest,'Data/my_mod.pak'));
  });
  assert.deepEqual(builds[0],builds[1]);
  writeFileSync(join(root,'system.cfg'),'wh_sys_version = "1.5.6"\n');
  install(root,join(root,'out-a'),'my_mod');
  assert.deepEqual(readFileSync(join(root,'Mods/my_mod/Data/my_mod.pak')),builds[0]);
  uninstall(root,'my_mod');
  assert.equal(existsSync(join(root,'Mods/my_mod')),false);
  q.cast[0]!.guid=loadProject(fixture).quests[0]!.quest.cast[0]!.guid;
  writeFileSync(join(dir,'authoring/intro.json'),JSON.stringify(q));
  assert.throws(()=>checkWorkspace(root),/both define soul/);
});

test('multiple quests share level definitions and reject duplicate souls',t=>{
  const root=temp(t),dir=seed(root);
  const {project}=loadProject(dir);
  const q=parseQuest(testQuest()); q.id='followup';
  project.quests.push(q.id);
  writeFileSync(join(dir,'kit.json'),JSON.stringify(project));
  writeFileSync(join(dir,'authoring/followup.json'),JSON.stringify(q));
  const src=join(root,'compiled'); compileProject(dir,src);
  const level=readFileSync(join(src,'Quests/fixture/nsp_fixture_level_kutnohorsko.xml'),'utf8');
  assert.match(level,/File="nsp_fixture_intro.xml"/);
  assert.match(level,/File="nsp_fixture_followup.xml"/);
  q.cast[0]!.guid=loadProject(dir).quests[0]!.quest.cast[0]!.guid;
  writeFileSync(join(dir,'authoring/followup.json'),JSON.stringify(q));
  assert.throws(()=>compileProject(dir,join(root,'duplicate')),/already exists/);
});

test('a level resident suppresses the portable actor only with a matching binding', t => {
  const root = temp(t), dir = scaffold('demo',root);
  const q = loadProject(dir).quests[0]!.quest;
  const actor = q.cast[0]!;
  actor.levelResident = true;
  writeFileSync(join(dir,'authoring/intro.json'), JSON.stringify(q));
  const level = join(dir,'Levels/kutnohorsko');
  mkdirSync(level,{recursive:true});
  const data = join(level,'whdata_0');
  const binding = `<Soul version="8"><SharedSoulGuid>${actor.guid}</SharedSoulGuid><Name>nsp_demo_intro_guide</Name></Soul>`;
  writeFileSync(data,binding);
  compileProject(dir,join(root,'local'),{includeLevels:true});
  compileProject(dir,join(root,'portable'));
  const lua = (mode:string) => readFileSync(join(root,mode,'Scripts/Mods/demo.lua'),'utf8');
  assert.doesNotMatch(lua('local'),/nsp_demo_intro_guide/);
  assert.match(lua('portable'),/nsp_demo_intro_guide/);
  writeFileSync(data,binding.replace(actor.guid,q.cast[1]!.guid));
  assert.throws(() => compileProject(dir,join(root,'broken'),{includeLevels:true}),/stale level/);
});

test('handover cancellation and questions reopen the same decision', () => {
  const q = parseQuest(testQuest());
  const step = q.steps[1]!;
  step.questions = [{id:'more',prompt:'Could you explain?',reply:'Of course.'}];
  step.choices.push({...step.choices[1]!,id:'meal',delivery:'food'});
  const {files,module} = compileGraph('demo',parseQuest(q));
  assert.match(files.get('demo_give_pick_finish_meal')!,/CreateIntersectionItemDescriptor/);
  assert.match(files.get('demo_give_pick_finish_bread')!,/CreateItemClassDescriptor/);
  const dialog = files.get('demo_talk_contact')!;
  assert.match(dialog,/Name="fail_pick_finish_meal" EndType="GoTo" GoToDecision="dec_finish"/);
  assert.match(dialog,/Name="question_finish_more" EndType="GoTo" GoToDecision="dec_finish"/);
  assert.doesNotMatch(module,/question_finish_more/);
});

test('epilogues are gated by their outcome and never duplicate a payment', () => {
  const q = parseQuest(testQuest());
  const choice = q.steps[1]!.choices[3]!;
  choice.epilogue = {actor:'guide',prompt:'Finished?',reply:'Yes.'};
  choice.reward = '01 Few beers';
  const {files, voices} = compileGraph('demo',parseQuest(q));
  const followup = files.get('demo_talk_guide')!.match(/<Sequence Name="after_pick_finish_settle"[\s\S]*?<\/Sequence>/)?.[0];
  assert.ok(followup);
  assert.match(followup,/EntryCondition/);
  assert.doesNotMatch(followup,/<Triggers>|01 Few beers/);
  assert.equal(voices.filter(v => v.id === 'demo_after_say_pick_finish_settle').length,1);
});

test('small talk stays independent of quest and objective stage gates', () => {
  const q = parseQuest(testQuest());
  q.cast[1]!.smallTalk = {prompt:'Hello.',reply:'Good day.'};
  q.cast[1]!.enclosedRole = true;
  const {files} = compileGraph('demo',parseQuest(q));
  const aside = files.get('demo_aside_contact')!;
  assert.match(aside,/Name="small_talk"/);
  assert.doesNotMatch(aside,/stage_finish|DEMO_CONTACT_QUEST/);
  const talk = files.get('demo_talk_contact')!;
  assert.match(talk,/Role="DEMO_CONTACT_QUEST"/);
  assert.doesNotMatch(talk,/small_talk/);
});

test('outcome requirements survive a later dialogue and reject invalid choices',()=>{
  const q=parseQuest(testQuest());
  const finish=q.steps[1]!;
  finish.choices[0]!.next='review';
  finish.choices[1]!.next='review';
  finish.choices[3]!.next='review';
  q.steps.push({
    id:'review',actor:'guide',objective:'Report the result',log:'Report back',
    prompt:'What happened?',reply:'Tell me.',
    choices:[
      {id:'report',prompt:'Report it.',reply:'Understood.',next:'$end'},
      {id:'detail',prompt:'Share a detail.',reply:'I see.',next:'$end',
       requires:{step:'finish',choice:'press'}},
    ],
  });
  const graph=compileGraph('demo',parseQuest(q));
  assert.match(graph.files.get('demo_talk_guide')!,/known_finish_press/);
  q.steps[2]!.choices[1]!.requires!.choice='missing';
  assert.throws(()=>parseQuest(q),/reachable earlier objective/);
});
