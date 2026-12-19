import fs from 'node:fs';
import path from 'node:path';
import type { Actor } from './schema.ts';

export function speakerRoles(prefix:string, actor:Actor) {
  const name = (prefix+'_'+actor.did).toUpperCase();
  const roles = [{name,meta:'NPC'}];
  if (actor.enclosedRole) roles.push({name:name+'_QUEST',meta:'NPC_IN_ENCLOSED_QUEST'});
  return roles;
}

const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const identifier = (s: string) => /^[a-z][a-z0-9_]*$/.test(s);
const head = '<?xml version="1.0" encoding="utf-8"?>\n';
const database = (tag: string) => head + '<database xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" name="barbora" xsi:noNamespaceSchemaLocation="../database.xsd">\n\t<' + tag + ' version="' + (tag === 'souls' ? 2 : 1) + '">\n\t</' + tag + '>\n</database>\n';
const read = (file: string, fallback: string) => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : fallback;
function save(file: string, content: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
function block(xml: string, prefix: string, close: string, rows: string) {
  // Legacy blocks use the same markers, with optional text after the prefix.
  const re = new RegExp('\\s*<!-- ' + prefix + ' cast(?::?\\s[^>]*?)? -->[\\s\\S]*?<!-- /' + prefix + ' cast -->', 'g');
  const clean = xml.replace(re, '');
  const i = clean.lastIndexOf(close);
  if (i < 0) throw new Error('Missing ' + close);
  return clean.slice(0, i).trimEnd() + '\n\t\t<!-- ' + prefix + ' cast -->\n' + rows + '\n\t\t<!-- /' + prefix + ' cast -->\n\t' + clean.slice(i);
}

/** src is the mod root containing Libs and Localization. */
export function writeCast(src: string, modId: string, prefix: string, cast: Actor[]): void {
  if (!identifier(modId) || !identifier(prefix)) throw new Error('Invalid mod id or prefix');
  const dids = new Set<string>();
  const guids = new Set<string>();
  for (const c of cast) {
    if (!identifier(c.did) || dids.has(c.did)) throw new Error('Invalid or duplicate did: ' + c.did);
    const guid = c.guid.toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(guid) || guids.has(guid)) throw new Error('Invalid or duplicate GUID: ' + c.guid);
    dids.add(c.did);
    guids.add(guid);
  }
  const soul = (c: Actor) => prefix + '_' + c.did;
  const roles = (c: Actor) => speakerRoles(prefix,c);
  const attr = (s: string) => escapeXml(s);
  const talkers = cast.filter(c => c.talks);
  const bindings = talkers.flatMap(c=>roles(c).map(r=>({...r,actor:c.name})));
  if (new Set(bindings.map(r=>r.name)).size !== bindings.length) throw Error('Duplicate speaker role in '+prefix);
  const tables: [string, string, string][] = [
    ['rpg/soul', 'souls', cast.map(c => `\t\t<soul brain_id="4b914d1c-724a-a92d-3e6b-d183d35b8b98"${c.combat !== undefined ? ` combat_level="${c.combat}"` : ''} digestion_multiplier="0" factionName="${attr(c.faction)}" initial_clothing_dirt="0.4" skald_character_name="${soul(c)}" social_class_id="${c.cls}" soul_archetype_id="${c.archetype}" soul_id="${c.guid}" soul_name="${soul(c)}" soul_vip_class_id="0"${c.voiceGroup ? ` voice_group_name="${attr(c.voiceGroup)}"` : ''} xp_multiplier="0" />`).join('\n')],
    ['skald/skald_character', 'skald_characters', cast.map(c => `\t\t<skald_character age="${c.skald.age}" body_type="0" gender="${c.skald.gender}" image1="false" image2="false" image3="false" image4="false" mortality_id="0" skald_character_full_name_string_name="char_${soul(c)}_fullName" skald_character_name="${soul(c)}" ui_name_string_name="char_${soul(c)}_uiName" unique_assets="" voice_categories="${attr(c.skald.cat)}" voice_id="${c.skald.voice}" />`).join('\n')],
    ['rpg/SoulPool', 'SoulPools', cast.map(c => `\t\t<StaticSoulPool Name="${soul(c)}"><Elements><SoulPoolElement SoulName="${soul(c)}" /></Elements></StaticSoulPool>`).join('\n')],
    ['rpg/role', 'roles', bindings.map(r => `\t\t<role _locked="false" _role_string_name="role_${r.name}" metarole_name="${r.meta}" role_name="${r.name}" />`).join('\n')],
  ];
  const pending = new Map<string, string>();
  for (const [table, tag, rows] of tables) {
    const file = path.join(src, 'Libs/Tables', table + '__' + modId + '.xml');
    const updated = block(read(file, database(tag)), prefix, '</' + tag + '>', rows);
    if (table === 'rpg/soul') {
      const marker = '<!-- ' + prefix + ' cast -->';
      const other = updated.slice(0, updated.lastIndexOf(marker));
      for (const c of cast) {
        const guid = new RegExp('soul_id="' + c.guid + '"', 'i');
        if (guid.test(other) || other.includes('soul_name="' + soul(c) + '"'))
          throw new Error('Soul name or GUID already exists: ' + soul(c));
      }
    }
    pending.set(file, updated);
  }
  const loc = path.join(src, 'Localization', 'text__' + modId + '.xml');
  const row = (key: string, value: string) => `  <Row><Cell>${key}</Cell><Cell>${escapeXml(value)}</Cell><Cell>${escapeXml(value)}</Cell></Row>`;
  const names = cast.flatMap(c => [row('char_' + soul(c) + '_uiName', c.name), row('char_' + soul(c) + '_fullName', c.name)]);
  names.push(...bindings.map(r => row('role_' + r.name, r.actor)));
  pending.set(loc, block(read(loc, head + '<Table>\n</Table>\n'), prefix, '</Table>', names.join('\n')));
  for (const kind of ['roles', 'equipment'] as const) {
    const rules = (kind === 'roles' ? talkers : cast).map(c => {
      const op = kind === 'roles' ? roles(c).map(r=>`<addRole name="${r.name}" />`).join('') : `<setInventory preset="${attr(c.preset)}" />`;
      const name = kind === 'roles' ? soul(c) + '_role' : 'inventory_' + soul(c);
      return `\t\t<rule name="${name}"${kind === 'equipment' ? ' Mode="and"' : ''}><selectors><hasName name="${soul(c)}" /></selectors><operations>${op}</operations></rule>`;
    }).join('\n');
    pending.set(path.join(src, 'Libs/Storm', kind, prefix + '.xml'), head + '<storm>\n\t<rules>\n' + rules + '\n\t</rules>\n</storm>\n');
  }
  const root = path.join(src, 'Libs/Storm', 'storm__' + modId + '.xml');
  let storm = read(root, head + '<storm>\n\t<tasks>\n\t</tasks>\n</storm>\n');
  const sources = [['roles', prefix], ['equipment', prefix]] as [string,string][];
  const exempt = talkers.filter(c => c.disableReputationDenial);
  const contextName = prefix + '_dialogue';
  const contextFile = path.join(src, 'Libs/Storm/contexts', contextName + '.xml');
  // Keep the registered source valid and clear stale rules when opting out.
  if (exempt.length || fs.existsSync(contextFile)) {
    const rules = exempt.map(c =>
      `\t\t<rule name="${soul(c)}_dialogue"><selectors><hasName name="${soul(c)}" /></selectors><operations><addContext name="crime_disabledDenialDialog" /></operations></rule>`);
    pending.set(contextFile, head + '<storm>\n\t<rules>\n' + rules.join('\n') + '\n\t</rules>\n</storm>\n');
    sources.push(['contexts', contextName]);
  }
  for (const [kind, name] of sources) {
    const source = `<source path="${kind}\\${name}.xml" />`;
    const task = new RegExp('<task\\b[^>]*\\bname="' + kind + '"[^>]*>');
    const match = task.exec(storm);
    if (match) {
      const end = storm.indexOf('</task>', match.index);
      if (end < 0) throw new Error('Unclosed task ' + kind);
      if (!storm.slice(match.index, end).includes(source)) storm = storm.slice(0, end) + source + '\n\t\t' + storm.slice(end);
    } else {
      if (!storm.includes('</tasks>')) throw new Error('Missing tasks');
      storm = storm.replace('</tasks>', `<task name="${kind}" class="${kind}">${source}</task>\n\t</tasks>`);
    }
  }
  pending.set(root, storm);
  for (const [file, content] of pending) save(file, content);
}
