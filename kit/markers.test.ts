import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditMarkers } from './markers.ts';
import { compileGraph } from './graph.ts';
import { parseQuest } from './schema.ts';
import { testQuest } from './test-fixture.ts';

test('only active objectives request markers, including after failed checks',()=>{
  const q=parseQuest(testQuest());
  const xml=compileGraph('demo',q).files.get('demo_quest')!;
  const logs=xml.match(/<EnumLog\b[^>]*>/g)!;
  assert.deepEqual(logs.filter(log=>log.includes('Marker=') || log.includes('IsTracked=')),[
    '<EnumLog Type="Started" Name="Active" IsTracked="true" Marker="demo_who_contact">',
  ]);
  assert.match(xml,/From="pick_finish_settle" To="SetDone_settle"/);
  assert.match(xml,/From="pick_finish_press" To="SetDone_press"/);
  assert.doesNotMatch(xml,/From="fail_pick_finish_press"/);
});

test('quest giver and actor markers resolve to their own souls',()=>{
  const q=parseQuest(testQuest());
  const graph=()=>compileGraph('demo',q);
  const journal=()=>graph().files.get('demo_quest')!;
  const module=graph().module;
  const guid=q.cast[0]!.guid;
  assert.match(module,/Alias="demo_who_guide"/);
  assert.deepEqual(auditMarkers(journal(),{module,guid}).issues,[]);
  assert.equal(auditMarkers(journal(),{module:module.replace('who_guide','who_contact'),guid}).issues.length,1);
  assert.equal(auditMarkers(journal().replace('questState.None','questState.Done'),{module,guid}).issues.length,1);
  delete q.showQuestGiver;
  assert.doesNotMatch(graph().module,/ShowMapMarker/);
  const audit=auditMarkers(journal());
  assert.deepEqual(audit.issues,[]);
  assert.deepEqual(audit.links.map(l=>[l.marker,l.assetType,l.soulGuids,l.tracked]),
    [['demo_who_contact','SoulAsset',q.cast[1]!.guid,true]]);
  delete q.steps[1]!.markerActor;
  assert.equal(auditMarkers(journal()).links[0]!.tracked,false);
});

test('audit reports missing and duplicate local assets and empty souls',()=>{
  const xml='<Quest><Assets><SoulAsset Name="a"/><SoulAsset Name="a"/></Assets>' +
    '<Objectives><Objective Name="o"><Logs><EnumLog Name="Active" Marker="a"/>' +
    '<EnumLog Name="Other" Marker="missing"/><EnumLog Name="Bad" IsTracked="true"/>' +
    '</Logs></Objective></Objectives></Quest>';
  assert.deepEqual(auditMarkers(xml).issues,[
    'Duplicate quest asset: a','Tracked log without marker: o',
    'Soul marker without shared soul GUID: a','Unresolved quest marker: missing'
  ]);
  assert.throws(()=>auditMarkers('<Quest>'));
});
