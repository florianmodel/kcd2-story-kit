# Installation and recovery

`install(gameDir, packaged, modId)` checks the mod ID, game version in system.cfg, packaged manifest ID and presence of `Data/<id>.pak`. The version must exactly match a supports entry in major.minor or major.minor.patch form. Wildcards are rejected. A two-part version does not match a three-part version.

Use a clean, separate package directory. Links and junctions in source paths and package entries are rejected. Installation copies the package to a temporary directory under the game directory. An existing same-ID directory must have a matching manifest ID. It is moved intact to a unique backup under `.kit-backups` outside Mods before the staged directory is renamed into place. If the final rename fails, the installer attempts to restore the previous directory. Backups remain available for manual recovery.

Existing Mods casing is preserved. A missing entry in an existing mod_order.txt produces a warning.

`uninstall(gameDir, modId)` requires the kit ownership marker and matching manifest ID. It moves the entire directory, including edits, to a unique backup location. An absent or unmanaged installation is refused.

Neither operation edits saves, other mods or mod_order.txt. The ownership marker is not a security credential. These operations assume no concurrent modification of the relevant directories.

## Isolated playtests

Back up the complete playline and configuration before testing. New autosaves can rotate older saves. Keep a separate copy of any handoff exit save and record which configuration files were absent.

With the game closed, isolate story mods and use a unique temporary sys_user_folder in system.cfg. Copy a clean save into the corresponding Saved Games folder. Verify the full user folder and enabled mods in kcd.log before playing. Check each new save location.

For restart tests a temporary user.cfg can set `wh_sys_AutoLoadLastSave = 1`. Verify the loaded filename in the log. Resting-based native autosaves have been used for testing, but verify consumable counts and save behavior on the target version.

Close the game before restoring the original configuration and mods. Compare the playline with the backup and confirm the original user folder and mod list in a fresh log.
