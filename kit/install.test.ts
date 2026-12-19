import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { install, uninstall } from './install.ts';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'kcd-install-'));
  const game = join(root, 'game'), pkg = join(root, 'pkg');
  mkdirSync(join(game, 'mods'), { recursive: true });
  mkdirSync(join(pkg, 'Data'), { recursive: true });
  const manifest = '<kcd_mod><modid>sample</modid><supports><version>1.5.6</version></supports></kcd_mod>';
  writeFileSync(join(game, 'system.cfg'), 'wh_sys_version = "1.5.6"\n');
  writeFileSync(join(pkg, 'mod.manifest'), manifest);
  writeFileSync(join(pkg, 'Data/sample.pak'), 'pak');
  return { root, game, pkg, manifest, clean: () => rmSync(root, { recursive: true, force: true }) };
}

test('install, update and uninstall preserve previous contents outside mods', () => {
  const f = fixture();
  try {
    const mods = join(f.game, 'mods'), target = join(mods, 'sample');
    writeFileSync(join(mods, 'mod_order.txt'), 'other\n');
    mkdirSync(join(mods, 'other'));
    mkdirSync(target);
    writeFileSync(join(target, 'mod.manifest'), f.manifest);
    writeFileSync(join(target, 'user.txt'), 'original');
    install(f.game, f.pkg, 'sample');
    assert.equal(readFileSync(join(target, 'Data/sample.pak'), 'utf8'), 'pak');
    const backups = join(f.game, '.kit-backups');
    const first = readdirSync(backups)[0]!;
    assert.equal(readFileSync(join(backups, first, 'sample/user.txt'), 'utf8'), 'original');
    writeFileSync(join(target, 'edit.txt'), 'edit');
    install(f.game, f.pkg, 'sample');
    writeFileSync(join(target, 'edit2.txt'), 'edit2');
    uninstall(f.game, 'sample');
    assert.equal(existsSync(target), false);
    const saved = readdirSync(backups).map(n => join(backups, n, 'sample'));
    assert.equal(saved.length, 3);
    assert.ok(saved.some(p => existsSync(join(p, 'edit.txt'))));
    assert.ok(saved.some(p => existsSync(join(p, 'edit2.txt'))));
    assert.equal(readFileSync(join(mods, 'mod_order.txt'), 'utf8'), 'other\n');
    assert.ok(existsSync(join(mods, 'other')));
    assert.equal(existsSync(join(f.game, 'Mods')) && process.platform !== 'win32', false);
  } finally { f.clean(); }
});

test('matches another exact version and rejects mismatched or wildcard versions', () => {
  const f = fixture();
  try {
    writeFileSync(join(f.game, 'system.cfg'), 'wh_sys_version = "2.7.11"\n');
    writeFileSync(join(f.pkg, 'mod.manifest'), f.manifest.replace('1.5.6', '2.7.11'));
    install(f.game, f.pkg, 'sample');
    uninstall(f.game, 'sample');
    writeFileSync(join(f.game, 'system.cfg'), 'wh_sys_version = "2.7"\n');
    assert.throws(() => install(f.game, f.pkg, 'sample'), /explicitly support/);
    writeFileSync(join(f.pkg, 'mod.manifest'), f.manifest.replace('1.5.6', '2.7'));
    install(f.game, f.pkg, 'sample');
  } finally { f.clean(); }
});

test('requires the named pak and refuses a different existing manifest id', () => {
  const f = fixture();
  try {
    rmSync(join(f.pkg, 'Data/sample.pak'));
    assert.throws(() => install(f.game, f.pkg, 'sample'), /Missing Data/);
    writeFileSync(join(f.pkg, 'Data/sample.pak'), 'pak');
    mkdirSync(join(f.game, 'mods/sample'));
    writeFileSync(join(f.game, 'mods/sample/mod.manifest'), f.manifest.replace('sample', 'other'));
    assert.throws(() => install(f.game, f.pkg, 'sample'), /manifest id mismatch/);
    assert.equal(existsSync(join(f.game, '.kit-backups')), false);
    assert.match(readFileSync(join(f.game, 'mods/sample/mod.manifest'), 'utf8'), /other/);
  } finally { f.clean(); }
});

test('rejects invalid versions, ids and unmanaged uninstall before writes', () => {
  const f = fixture();
  try {
    assert.throws(() => install(f.game, f.pkg, '../sample'));
    writeFileSync(join(f.pkg, 'mod.manifest'), f.manifest.replace('1.5.6', '1.5.*'));
    assert.throws(() => install(f.game, f.pkg, 'sample'), /without wildcards/);
    writeFileSync(join(f.pkg, 'mod.manifest'), f.manifest);
    writeFileSync(join(f.game, 'system.cfg'), 'wh_sys_version = "1.5.5"');
    assert.throws(() => install(f.game, f.pkg, 'sample'), /version/);
    mkdirSync(join(f.game, 'mods/sample'));
    writeFileSync(join(f.game, 'mods/sample/mod.manifest'), f.manifest);
    assert.throws(() => uninstall(f.game, 'sample'), /unmanaged/);
    assert.equal(existsSync(join(f.game, '.kit-backups')), false);
  } finally { f.clean(); }
});

test('rejects linked package entries without replacing the target', t => {
  const f = fixture();
  try {
    try { symlinkSync(join(f.pkg, 'Data'), join(f.pkg, 'link'), 'junction'); }
    catch { t.skip('Link creation unavailable'); return; }
    mkdirSync(join(f.game, 'mods/sample'));
    writeFileSync(join(f.game, 'mods/sample/keep'), 'safe');
    writeFileSync(join(f.game, 'mods/sample/mod.manifest'), f.manifest);
    assert.throws(() => install(f.game, f.pkg, 'sample'), /Links/);
    assert.equal(readFileSync(join(f.game, 'mods/sample/keep'), 'utf8'), 'safe');
  } finally { f.clean(); }
});
