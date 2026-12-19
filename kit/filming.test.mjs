import test from 'node:test';
import assert from 'node:assert/strict';
import fengari from 'fengari';
import { frameShot } from './filming.ts';

test('a local shot corrects relative pitch and leaves an unspecified heading in radians', () => {
  const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;
  const state = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(state);
  const shot = frameShot({pitch:-0.547,fov:42});
  const run = lauxlib.luaL_dostring(state, to_luastring(`
    local pitch, yaw, count, fov = -28.547, 1.1, 0
    local dialog, combat = false, false
    System = {
      GetViewCameraAngles=function() return {x=pitch} end,
      SetCVar=function(k,v) assert(k=="cl_fov") fov=v end
    }
    player = {
      human={IsInDialog=function() return dialog end},
      soul={IsInCombatMode=function() return combat end},
      GetWorldAngles=function() return {z=yaw} end,
      SetWorldAngles=function(self, angles)
        pitch=pitch+math.deg(angles.x)
        yaw=angles.z
        count=count+1
      end
    }
    ${shot}
    ${shot}
    assert(math.abs(pitch+0.547)<0.0001 and yaw==1.1 and fov==42)
    ${frameShot({pitch:8,yaw:-45,fov:30})}
    assert(math.abs(pitch-8)<0.0001 and yaw==math.rad(-45) and fov==30)
    dialog=true
    ${shot}
    dialog=false combat=true
    ${shot}
    player=nil
    ${shot}
    assert(count==3 and fov==30)
  `));
  if (run !== lua.LUA_OK) assert.fail(to_jsstring(lua.lua_tostring(state, -1)));
  lua.lua_close(state);
});

test('only bounded numeric shot parameters can enter the Lua snippet', () => {
  for (const bad of [{pitch:NaN},{yaw:Infinity},{fov:0},{yaw:'0)'},{x:20}])
    assert.throws(() => frameShot({pitch:1,fov:38,...bad}));
});
