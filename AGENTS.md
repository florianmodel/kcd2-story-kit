# Working on KCD2 Story Kit

Read [the project overview](README.md) and [the authoring guide](kit/README.md). Work on reusable behavior under `kit/`. Keep story content, game assets, credentials, recordings, save data and generated files out of commits. Use synthetic fixtures for tests.

When a game mechanic is discovered or corrected, report the finding and its implications for authors. Document the game version, reproduction steps, failed approaches and remaining uncertainties in [the research notes](docs/research.md). Distinguish live behavior from extracted data and offline simulations. Update the reusable implementation, regression tests and relevant guide together. Mark incomplete findings as experimental and describe the test needed to confirm them.

Preserve established soul GUIDs and quest state identifiers. Run `npm run check` and test creating and packaging a fresh project. Keep automated tests isolated from game installations, active sessions, credentials and real saves.
