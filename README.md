# KCD2 Story Kit

Build branching story quests for **Kingdom Come: Deliverance II** on PC. The kit compiles JSON into Skald quest and dialogue graphs, character tables, localization, Lua placement scripts and installable archives. A packaged quest can run entirely inside the game.

The current target is Kuttenberg on KCD2 1.5.6. This is an unofficial development tool. Supply your own stories, recordings and game installation. This repository starts with no mod projects.

## Build your first project

Use Node.js 24 or newer and npm. The following commands run locally without game files, provider credentials or a running game.

```sh
npm ci
npm run check
npm run kit -- new demo
npm run kit -- check demo
npm run kit -- release demo
```

Open `mod/demo/kit.json` for package metadata and `mod/demo/authoring/intro.json` for the two-step outline. **Replace the placeholder coordinates and text before playing.** Each new project gets fresh character identities. Preserve them across updates so saved characters continue to resolve.

| Command | Result |
| --- | --- |
| `npm run kit -- check` | Validate local projects and check shared identifiers for conflicts |
| `npm run kit -- build demo` | Inspect generated XML and Lua in `build/demo/source/` and packaged files in `build/demo/Mods/demo/` |
| `npm run kit -- release demo` | Create `build/demo/demo-0.1.0.zip` with installation notes |
| `npm run kit -- deploy demo` | Install a local build into the configured game directory |
| `npm run kit -- uninstall demo` | Move a kit-managed installation into the game's backup directory |

Builds replace the previous output for the selected project. Edit the sources under `mod/`. Both `mod/` and `build/` are ignored by Git. Back up your work separately.

## Guides

- [Quest authoring](kit/README.md) covers branching, dialogue, item handovers, persuasion, rewards, epilogues and map markers.
- [Placement and persistence](kit/runtime.md) explains actor ownership, loading and the limits of spawn detection.
- [Voice production](kit/voices.md) covers optional OpenRouter speech, offline providers, audio packaging and local facial diagnostics. Rendering with OpenRouter sends lines to the provider and uses credits.
- [Level tools](kit/level/README.md) covers object cloning, scheduling and local overrides.
- [Installation and recovery](kit/install.md) explains version checks, backups and isolated playtests.
- [Research notes](docs/research.md) separate live game observations from offline checks and open questions.

## Before installing

Close the game, set `KCD2_DIR` to the game directory if needed and back up your saves. Use a disposable playline for testing. Keep credentials in the environment or an untracked `.env` file. Global facial and level overrides are for local experiments only.

The test suite uses synthetic inputs and mocked speech responses. On Windows, setting `TEST_SAPI=1` also exercises installed speech synthesis to a temporary file. The suite cannot verify walkability, facial timing or compatibility with a specific save.
