import test from 'node:test';
import assert from 'node:assert/strict';
import fengari from 'fengari';
import { randomUUID } from 'node:crypto';
import { generateRuntime } from './runtime.ts';

const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;
const actor = {
  id: 'one', guid: randomUUID(),
  pool: 'nsp_demo_host', female: false, x: 2302, y: 1823, z: 12, yaw: 90,
};

const engine = `
entities, globals, timers, listeners, spawns = {}, {}, {}, {}, {}
region = true
pos = {x=2302,y=1823,z=12}
player = {GetWorldPos=function() return pos end}
RPG = {GetLocations=function()
  if not region then return {} end
  return {{GetName=function() return "location_pritoky" end,
    GetPosition=function() return {x=2302.5,y=1823.1} end}}
end}
Variables = {
  GetGlobal=function(k) return globals[k] end,
  SetGlobal=function(k,v) globals[k]=v end
}
System = {
  GetEntityByName=function(n) return entities[n] end,
  GetTerrainElevation=function(p) return 42 end,
  SpawnEntity=function(e)
    spawns[#spawns+1]=e
    entities[e.name]=e
    return e
  end
}
Script = {SetTimer=function(ms, fn)
  assert(ms > 0)
  timers[#timers+1]=fn
end}
UIAction = {RegisterEventSystemListener=function(obj, system, event, method)
  assert(system == "System" and event == "OnGameplayStarted")
  listeners[#listeners+1]=function() obj[method](obj) end
end}
function start() listeners[1]() end
function fire()
  local pending = timers
  timers = {}
  for _, fn in ipairs(pending) do fn() end
end
`;

function harness(t, actors = [actor], compiled) {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  t.after(() => lua.lua_close(L));
  function run(src) {
    const status = lauxlib.luaL_dostring(L, to_luastring(src));
    if (status !== lua.LUA_OK) {
      const error = to_jsstring(lua.lua_tostring(L, -1));
      lua.lua_pop(L, 1);
      assert.fail(error);
    }
  }
  const runtime = compiled ?? generateRuntime('test-mod', actors);
  run(engine);
  // Append to an existing entry chunk, including a preceding local.
  run('local previous = 1\n' + runtime);
  return { run, runtime };
}

test('migration only retires exact-name copies when the designated resident exists', t => {
  const { run } = harness(t, [], generateRuntime('test-mod', [], 'retire = KIT_RETIRE_COPIES'));
  run(`
    local function npc(id,name) return {id=id,class="NPC",GetName=function() return name end} end
    local keep=npc(1,"demo_x")
    local spec={demo_x={guid="level-x",class="NPC"}}
    local all={keep,npc(2,"demo_x"),npc(3,"demo_x"),npc(4,"demo_x_other")}
    System.GetEntitiesByClass=function(c) if c=="NPC" then return all end return {} end
    System.GetEntityByTextGUID=function() return nil end
    System.RemoveEntity=function(id) error("unexpected removal") end
    assert(retire(spec)==0)
    System.GetEntityByTextGUID=function() return all[4] end
    assert(retire(spec)==0)
    System.GetEntityByTextGUID=function(g) assert(g=="level-x") return keep end
    region=false
    assert(retire(spec)==0)
    region=true
    System.RemoveEntity=function(id) assert(id==2 or id==3) end
    assert(retire(spec)==2)
    all={keep,all[4]}
    assert(retire(spec)==0)
  `);
});

test('starts after gameplay, uses degree yaw and keeps saved or dead actors', t => {
  const { run } = harness(t);
  run(`
    assert(#spawns == 0)
    start()
    assert(#spawns == 1 and spawns[1].name == "nsp_demo_host")
    assert(math.abs(spawns[1].orientation.x - 1) < 0.00001)
    assert(spawns[1].class == "NPC" and spawns[1].properties.soulPool == "nsp_demo_host")
    entities.nsp_demo_host.dead = true
    fire()
    start()
    fire()
    assert(#spawns == 1 and entities.nsp_demo_host.dead)
    entities.nsp_demo_host = nil
    fire()
    start()
    fire()
    assert(#spawns == 1, "despawned or dead NPC must not be recreated")
  `);
});

test('older save places on approach; existing unmarked corpse is retained', t => {
  const { run } = harness(t);
  run(`
    pos.x = 0
    start()
    assert(#spawns == 0)
    pos.x = 2302
    entities.nsp_demo_host = {dead=true}
    fire()
    assert(#spawns == 0)
    entities.nsp_demo_host = nil
    fire()
    assert(#spawns == 0)
  `);
});

test('pre-mod save without a marker places once when approaching', t => {
  const { run } = harness(t);
  run(`
    pos.x = 0
    start()
    assert(#spawns == 0 and next(globals) == nil)
    pos.x = 2302
    fire()
    assert(#spawns == 1)
    fire()
    assert(#spawns == 1)
  `);
});

test('save reload restores markers and invalidates old timer callbacks', t => {
  const { run } = harness(t);
  run(`
    start()
    local saved = {}
    for k,v in pairs(globals) do saved[k]=v end
    entities = {}
    globals = saved
    start()
    start()
    fire()
    assert(#spawns == 1, "saved placement must remain consumed")
    assert(#timers == 1, "only the latest generation should rearm")
    fire()
    assert(#timers == 1)
  `);
});

test('wrong region and unavailable APIs never authorize placement', t => {
  const { run } = harness(t);
  run(`
    region = false
    start()
    fire()
    assert(#spawns == 0)
    RPG.GetLocations = function()
      return {{GetName=function() return "location_pritoky" end,
        GetPosition=function() return {x=0,y=0} end}}
    end
    fire()
    assert(#spawns == 0)
    RPG.GetLocations = nil
    fire()
    assert(#spawns == 0)
  `);
});

test('terrain is optional and invalid terrain results fall back to authored z', t => {
  const { run } = harness(t, [
    { ...actor, terrain: true },
    { ...actor, id: 'two', pool: 'nsp_woman', female: true, terrain: true },
    { ...actor, id: 'three', pool: 'nsp_fixed', terrain: false },
  ]);
  run(`
    local calls = 0
    System.GetTerrainElevation = function(p)
      assert(p.x == 2302 and p.y == 1823)
      calls = calls + 1
      if calls == 1 then return 42 end
      error("terrain unavailable")
    end
    start()
    assert(#spawns == 3 and calls == 2)
    assert(spawns[1].position.z == 42)
    assert(spawns[2].name == "nsp_woman" and spawns[2].class == "NPC_Female")
    assert(spawns[2].position.z == 12 and spawns[3].position.z == 12)
  `);
});

test('ambiguous spawn failure does not repeatedly spawn', t => {
  const { run } = harness(t);
  run(`
    local attempts = 0
    System.SpawnEntity = function(e)
      attempts = attempts + 1
      entities[e.name] = e
      error("failure after creation")
    end
    start()
    entities = {}
    fire()
    start()
    fire()
    assert(attempts == 1)
  `);
});

test('unavailable marker storage fails closed', t => {
  const { run } = harness(t);
  run(`
    Variables.SetGlobal = function() end
    start()
    fire()
    assert(#spawns == 0)
    Variables.SetGlobal = function() error("unavailable") end
    fire()
    assert(#spawns == 0)
  `);
});
