# Quest authoring reference

Create a project with `npm run kit -- new demo`. Projects live under `mod/<id>/`. The project configuration is `kit.json` and its ordered `quests` list selects JSON files under `authoring/`. Only listed quests are compiled.

Run `npm run kit -- check demo`, `npm run kit -- build demo` and `npm run kit -- release demo` from the export root. The generated demo uses quest `intro`, steps `start` and `finish`, actors `guide` and `contact`, and namespace `nsp_demo`. It has no speech configuration. Review positions and game compatibility before playtesting.

## Project

| Field | Meaning |
| --- | --- |
| `id`, `namespace` | Lowercase letters and underscores. Choose a globally unique namespace. New projects use `nsp_<id>`. |
| `name`, `author`, `description`, `version` | Package metadata. Use a three-part version. Supply public metadata before publishing. |
| `supports` | Exact game versions in major.minor or major.minor.patch form. |
| `languages` | Text archive language names. Each receives the same authored text until translated separately. |
| `quests` | Unique quest IDs matching filenames without the JSON extension. |
| `levelFile` | Optional level graph basename for local level integration. |
| `externalActors` | Full soul pool names owned by a custom Lua adapter. Omit placement for these actors. |
| `ipc` | Enable the optional companion bridge and director option. |

The kit copies hand-written Scripts, Quests, Libs and Localization into an isolated tree and generates the manifest. A custom `Scripts/Mods/<id>.lua` runs after declarations for `KIT_DIRECTOR`, `KIT_IN_REGION()` and `KIT_CAST[namespace_quest][did]`. Custom adapters must honor the director switch. Raw hot-loading bypasses compilation.

## Quest

Quest, step, choice and place IDs start with a lowercase letter and contain lowercase letters and digits. Keep IDs stable. Text fields are single lines and XML is escaped. The [schema](schema.ts) rejects unknown properties.

- `id`, `title`, `description` define the journal entry.
- `places` contains `id`, `x`, `y`, `z`, optional `yaw` in degrees and optional `terrain`. Terrain sampling defaults to true. Use false for a measured floor height. Check settled position and camera clearance on a save predating placement.
- `cast` contains unique `did`, permanent soul `guid`, `name` and place ID. Generate GUIDs with `node -p "crypto.randomUUID()"`. Use `female: true` for female entities and `talks: false` for background actors.
- Optional cast fields include `cls`, `faction`, `archetype`, `combat`, `voiceGroup`, `preset`, `skald`, `voicePrefix`, `note` and `levelResident`. Use valid game identifiers or supply matching tables. A level resident retains a portable placement fallback when the local binding is unavailable.
- Speakers may configure speech providers as described in the [voice guide](voices.md). Skald voice metadata is independent of recorded speech.
- `steps` requires an introduction and at least one objective. The opening topic is available before activation. A successful introduction activates the first objective. Its objective and log serve as author notes.

### Steps and choices

Each step has `id`, `actor` (cast did), `objective`, `log`, `prompt`, `reply` and choices. Prompts belong to the player and replies to the NPC. Choices contain `id`, `prompt`, `reply`, `next` and optional `completed` journal text. Without completed text the prompt becomes the completion log. Set next to a step ID or `$end`. Branches may reconverge. Cycles, unreachable steps and missing references fail validation.

| Optional field | Effect |
| --- | --- |
| `next: "$leave"` | Exit without progression. Supply only id, prompt, reply and next. |
| `check` | One persuade or intimidate attempt. Intimidation maps to coerce. Keep an unchecked route. |
| `checkDifficulty` | Native difficulty, default Medium. Displayed difficulty also depends on the encounter. |
| `delivery` | Bread or food handover. Use a separate choice for each handover or check. |
| `failure` | Required for checks and deliveries. Failed checks end the conversation. Cancelled or unsuccessful deliveries return to the decision. |
| `reward` | Native currency row. Choose `01 Few beers`, `02 Shoes` or `04 Silver chalice`. Check the amount on your target build. |
| `epilogue` | Terminal choice object with actor, prompt and reply that unlocks a follow-up topic. |
| `requires` | Earlier objective outcome with step and choice IDs. Outcomes persist after branches rejoin. |

Intro and leave choices have no saved objective outcome. Keep an unconditional route forward. A single remaining answer may execute automatically when a topic is reopened after failure. Include a leave choice if the player needs to postpone. Check reputation changes during natural failures before adding penalties.

Replies and failures may be arrays of captions up to 84 characters each. Later captions use suffixes _part2, _part3 and so on. Refresh voice timings after changing the split. Optional step `questions` contain id, prompt and reply and return to the same decision without progression or rewards.

### Interaction and markers

The compiler emits a silent player response before the NPC opening to establish the player role. Preserve it in hand-edited dialogue. A menu prompt alone may leave the player absent from the participant list.

`smallTalk` takes prompt and reply and adds an always available topic without progression. Interaction can still be blocked by engine state. Check interaction, CanTalk and hint state separately at speaking distance. CanTalk alone does not establish interaction availability.

`disableReputationDenial: true` requests a native refusal exemption for the entire actor. Test at low reputation. Experimental `enclosedRole: true` adds a quest-specific role and keeps small talk on the original role. Verify both topics during and after progression.

Experimental `showQuestGiver: true` requests a map marker before activation. A spawned giver may not exist until the player approaches. Provide written directions. Choose at most one marker per objective.

- `markerActor: true` tracks the speaker by shared soul GUID.
- `markerPlace` selects a place for a fixed point in local level builds.
- `markerArea` selects an existing TriggerArea with a matching GUID in the local version 3 trigger area file.

Place and area markers fall back to speaker tracking in portable packages. Verify visibility, movement, restart and cleanup on every ending. A tracked journal entry alone cannot establish map visibility.

Food delivery excludes potions, drinks and the engine bowel type. Cancelled or unsuccessful transfers return to choices. Test empty inventory in game.

## Compatibility

The compiler uses named Skald states, choice completion values and separate active and done quest states. Reordering steps after the introduction keeps names stable. Renaming or deleting states, changing the first step, swapping identities or moving a quest to another namespace can invalidate saves. Test migrations separately.

The kit registers generated STORM sources and uses one patch file per table. Preserve generated markers in hand-written overlays. Generated files with a quest prefix are reserved. Keep one owner per actor. The checker cannot establish walkability, custom inventory recognition or compatibility with other mods.

Local schedules use [timetables](level/timetable.mjs) and require locally generated level data. See the [level guide](level/README.md). Portable packages cannot supply these activities.

A custom migration adapter may call `KIT_RETIRE_COPIES({[exactName]={guid=entityGuid,class="NPC"}})` after load and when the area streams in. Use only unique internal names owned by the mod. Other same-name, same-class NPCs are removed only when the expected level resident resolves. Removed copies lose inventory and combat state. Keep a pre-migration save.

See [runtime behavior](runtime.md) and [installation](install.md) for additional limits.
