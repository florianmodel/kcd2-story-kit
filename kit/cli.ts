import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkWorkspace, compileProject, scaffold, workspace } from './project.ts';
import { install, uninstall } from './install.ts';
import { packMod } from './pack.ts';
import { modId } from './schema.ts';
import { renderVoices } from './voice.ts';
import { renderOpenRouter } from './openrouter.ts';
import { facialClips, voicePack } from './voice-pack.ts';
import { localFacialPack } from './facial-pack.ts';
import { buildStoredZip } from './zip.ts';

const help = `npm run kit -- <command>
  new <id>                     Create a blank project with fresh soul IDs
  check [id]                   Compile and validate one or all projects
  build <id> [--director] [--levels] [--voice=English] [--local-facials]
  release <id> [--voice=English]  Static ZIP without local level overrides
  voices <id> <sapi|openrouter|provider> [--visemes]  Render NPC lines (OpenRouter uses credits)
  deploy <id> [--director] [--levels] [--voice=English]
  uninstall <id>               Move a kit installation to the backup folder`;
const output = join(workspace, 'build');
const owner = '.kit-output';
const game = process.env.KCD2_DIR || 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\KingdomComeDeliverance2';

function publish(stage: string, id: string) {
  const dest = join(output, id);
  const old = join(stage, 'previous');
  const next = join(stage, 'next');
  writeFileSync(join(next, owner), id);
  if (existsSync(dest)) {
    if (lstatSync(dest).isSymbolicLink() || !existsSync(join(dest, owner)) || readFileSync(join(dest, owner), 'utf8') !== id)
      throw new Error('Refusing to overwrite an unmanaged build folder: ' + dest);
    renameSync(dest, old);
  }
  try { renameSync(next, dest); }
  catch (error) {
    if (existsSync(old)) renameSync(old, dest);
    throw error;
  }
  return dest;
}

function release(dir: string, id: string, version: string, supports: string[], starts: string[]) {
  const root = join(dir, 'Mods', id);
  const entries = readdirSync(root, {recursive: true, withFileTypes: true}).filter(d => d.isFile()).map(d => {
    const file = join(d.parentPath, d.name);
    return {path: relative(dir,file).split(sep).join('/'), data: readFileSync(file)};
  }).sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  entries.push({path:'README.txt',data:Buffer.from(`${id} ${version} for KCD2 PC ${supports.join(', ')}
Free development build. Keep a separate save from before installation.
With the game closed, copy Mods/${id} into the game Mods folder.
If you use mod_order.txt, list ${id}. No companion, DLL or AI key required.
Move the mod folder out of Mods to uninstall. Restore the pre-mod save.

${starts.join('\n\n')}
`)});
  writeFileSync(join(dir, id + '-' + version + '.zip'), buildStoredZip(entries));
}

export function main(args: string[]) {
  const [command, selected, ...rest] = args;
  if (!command || command === '--help') return console.log(help);
  if (!selected && command === 'check') {
    const ids = checkWorkspace();
    if (!ids.length) console.log('No local projects. Run npm run kit -- new demo to get started.');
    for (const id of ids) main(['check', id]);
    return;
  }
  if (!selected || !['new','check','build','release','deploy','uninstall','voices'].includes(command)) throw new Error(help);
  const id = modId.parse(selected);
  const flags = ['build','deploy'].includes(command) ? ['--director','--levels'] : [];
  const voice = rest.find(f => /^--voice=[A-Z][a-z]+$/.test(f));
  if (command === 'build' && voice) flags.push('--local-facials');
  if (voice && ['build','release','deploy'].includes(command)) flags.push(voice);
  if (command === 'voices' ? !(rest.length === 1 || (rest.length === 2 && rest[1] === '--visemes'))
      : rest.some(f => !flags.includes(f))) throw new Error(help);
  if (command === 'new') return console.log('Created ' + scaffold(id));
  if (command === 'uninstall') {
    uninstall(game, id);
    return console.log('Moved ' + id + ' to ' + join(game, '.kit-backups'));
  }
  const options = {director:rest.includes('--director'), includeLevels:rest.includes('--levels'), voiceLanguage:voice?.slice(8)};
  mkdirSync(output, {recursive:true});
  if (lstatSync(output).isSymbolicLink()) throw new Error('Unexpected build link');
  const stage = mkdtempSync(join(output, '.stage-'));
  try {
    const next = join(stage, 'next');
    mkdirSync(next);
    const src = join(next, 'source');
    const {project,voices,levels,starts} = compileProject(join(workspace,'mod',id), src, options);
    if (project.id !== id) throw new Error('Folder and project id disagree');
    console.log(`${id}: ${project.quests.length} quest(s), ${voices.length} NPC lines, validated`);
    if (command === 'check') return;
    if (command === 'voices') {
      const out = join(output, 'voices', id);
      if (rest[0] === 'openrouter')
        return renderOpenRouter(voices,out,{visemes:rest[1] === '--visemes'})
          .then(() => console.log('Rendered ' + join(out,'manifest.json')));
      renderVoices(voices, out, rest[0]!, {visemes:rest[1] === '--visemes'});
      return console.log('Rendered ' + join(out,'manifest.json'));
    }
    if (levels) console.warn('Local level overrides included. These may conflict with other mods. Do not redistribute.');
    else if (options.includeLevels) console.warn('No local Levels folder. Packaging without level overrides.');
    const packaged = join(next, 'Mods', id);
    packMod(src, packaged, id, project.languages, {includeLevels:levels, ipc:options.director});
    if (options.voiceLanguage) {
      const rendered = join(output,'voices',id);
      voicePack(voices,rendered,join(packaged,'Localization',options.voiceLanguage + '.pak'));
      if (rest.includes('--local-facials')) {
        const clips = facialClips(voices,rendered);
        localFacialPack(game,options.voiceLanguage,clips,join(packaged,'Data',id+'_facials.pak'));
        console.warn('Local facial index override. Do not distribute or combine with another facial index.');
      }
      console.warn('Experimental voice pack. Playback and facial animation need in-game verification.');
    }
    if (command === 'release') release(next, id, project.version, project.supports, starts);
    const dest = publish(stage,id);
    console.log('Built ' + dest);
    if (command === 'deploy') {
      install(game, join(dest, 'Mods', id), id);
      console.log('Installed ' + id + ' into ' + game);
    }
  } finally {
    // If even rollback failed, keep the previous output available for recovery.
    if (!existsSync(join(stage,'previous')) || existsSync(join(output,id)))
      rmSync(stage, {recursive:true,force:true});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(process.argv.slice(2)); }
  catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
