import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { writeCast } from './cast.ts';
import { compileGraph, wrap, xml, type VoiceLine } from './graph.ts';
import { generateRuntime } from './runtime.ts';
import { attachQuestPoints } from './level/quest-points.ts';
import { voiceTimings } from './voice-pack.ts';
import { auditMarkers } from './markers.ts';
import { validateSource } from './pack.ts';
import { modId, projectSchema, parseQuest, type Project, type Quest } from './schema.ts';

export const workspace = join(import.meta.dirname, '..');
export type Options = { director?: boolean; includeLevels?: boolean; voiceLanguage?: string; voiceDir?: string };
const read = (file: string) => readFileSync(file, 'utf8');
function json<T>(file: string, parse: (raw: unknown) => T): T {
  try { return parse(JSON.parse(read(file))); }
  catch (error) { throw new Error(`${file}: ${(error as Error).message}`); }
}
function create(file: string, data: string) {
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, data, {flag: 'wx'});
}
export function loadProject(dir: string) {
  const project = json(join(dir, 'kit.json'), raw => projectSchema.parse(raw));
  const external = new Set(project.externalActors);
  const quests = project.quests.map(id => {
    const quest = json(join(dir, 'authoring', id + '.json'), parseQuest);
    if (quest.id !== id) throw new Error(`${id}.json: expected id "${id}"`);
    const prefix = project.namespace + '_' + id;
    for (const actor of quest.cast) {
      const pool = prefix + '_' + actor.did;
      if (external.delete(pool) === Boolean(actor.place))
        throw new Error(pool + ' needs exactly one placement source (place or externalActors)');
    }
    return {quest, prefix};
  });
  if (external.size) throw new Error('Unknown externalActors: ' + [...external].join(', '));
  return {project, quests};
}

// The repository contains no mod projects. Allocate permanent identities at creation time.
export function blankQuest() {
  return {
    id: 'intro', title: 'Untitled quest', description: 'Replace this quest description.',
    places: [
      {id:'first', x:0, y:0, z:0},
      {id:'second', x:4, y:0, z:0},
    ],
    cast: [
      {did:'guide', name:'Guide', guid:randomUUID(), place:'first'},
      {did:'contact', name:'Contact', guid:randomUUID(), place:'second'},
    ],
    steps: [
      {id:'start', actor:'guide', objective:'Speak to the guide.', log:'Begin the quest.',
        prompt:'What can I do?', reply:'Speak to the contact.',
        choices:[{id:'accept', prompt:'I will.', reply:'Thank you.', next:'finish'}]},
      {id:'finish', actor:'contact', markerActor:true, objective:'Speak to the contact.',
        log:'Find the contact.', prompt:'You wanted to see me?', reply:'Yes.',
        choices:[{id:'done', prompt:'All done.', reply:'Thank you.', next:'$end'}]},
    ],
  };
}

export function scaffold(id: string, root = workspace) {
  modId.parse(id);
  const quest = blankQuest();
  parseQuest(quest);
  const config = {
    id, name:id, namespace:'nsp_' + id, author:'Mod author', description:'Replace this description.',
    version:'0.1.0', supports:['1.5.6'], languages:['English','German'], quests:[quest.id],
  };
  projectSchema.parse(config);
  const projectsDir = join(root, 'mod');
  mkdirSync(projectsDir, {recursive:true});
  if (lstatSync(projectsDir).isSymbolicLink()) throw new Error('Unexpected project directory link');
  const dir = join(projectsDir, id);
  mkdirSync(dir);
  create(join(dir, 'authoring', quest.id + '.json'), JSON.stringify(quest,null,2) + '\n');
  create(join(dir, 'kit.json'), JSON.stringify(config, null, 2) + '\n');
  return dir;
}

function manifest(p: Project, levels: boolean) {
  return `<?xml version="1.0" encoding="utf-8"?>
<kcd_mod>
  <info>
    <name>${xml(p.name)}</name>
    <description>${xml(p.description)}</description>
    <author>${xml(p.author)}</author>
    <version>${p.version}</version>
    <modid>${p.id}</modid>
    <modifies_level>${levels}</modifies_level>
  </info>
  <supports>
${p.supports.map(v => `    <version>${v}</version>`).join('\n')}
  </supports>
</kcd_mod>
`;
}

function addModules(src: string, p: Project, prefixes: string[]) {
  const root = join(src, 'Quests', p.id + '.xml');
  const level = p.levelFile ?? p.namespace + '_level_kutnohorsko';
  const file = join(src, 'Quests', p.id, level + '.xml');
  if (!existsSync(root)) {
    create(root, wrap(`<Project Name="${p.id}">
  <Definitions><Definition File="${p.id}/${level}.xml" /></Definitions>
  <Nodes><kutnohorsko Name="kutnohorsko" PositionY="0" PositionX="0" /></Nodes>
  <Assets>
    <SoulAsset Name="player" SharedSoulGuids="4c2dcffb-dea1-6263-72d7-b39f4db2d8b5" />
    <SoulAsset Name="player_bohuta" SharedSoulGuids="4666cffb-dea1-6263-72d7-b39f4db2d666" />
    <SoulAsset Name="player_any" SharedSoulGuids="9a502475-ea84-448b-8922-7af61739b941" />
  </Assets>
  <ObjectiveValueTypes>
    <ObjectiveValueType Type="None" IsPast="false" Icon="Exclamation" />
    <ObjectiveValueType Type="Started" IsPast="false" Icon="Exclamation" Hint="objective_HintStarted" />
    <ObjectiveValueType Type="Updated" IsPast="false" Icon="Exclamation" Hint="objective_HintUpdated" />
    <ObjectiveValueType Type="Completed" IsPast="true" Icon="Check" Hint="objective_HintCompleted" />
    <ObjectiveValueType Type="Canceled" IsPast="true" Icon="Check" Hint="objective_HintCanceled" />
  </ObjectiveValueTypes>
</Project>`));
    create(file, wrap('<Level Name="kutnohorsko" HibernateMode="Auto">\n  <Definitions>\n  </Definitions>\n  <Nodes>\n  </Nodes>\n</Level>'));
  }
  if (!read(root).includes(`File="${p.id}/${level}.xml"`)) throw new Error('Project does not reference ' + level);
  let body = read(file);
  if (!body.includes('<Level Name="kutnohorsko"') || !body.includes('</Definitions>') || !body.includes('</Nodes>'))
    throw new Error('Expected Kuttenberg level graph in ' + file);
  const definitions = prefixes.map(n => `  <Definition File="${n}.xml" />`);
  const nodes = prefixes.map((n,i) => `  <${n} Name="${n}" PositionY="400" PositionX="${i*400}" />`);
  body = body.replace('</Definitions>', definitions.join('\n        ') + '\n      </Definitions>')
    .replace('</Nodes>', nodes.join('\n        ') + '\n      </Nodes>');
  writeFileSync(file, body);
}

export function luaCast(prefix: string, q: Quest) {
  return q.cast.map(c => `  ["${c.did}"] = { guid = "${c.guid}", pool = "${prefix}_${c.did}", class = "${c.female ? 'NPC_Female' : 'NPC'}", name = ${JSON.stringify(c.name)} },`).join('\n');
}

// Compile only to a newly created staging tree, never back into the live mod.
export function compileProject(dir: string, src: string, options: Options = {}) {
  const { project: p, quests } = loadProject(dir);
  if (options.voiceLanguage && !p.languages.includes(options.voiceLanguage))
    throw new Error('Unsupported voice language: ' + options.voiceLanguage);
  if (options.director && !p.ipc) throw new Error(p.id + ' does not provide a director adapter');
  mkdirSync(src);
  const levels = Boolean(options.includeLevels && existsSync(join(dir, 'Levels')));
  for (const name of ['Libs', 'Quests', 'Scripts', 'Localization', ...(levels ? ['Levels'] : [])]) {
    const from = join(dir, name);
    if (existsSync(from)) cpSync(from, join(src, name), {recursive: true, filter: path => {
      if (lstatSync(path).isSymbolicLink()) throw new Error('Unexpected source link ' + path);
      return true;
    }});
  }
  create(join(src, 'mod.manifest'), manifest(p, levels));
  const script = join(src, 'Scripts', 'Mods', p.id + '.lua');
  const adapter = existsSync(script) ? read(script) : '';
  if (!adapter && (p.externalActors.length || p.ipc)) throw new Error('Missing world adapter ' + script);
  const actors: Parameters<typeof generateRuntime>[1] = [];
  const bindings = join(src, 'Levels', 'kutnohorsko', 'whdata_0');
  const levelSouls = levels && existsSync(bindings) ? read(bindings) : '';
  const voices: VoiceLine[] = [];
  const timings = options.voiceLanguage ? voiceTimings(options.voiceDir ?? join(workspace,'build','voices',p.id)) : undefined;
  const rows: string[] = [];
  for (const {quest, prefix} of quests) {
    const points = levels && quest.steps.some(s => s.markerPlace || s.markerArea);
    if (points) {
      const objects = join(dirname(bindings),'objects_mission0.xml');
      const links = join(dirname(bindings),'waitinglinks.xml');
      const polygons = quest.steps.some(s=>s.markerArea) ? readFileSync(join(dirname(bindings),'triggerareas.fubar')) : undefined;
      const staged = attachQuestPoints(read(objects),read(links),prefix,quest,polygons);
      writeFileSync(objects,staged.objects);
      writeFileSync(links,staged.links);
    }
    const graph = compileGraph(prefix, quest, timings, points);
    const audit = auditMarkers(graph.files.get(prefix + '_quest')!, quest.showQuestGiver ? {
      module: graph.module, guid: quest.cast.find(a => a.did === quest.steps[0]!.actor)!.guid,
    } : undefined);
    if (audit.issues.length) throw new Error(prefix + ' marker errors: ' + audit.issues.join(', '));
    const folder = join(src, 'Quests', p.id);
    create(join(folder, prefix + '.xml'), graph.module);
    for (const [name, data] of graph.files) create(join(folder, prefix, name + '.xml'), data);
    writeCast(src, p.id, prefix, quest.cast);
    for (const c of quest.cast) {
      if (!c.place) continue;
      const place = quest.places.find(a => a.id === c.place)!;
      const pool = prefix + '_' + c.did;
      // When the level owns this soul it may be streamed out or dead. Never
      // create a second Lua copy. Portable builds use the authored position.
      if (c.levelResident && levelSouls) {
        const binding = levelSouls.split('<Name>' + pool + '</Name>')[0]!;
        if (binding.length === levelSouls.length ||
            !binding.slice(binding.lastIndexOf('<Soul ')).includes('<SharedSoulGuid>' + c.guid + '</SharedSoulGuid>'))
          throw new Error('Missing or stale level binding for ' + pool + '. Rebuild local level overrides.');
        continue;
      }
      actors.push({...place, id: pool, guid: c.guid, pool, female: c.female});
    }
    for (const [key,value] of graph.texts) {
      const escaped = xml(value);
      rows.push(`  <Row><Cell>${key}</Cell><Cell>${escaped}</Cell><Cell>${escaped}</Cell></Row>`);
    }
    voices.push(...graph.voices);
  }
  addModules(src, p, quests.map(q => q.prefix));
  const table = join(src, 'Localization', 'text__' + p.id + '.xml');
  writeFileSync(table, read(table).replace('</Table>', () => rows.join('\n') + '\n</Table>'));
  mkdirSync(dirname(script), {recursive: true});
  const header = adapter ? `local KIT_DIRECTOR = ${Boolean(options.director)}
local KIT_CAST = {
${quests.map(({quest,prefix}) => `  ${prefix} = {\n${luaCast(prefix,quest)}\n  },`).join('\n')}
}
` : '';
  writeFileSync(script, generateRuntime(p.id, actors, header + adapter));
  validateSource(src, p.id);
  const starts = quests.map(({quest}) => {
    const opening = quest.steps[0]!;
    const actor = quest.cast.find(a => a.did === opening.actor)!;
    const place = quest.places.find(a => a.id === actor.place);
    const position = place ? ` near (${place.x}, ${place.y})` : '';
    return `${quest.title} — ${opening.objective}\nSpeak to ${actor.name}${position} in the Kuttenberg region.`;
  });
  return {project:p, voices, levels, starts};
}

export function projects(root = workspace) {
  if (!existsSync(join(root, 'mod'))) return [];
  return readdirSync(join(root, 'mod')).filter(id => existsSync(join(root, 'mod', id, 'kit.json'))).sort();
}

export function checkWorkspace(root = workspace) {
  const ids = projects(root);
  const owners = new Map<string,string>();
  const claim = (key: string, id: string) => {
    const other = owners.get(key);
    if (other) throw new Error(`${id} and ${other} both define ${key}`);
    owners.set(key, id);
  };
  for (const id of ids) {
    const {project, quests} = loadProject(join(root,'mod',id));
    if (project.id !== id) throw new Error('Project id must match folder ' + id);
    for (const {quest,prefix} of quests) {
      claim('module ' + prefix, id);
      for (const actor of quest.cast) claim('soul ' + actor.guid, id);
    }
  }
  return ids;
}
