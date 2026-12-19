# Level cloning

Import `cloneLevelObjects` from [index.mjs](index.mjs). It operates on XML strings and returns generated strings and metadata without writing files.

```js
import { cloneLevelObjects, readFromPak } from './kit/level/index.mjs';

const result = cloneLevelObjects({
  xml: readFromPak(pakPath, 'objects_mission0.xml').toString('utf8'),
  linksXml: readFromPak(pakPath, 'waitinglinks.xml').toString('utf8'),
  recipes: [{
    tag: 'donor instance tag',
    anchor: 'EntityClass of anchor',
    newName: 'unique instance name',
    kind: 'fire',
    place: 'meeting',
    to: { x: 1, y: 2, z: 3 },
  }],
  proxyRecipes: [],
  layer: 'editor/layer',
  firstId: 141000,
  reservedIds: [],
  extraXml: '',
});
```

The example requires a locally supplied pakPath and suitable donor data. Coordinates and IDs are illustrative. Recipe order and source entity order determine allocated IDs. The tag is the text inside the final square brackets of each donor entity name.

Optional yawDeg sets the anchor's world yaw. Optional `lateral: { from: { x, y, z }, d }` positions the anchor along its rotated local X axis relative to from. Each recipe is copied before resolving this position.

proxyRecipes contains ordered `{ name, pos: { x, y, z } }` TagPoints. reservedIds protects IDs used by extraXml, which is appended after the proxies. The result contains patched, patchedLinks, clones, proxies, report and addedLength. Waiting links are copied when both endpoints belong to the same cloned instance.

Clone recipes may use linkedTags for tool and helper prefab groups sharing an anchor transform and link map. Inspect original links before selecting groups. Verify animations and usable space in the game. Keep game-derived level overrides out of release packages.

## Daily routines

The [timetable compiler](timetable.mjs) accepts plans such as `0600:wash 0615:work 2200:bed`. The last entry continues through midnight. Supply activity targets and optional capacities. Map activities using the same physical object to one resource, for example `{eat:'fire', cook:'fire'}` with `{fire:1}`. The compiler checks every minute.

Schedules require locally generated level data. Portable placement alone cannot provide these activities. A level resident binding requires the appropriate fixed GUID, soul instance and scheduler hub. Lua resolution of proxy TagPoints cannot be assumed.

Before treating routines as supported, observe the same actor moving to an activity, using a seat or fire, switching to the night schedule and resuming after reload without a duplicate. Matching a GUID establishes identity alone. Keep character names, positions and timetables in the project.
