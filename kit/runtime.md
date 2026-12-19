# Standalone placement

`generateRuntime` emits a scoped Lua block for appending to an existing entry file. Supply one unique globally namespaced soul pool and actor ID per actor, world coordinates and yaw in degrees. Entity names equal the pool and receive an `nsp_` prefix when absent. Pools contain only ASCII letters, digits and underscores. Keep pools stable across releases. The mod ID isolates the listener namespace.

With `terrain: true`, placement uses System.GetTerrainElevation at the coordinates. The supplied z is the fallback if the API is unavailable or returns an invalid height.

## Behavior and limitations

Placement uses the Kuttenberg region heuristic and a 60 m horizontal radius. A timer checks again as the player moves. An existing named entity is retained, including a corpse. A global marker is written before spawning and prevents later attempts even if the entity streams out or dies. A save predating the mod has no marker, so placement occurs on approach. Normal placement retains existing entities. The optional migration helper can remove duplicate copies. See [the migration notes](README.md#compatibility).

The region heuristic cannot guarantee the active level if the engine returns locations from every map. Strict isolation requires a verified active-level API. Dynamic global persistence, timer closure support and stream timing require in-game verification. If required APIs are unavailable, placement is skipped.

A failed or interrupted spawn after marking may require an earlier save to retry. An older save containing an unloaded NPC without its marker cannot be distinguished from an unplaced actor. Engine persistence and streaming may affect results.

## Dialogue and saves

Named quest states and choice outcomes persist through the game save system. Keep quest, actor and state identifiers stable. Hot-loading bypasses normal compilation and does not establish cold-start or save compatibility. Test activation, branching, restart, streaming and completion using isolated saves.

The optional director bridge is controlled by the project configuration and director switch. Standalone mods must work with the bridge disabled. Custom Lua adapters must respect the switch.

See the [authoring reference](README.md) for dialogue and marker options and [installation](install.md) for isolated testing.

## Local filming

[frameShot](filming.ts) produces a Lua block for a local filming helper. Specify pitch, optional world yaw and vertical field of view in degrees. Run once in ordinary first person on a copied profile. The helper changes player orientation and cl_fov. Record and restore previous values after the take. It skips dialogue and combat and adds no hooks or shots to the package.

Pitch is relative to the live view. The helper subtracts the current pitch before converting to radians. Yaw may settle several degrees off target. Wait for the field of view to settle and inspect the frame before recording.
