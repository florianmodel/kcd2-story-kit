import { lstatSync, readdirSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, copyFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve, parse, relative, isAbsolute, sep } from 'node:path';

const marker = '.kit-owner';
const owner = (id: string) => `kcd2-kit-v1\n${id}\n`;
function stat(path: string) {
  try { return lstatSync(path); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw e; }
}
// Check each existing component, including Windows junctions.
function noLinks(path: string): void {
  const absolute = resolve(path);
  const root = parse(absolute).root;
  let current = root;
  for (const part of absolute.slice(root.length).split(/[\\/]+/).filter(Boolean)) {
    current = join(current, part);
    if (stat(current)?.isSymbolicLink()) throw new Error(`Links are forbidden: ${current}`);
  }
}
function checkId(id: string): void {
  if (!/^[a-z][a-z_]*$/.test(id)) throw new Error('Invalid mod id');
}
function manifestId(dir: string): string | undefined {
  const path = join(dir, 'mod.manifest');
  noLinks(path);
  if (!stat(path)?.isFile()) return undefined;
  const matches = [...readFileSync(path, 'utf8').matchAll(/<modid>([^<]*)<\/modid>/g)];
  return matches.length === 1 ? matches[0]?.[1]?.trim() : undefined;
}
function modsDir(game: string): string {
  noLinks(game);
  const matches = readdirSync(game).filter(n => n.toLowerCase() === 'mods');
  if (matches.length > 1) throw new Error('Ambiguous Mods directory');
  const path = join(game, matches[0] ?? 'Mods');
  noLinks(path);
  if (stat(path) && !stat(path)?.isDirectory()) throw new Error('Mods is not a directory');
  return path;
}
function targetDir(mods: string, id: string): string {
  const matches = stat(mods) ? readdirSync(mods).filter(n => n.toLowerCase() === id) : [];
  if (matches.length > 1) throw new Error('Ambiguous mod directory');
  const path = join(mods, matches[0] ?? id);
  noLinks(path);
  if (stat(path) && !stat(path)?.isDirectory()) throw new Error('Mod target is not a directory');
  return path;
}
function copyTree(src: string, dest: string): void {
  for (const name of readdirSync(src)) {
    const from = join(src, name), to = join(dest, name);
    const st = lstatSync(from);
    if (st.isSymbolicLink()) throw new Error(`Links are forbidden: ${from}`);
    if (st.isDirectory()) { mkdirSync(to); copyTree(from, to); }
    else if (st.isFile()) copyFileSync(from, to);
    else throw new Error(`Unsupported file: ${from}`);
  }
}
function backupSlot(game: string, id: string): string {
  const base = join(game, '.kit-backups');
  noLinks(base);
  mkdirSync(base, { recursive: true });
  return join(mkdtempSync(join(base, id + '-')), id);
}
function warnOrder(mods: string, id: string): void {
  const order = join(mods, 'mod_order.txt');
  noLinks(order);
  if (stat(order)?.isFile() && !readFileSync(order, 'utf8').split(/\r?\n/).some(line => line.trim() === id))
    console.warn(`Note: ${order} does not list ${id}.`);
}

export function install(gameDir: string, packaged: string, modId: string): void {
  checkId(modId);
  const game = resolve(gameDir), source = resolve(packaged);
  const gameRelative = relative(source, game);
  if (!gameRelative || (!isAbsolute(gameRelative) && gameRelative !== '..' && !gameRelative.startsWith('..' + sep)))
    throw new Error('Package cannot contain the game directory');
  noLinks(game);
  noLinks(source);
  const cfg = join(game, 'system.cfg');
  noLinks(cfg);
  const versions = [...readFileSync(cfg, 'utf8').matchAll(/^\s*wh_sys_version\s*=\s*"([^"]+)"\s*(?:\r?$)/gm)];
  const version = versions[0]?.[1];
  if (versions.length !== 1 || !version || !/^\d+\.\d+(?:\.\d+)?$/.test(version))
    throw new Error('Invalid installed game version');
  if (manifestId(source) !== modId) throw new Error('Packaged manifest id mismatch');
  const manifest = readFileSync(join(source, 'mod.manifest'), 'utf8');
  const supports = [...manifest.matchAll(/<supports>([\s\S]*?)<\/supports>/g)];
  const body = supports[0]?.[1];
  if (supports.length !== 1 || body === undefined || !/^\s*(?:<version>\d+\.\d+(?:\.\d+)?<\/version>\s*)+$/.test(body) ||
      ![...body.matchAll(/<version>([^<]+)<\/version>/g)].some(m => m[1] === version))
    throw new Error(`Manifest must explicitly support version ${version} without wildcards`);
  const pak = join(source, 'Data', `${modId}.pak`);
  noLinks(pak);
  if (!stat(pak)?.isFile()) throw new Error(`Missing Data/${modId}.pak`);
  if (stat(join(source, marker))) throw new Error('Packaged ownership marker is reserved');
  const mods = modsDir(game), target = targetDir(mods, modId);
  if (stat(target) && manifestId(target) !== modId)
    throw new Error('Existing folder manifest id mismatch');
  warnOrder(mods, modId);
  // Stage outside Mods. No existing installation is moved until copying succeeds.
  const stage = mkdtempSync(join(game, '.kit-stage-'));
  let backup: string | undefined;
  try {
    copyTree(source, stage);
    writeFileSync(join(stage, marker), owner(modId), { flag: 'wx' });
    mkdirSync(mods, { recursive: true });
    if (stat(target)) {
      backup = backupSlot(game, modId);
      renameSync(target, backup);
    }
    try { renameSync(stage, target); }
    catch (e) {
      if (backup && stat(backup)) renameSync(backup, target);
      throw e;
    }
  } finally {
    if (stat(stage)) rmSync(stage, { recursive: true, force: true });
  }
}

export function uninstall(gameDir: string, modId: string): void {
  checkId(modId);
  const game = resolve(gameDir);
  const mods = modsDir(game), target = targetDir(mods, modId);
  const mark = join(target, marker);
  noLinks(mark);
  if (!stat(target)?.isDirectory() || !stat(mark)?.isFile() ||
      readFileSync(mark, 'utf8') !== owner(modId) || manifestId(target) !== modId)
    throw new Error('Refusing to uninstall an unmanaged mod');
  renameSync(target, backupSlot(game, modId));
}
