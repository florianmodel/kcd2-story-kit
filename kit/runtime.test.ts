import test from 'node:test';
import assert from 'node:assert/strict';
import { generateRuntime } from './runtime.ts';

const actor = { id: 'one', guid: '21862025-3136-47d8-8f03-7f0dec195b91', pool: 'nsp_host', female: false, x: 1, y: 2, z: 3, yaw: 90 };

test('generates standalone guarded placement with degree yaw and stable names', () => {
  const lua = generateRuntime('example', [actor, { ...actor, id: 'two', pool: 'woman', female: true }]);
  assert.equal(lua, generateRuntime('example', [actor, { ...actor, id: 'two', pool: 'woman', female: true }]));
  assert.match(lua, /OnGameplayStarted/);
  assert.match(lua, /RPG.GetLocations/);
  assert.match(lua, /location_pritoky/);
  assert.match(lua, /math.rad\(a.yaw\)/);
  assert.match(lua, /yaw=90/);
  assert.match(lua, /nsp_host/);
  assert.match(lua, /Variables.GetGlobal\(marker\) ~= 1/);
  assert.match(lua, /Script.SetTimer/);
  assert.doesNotMatch(lua, /dofile|ExecuteCommand|AddCCommand/);
});

test('rejects ambiguous or invalid inputs', () => {
  assert.throws(() => generateRuntime('', [actor]));
  assert.throws(() => generateRuntime('m', [actor, actor]));
  assert.throws(() => generateRuntime('m', [actor, { ...actor, id: 'two' }]));
  assert.throws(() => generateRuntime('m', [{ ...actor, guid: '"' }]));
  assert.throws(() => generateRuntime('m', [{ ...actor, x: Infinity }]));
});

test('rejects unsafe pool names', () => {
  assert.throws(() => generateRuntime('m', [{ ...actor, pool: '"\n' }]));
});

test('terrain placement is opt-in and names have a single prefix', () => {
  const lua = generateRuntime('m', [{ ...actor, terrain: true }, { ...actor, id: 'two', pool: 'other' }]);
  assert.match(lua, /name="nsp_host"/);
  assert.doesNotMatch(lua, /nsp_nsp_host/);
  assert.match(lua, /name="nsp_other"/);
  assert.match(lua, /terrain=true/);
  assert.match(lua, /terrain=false/);
  assert.match(lua, /pcall\(System.GetTerrainElevation/);
  assert.match(lua, /position = \{x=a.x, y=a.y, z=z\}/);
  assert.throws(() => generateRuntime('m', [actor, { ...actor, id: 'two', pool: 'host' }]));
});
