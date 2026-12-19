import { Buffer } from 'node:buffer';

type Actor = { id: string; guid: string; pool: string; female: boolean; x: number; y: number; z: number; yaw: number; terrain?: boolean };

// Fixed-width decimal escapes also work on Lua versions without hex escapes.
function literal(s: string): string {
  return '"' + Array.from(Buffer.from(s, 'utf8'), b =>
    b >= 32 && b <= 126 && b !== 34 && b !== 92
      ? String.fromCharCode(b)
      : '\\' + String(b).padStart(3, '0')).join('') + '"';
}

export function generateRuntime(modId: string, actors: Actor[], adapter = ''): string {
  if (!modId) throw new Error('Empty mod ID');
  const pools = new Set<string>();
  const names = new Set<string>();
  const ids = new Set<string>();
  const rows = actors.map(a => {
    if (!a.id || !/^[a-zA-Z0-9_]+$/.test(a.pool) || ids.has(a.id) || pools.has(a.pool)) throw new Error('Invalid or duplicate actor ID or pool');
    if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(a.guid)) throw new Error('Invalid soul GUID');
    if (![a.x, a.y, a.z, a.yaw].every(Number.isFinite)) throw new Error('Non-finite placement');
    ids.add(a.id);
    pools.add(a.pool);
    const name = a.pool.startsWith('nsp_') ? a.pool : 'nsp_' + a.pool;
    if (names.has(name)) throw new Error('Duplicate spawned name');
    names.add(name);
    return `{name=${literal(name)}, guid=${literal(a.guid)}, pool=${literal(a.pool)}, class=${literal(a.female ? 'NPC_Female' : 'NPC')}, x=${a.x}, y=${a.y}, z=${a.z}, yaw=${a.yaw}, terrain=${a.terrain === true}}`;
  });
  const ns = 'AK_' + Buffer.from(modId).toString('hex');
  return `local function KIT_IN_REGION()
  if not RPG or not RPG.GetLocations then return false end
  local locations = RPG.GetLocations()
  if type(locations) ~= "table" then return false end
  for _, location in ipairs(locations) do
    if location:GetName() == "location_pritoky" then
      local q = location:GetPosition()
      return q and math.abs(q.x - 2302.5) < 2 and math.abs(q.y - 1823.1) < 2
    end
  end
  return false
end
-- Explicit opt-in for mods migrating scripted actors to permanent level residents.
local function KIT_RETIRE_COPIES(residents)
  if not KIT_IN_REGION() or not System.GetEntityByTextGUID or not System.GetEntitiesByClass
    or not System.RemoveEntity then return 0 end
  local removed = 0
  for _, cls in ipairs({"NPC","NPC_Female"}) do
    for _, e in ipairs(System.GetEntitiesByClass(cls) or {}) do
      local name = e:GetName()
      local spec = residents[name]
      if spec and spec.class == cls and e.id then
        local keep = System.GetEntityByTextGUID(spec.guid)
        if keep and keep.id and keep.id ~= e.id and keep:GetName() == name and keep.class == cls then
          System.RemoveEntity(e.id)
          removed = removed + 1
        end
      end
    end
  end
  return removed
end
${adapter}
do -- Standalone authored NPC placement
local key = "${ns}"
local rt = _G[key]
if rt then return end
rt = {}
_G[key] = rt
local actors = {
${rows.join(',\n')}
}
local function tick()
  -- Unknown level or unavailable APIs must never authorize spawning.
  if not KIT_IN_REGION() or not System or not System.SpawnEntity
    or not System.GetEntityByName or not Variables or not Variables.GetGlobal
    or not Variables.SetGlobal or not player then return end
  local p = player:GetWorldPos()
  if not p then return end
  for _, a in ipairs(actors) do
    -- Only place near the player so the destination can stream in.
    local dx, dy = p.x - a.x, p.y - a.y
    if dx*dx + dy*dy < 60*60 then
      pcall(function()
        local marker = a.name .. "_placed"
        local existing = System.GetEntityByName(a.name)
        if existing then
          Variables.SetGlobal(marker, 1)
          return
        end
        if Variables.GetGlobal(marker) == 1 then return end
        -- Record intent first: an ambiguous spawn failure must not resurrect an NPC.
        Variables.SetGlobal(marker, 1)
        if Variables.GetGlobal(marker) ~= 1 then return end
        local f = math.rad(a.yaw)
        local z = a.z
        if a.terrain and System.GetTerrainElevation then
          local ok, height = pcall(System.GetTerrainElevation, {x=a.x, y=a.y, z=0})
          if ok and type(height) == "number" and height == height
            and height > -math.huge and height < math.huge then z = height end
        end
        System.SpawnEntity({
          class = a.class, name = a.name,
          position = {x=a.x, y=a.y, z=z},
          orientation = {x=math.sin(f), y=math.cos(f), z=0},
          properties = {guidSharedSoulId=a.guid, soulPool=a.pool}
        })
      end)
    end
  end
end
function rt:OnGameplayStarted()
  self.generation = (self.generation or 0) + 1
  local generation = self.generation
  local function poll()
    if rt.generation ~= generation then return end
    pcall(tick)
    if Script and Script.SetTimer then pcall(Script.SetTimer, 2000, poll) end
  end
  poll()
end
if UIAction and UIAction.RegisterEventSystemListener then
  pcall(UIAction.RegisterEventSystemListener, rt, "System", "OnGameplayStarted", "OnGameplayStarted")
end
end
`;
}
