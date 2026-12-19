import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { SaxesParser } from 'saxes';
import { buildStoredZip, type ZipEntry } from './zip.ts';

const dataDirs = ['Quests', 'Libs', 'Scripts', 'Levels'];
const compare = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
const portable = (p: string): string => p.split(sep).join('/');

type Element = { name: string; attributes: Record<string, string>; text: string; children: Element[] };
function parseXml(path: string, label: string, problems: string[]): Element[] {
  const elements: Element[] = [];
  const stack: Element[] = [];
  try {
    const parser = new SaxesParser();
    parser.on('opentag', tag => {
      const element: Element = { name: tag.name, attributes: tag.attributes, text: '', children: [] };
      stack.at(-1)?.children.push(element);
      elements.push(element);
      stack.push(element);
    });
    const append = (value: string) => {
      const current = stack.at(-1);
      if (current) current.text += value;
    };
    parser.on('text', append);
    parser.on('cdata', append);
    parser.on('closetag', () => { stack.pop(); });
    parser.write(readFileSync(path, 'utf8')).close();
    return elements;
  } catch (error) {
    problems.push(`${label}: invalid XML: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

export function validateSource(src: string, modId: string): void {
  const problems: string[] = [];
  if (!/^[a-zA-Z0-9_-]+$/.test(modId)) problems.push('Invalid mod id');
  const files: string[] = [];
  const seen = new Map<string, string>();
  function walk(dir: string): void {
    let names: string[];
    try { names = readdirSync(dir).sort(compare); }
    catch { problems.push(`Cannot read directory ${dir}`); return; }
    for (const name of names) {
      const p = join(dir, name);
      const rel = portable(relative(src, p));
      const key = rel.toLowerCase();
      const prior = seen.get(key);
      if (prior !== undefined) problems.push(`Case collision: ${prior} and ${rel}`);
      else seen.set(key, rel);
      try {
        const st = lstatSync(p);
        if (st.isSymbolicLink()) problems.push(`Symbolic link forbidden: ${rel}`);
        else if (st.isDirectory()) walk(p);
        else if (st.isFile()) files.push(p);
        else problems.push(`Unsupported file: ${rel}`);
      } catch { problems.push(`Cannot inspect ${rel}`); }
    }
  }
  walk(src);
  const manifest = join(src, 'mod.manifest');
  if (!files.includes(manifest)) problems.push('Missing mod.manifest');
  else {
    const ids = parseXml(manifest, 'mod.manifest', problems).filter(e => e.name === 'modid');
    if (ids.length !== 1 || ids[0]?.text.trim() !== modId) problems.push('Manifest modid does not match requested mod id');
  }
  const loc = join(src, 'Localization', `text__${modId}.xml`);
  const textKeys = new Set<string>();
  if (!files.includes(loc)) problems.push(`Missing localization: text__${modId}.xml`);
  else for (const row of parseXml(loc, portable(relative(src, loc)), problems).filter(e => e.name === 'Row')) {
    const cell = row.children[0];
    if (cell?.name !== 'Cell') continue;
    const key = cell.text.trim();
    if (!key) continue;
    if (textKeys.has(key)) problems.push(`Duplicate text key: ${key}`);
    textKeys.add(key);
  }
  const types = new Map<string, string>();
  for (const p of files.filter(p => /^(Quests|Libs|Localization)\/.*\.xml$/i.test(portable(relative(src, p))))) {
    const rel = portable(relative(src, p));
    if (p === loc) continue;
    const elements = parseXml(p, rel, problems);
    if (!rel.startsWith('Quests/')) continue;
    for (const e of elements.filter(e => ['Module', 'FaderDialog', 'Quest'].includes(e.name) && e.attributes.Name)) {
      const key = `${e.name} ${e.attributes.Name}`;
      const prior = types.get(key);
      if (prior !== undefined) problems.push(`${key} defined twice: ${prior} and ${rel}`);
      else types.set(key, rel);
    }
    for (const e of elements.filter(e => e.name === 'Definition' && e.attributes.File)) {
      const target = e.attributes.File!;
      const normalized = target.replaceAll('\\', '/');
      const dest = resolve(dirname(p), normalized);
      const r = relative(resolve(src), dest);
      if (isAbsolute(normalized) || /^[a-zA-Z]:/.test(normalized) || normalized.split('/').includes('..') || r.startsWith('..' + sep) || r === '..' || isAbsolute(r))
        problems.push(`${rel}: unsafe Definition path ${target}`);
      else if (!existsSync(dest)) problems.push(`${rel}: Definition points to missing file ${target}`);
    }
    if (!rel.includes('utils')) for (const e of elements.filter(e =>
      ['UiPrompt', 'Text', 'QuestName', 'QuestDescription', 'LocalizedName', 'Log'].includes(e.name) && e.attributes.StringName)) {
      if (!textKeys.has(e.attributes.StringName!)) problems.push(`${rel}: StringName ${e.attributes.StringName} has no text row`);
    }
  }
  if (problems.length) throw new Error(`Invalid mod source:\n  ${problems.join('\n  ')}`);
}

export function packMod(src: string, dest: string, modId: string, languages: string[], options?: { includeLevels?: boolean; ipc?: boolean }): void {
  validateSource(src, modId);
  for (const lang of languages) if (!/^[a-zA-Z0-9_-]+$/.test(lang)) throw new Error('Invalid language');
  function entries(root: string, dir: string): ZipEntry[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir).flatMap(name => {
      const p = join(dir, name);
      return lstatSync(p).isDirectory() ? entries(root, p) : [{ path: portable(relative(root, p)), data: readFileSync(p) }];
    });
  }
  const data = dataDirs.filter(d => d !== 'Levels' || options?.includeLevels).flatMap(d => entries(src, join(src, d)));
  data.sort((a, b) => compare(a.path, b.path));
  const locDir = join(src, 'Localization');
  const loc = entries(locDir, locDir).sort((a, b) => compare(a.path, b.path));
  mkdirSync(join(dest, 'Data'), { recursive: true });
  writeFileSync(join(dest, 'Data', `${modId}.pak`), buildStoredZip(data));
  copyFileSync(join(src, 'mod.manifest'), join(dest, 'mod.manifest'));
  if (languages.length) {
    mkdirSync(join(dest, 'Localization'), { recursive: true });
    const pak = buildStoredZip(loc);
    for (const lang of languages) writeFileSync(join(dest, 'Localization', `${lang}_xml.pak`), pak);
  }
  if (options?.ipc) mkdirSync(join(dest, 'ipc'), { recursive: true });
}
