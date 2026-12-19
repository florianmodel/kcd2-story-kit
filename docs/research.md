# Research notes

Evidence below distinguishes extracted-data inspection, offline validation and live observations. Live results refer to PC 1.5.6 (build 15693). Other versions and languages need retesting. Use synthetic projects and disposable test environments for reproduction.

## Quest runtime

**Extracted data**

Skald quests are graph nodes. Parent graphs wire trigger inputs to start them. Dialogue sequences expose triggers through dialogue output ports and parent edges. State nodes accept inputs such as SetActive and SetDone. State types define the available names. Objectives combine a state, an Objective definition and a visual node driven by state progress. Quest progress uses the built-in QuestProgress type. Project-level type and objective-value definitions matter for resolution.

**Offline**

Validate port names, state types, localization references and graph connections. Global variables provide a connection between Lua and graph conditions. Direct QuestSystem Lua calls are unreliable in mod scripts. A simulated transition cannot establish engine activation.

**Live**

A generated quest advanced through acceptance and alternative endings. To reproduce, start before acceptance, select the dialogue topic, inspect the journal, finish each route independently and reload at each checkpoint. Check rewards and objective state after reload.

## Checks and epilogues

**Extracted data**

Native dialogue checks use Type=Skillcheck, SkillCheck and SkillCheckType, with Success and Fail children. Entry conditions can gate sequences with ThisSequenceUsed(). Dialogue priority and NPC stats can affect behavior.

**Live**

A successful check advanced the quest. A forced failure ended the conversation while leaving the objective active. Both success and failure displayed reputation notifications even without a Reputation attribute. Actual standing changes remain unverified. After reloading a failed attempt the used choice disappeared and the sole remaining answer ran automatically. An optional post-completion dialogue remained available without reopening the quest or its objective marker.

Reproduce from a pre-check checkpoint with normal difficulty, then repeat with AutoFail in a disposable copy. Reload the failure with normal settings and inspect remaining choices. Measure standing before and after each trial and reload to establish persistence. Natural failure odds and other skill types remain unverified.

## Branches and saves

**Live and offline**

Separate route saves retained completed quest state. An active save restored the objective and dialogue. A failed check could persist its used sequence while the quest stayed active. Inspect decoded quest and objective states alongside visible behavior. Container decoding alone does not establish UI rendering.

Run each branch from the same pre-quest checkpoint, save after acceptance and completion, cold-reload each independently, and inspect rewards, repeat options, actor counts and markers. Preserve existing identifiers when updating a project. A placed actor can retain its previous position in an older save.

## Voice and facial animation

All seven English NPC lines played through the German audio slot on the test installation, including alternate outcomes and the post-quest reply. A previous archive without the level directory mounted successfully but played only ambience. Placing recordings under `dialog/kutnohorsko/<module>/` fixed playback. Use the active audio language for the archive name and verify audible lines on each branch. The player prompts were silent.

The open-pose control held the jaw and lips open on one line per actor. A neutral clip on the following reply kept the mouth closed. Both characters returned to idle. The portable ZIP excludes these test clips and the global lookups.

**Extracted data**

Audio archives contain Ogg files and duration metadata. Lowercase filename-stem CRC32 matched sampled audio hashes. Native facial animation uses separate DBA containers with CAF paths, a facial catalogue and rule mappings. Audio duration metadata and arbitrary lip sidecars did not establish native animation binding.

**Offline**

Validate generated timing against audio length, parse the DBA and check path, catalogue, rule and rig references. A first-match rule lookup produced many ambiguous candidates. Compare embedded CAF names against audio names to resolve candidates.

**Live**

With German audio selected, deliberately exaggerated open and neutral poses produced distinct line-specific playback on tested male and female rigs. Normal generated motion was subtle. The diagnostic confirmed binding for those lines, with the necessity of each global lookup still unresolved. Sparse snapshots and archive mount order alone were inconclusive.

Compare control and diagnostic packs after cold starts with the same speech language and audio. For natural timing, record synchronized video and audio, inspect closed consonants and open vowels, measure onset and drift, and test skips. Global catalogue overrides can conflict with other mods. Keep diagnostic overrides out of releases. See the [voice reference](../kit/voices.md).

## Placement and casting

**Live**

Fixed placement settled near the authored height, but a nearby physical prop obstructed dialogue framing. A revised position gave a talk prompt and clear sampled shots. Reload preserved placement. Relocation tests cannot prove walkable routes.

Use fixed elevation and facing where appropriate, compare logged settled origins, walk up from multiple directions and inspect dialogue framing over time. Nearby lighting origins and navigation seeds do not prove physical clearance or connected navigation.

**Extracted data**

Soul identity, level entity identity, equipment presets and faction relations are separate concerns. Inventory and appearance overrides may interact with equipment rules. Test clothing, weapons, loot, neutrality and combat independently on disposable actors. Matching a soul identifier establishes identity only. See the [runtime reference](../kit/runtime.md).

## Map markers

**Live**

An active objective marker appeared on the map and compass, returned after reload and disappeared on both completed routes. A separate experimental giver marker was not identifiable even after moving the actor away from an obstruction. Overlap and unresolved actors at activation remain possible.

**Offline**

Check objective log Marker references and actor asset resolution separately from ShowMapMarker activation wiring. Matching GUIDs and simulated gates do not prove visibility. Compare a separated actor already present at activation with a late spawn. Inspect both map and compass before acceptance, during progress and after completion.

## Routines

**Extracted data**

Scheduler rows are keyed by level entity GUID, with links through hubs to smart objects. Soul binding is separate. Spawned random events reference scheduler proxies. Links encode time windows, priorities, attraction and repulsion. Untimed links can serve as fallbacks. Copying an entity and its interaction links alone omits scheduler rows.

**Unverified**

Engine selection, proxy binding for arbitrary Lua spawns and new scheduler overrides need live tests. Observe activities over time, including a time boundary, tool use, sleep and interruption, then save and reload. Identity or a matching row alone cannot establish routine execution.

## Level hazards and limits

**Offline**

TriggerArea geometry may reside in a separate binary table keyed by entity GUID. Sample parsing and byte-identical round trips established the record layout, with absolute points and height. Header tag semantics remain unknown. An inline shape is a different mechanism and may not register the same AI area.

Merged-mesh sector samples decode on a 16 m grid in the inspected data. Group counts also occur in terrain data, so deleting records risks desynchronization. In-place scale changes preserve record size, with renderer tolerance and override priority unverified. Group-to-mesh mapping remains unresolved. Ground color resides in monolithic terrain data. Decals offer a narrower approach.

For any proposed level override, first validate binary bounds and round trips offline, then test one disposable sector or area on a fresh level load. Check visual results, collision and logs before expansion. Keep extracted level data out of release packages. No live result is claimed for these binary patch proposals.

## Verification

Run the kit checks and relevant regression tests before a playtest. Offline success establishes structural consistency only. Record game version, language, steps, observed behavior and failed attempts for each new finding. Keep personal paths, identifiers and raw game assets out of shared notes.
