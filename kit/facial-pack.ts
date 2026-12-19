import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readFromPak } from './level/index.mjs';
import { dbaName, extendFacialIndex, facialDba, type FacialClip } from './facial.ts';
import { buildStoredZip } from './zip.ts';

// Local experiment only. This replaces two global lookups with augmented copies.
// Never put a cut-down index in a portable mod, it would hide other dialogue.
export function localFacialPack(game:string, language:string, clips:FacialClip[], destination:string) {
  if (!clips.length || !/^[A-Z][a-z]+$/.test(language)) throw Error('Expected language and facial clips');
  const root = join(game,'Data');
  const base = join(root,'Facials','Facials_'+language.toLowerCase());
  const pak = existsSync(base+'-part0.pak') ? base+'-part0.pak' : base+'.pak';
  const img = 'Animations/FacialAnimations.img', json = 'Animations/DBATableFacials.json';
  const original = readFromPak(pak,img);
  const extended = extendFacialIndex(original,clips);
  const lookup = readFromPak(join(root,'Animations.pak'),json).toString('utf8');
  const rules = JSON.parse(lookup.replace(/,\s*\]/g,']'));
  if (!Array.isArray(rules.entries)) throw Error('Unexpected DBA table');
  const paths = new Set(rules.entries.map((r:{path:string})=>r.path.toLowerCase()));
  const additions = clips.toSorted((a,b)=>b.path.length-a.path.length).map(c=>{
    const path = dbaName(c), slash = path.lastIndexOf('/')+1;
    if (paths.has(path)) throw Error('Existing DBA rule for '+path);
    return {path,condition:{and:{conditions:[
      {inFolder:{path:path.slice(0,slash)}},
      {nameContains:{substring:path.slice(slash,-4)}},
    ]}}};
  });
  rules.entries.unshift(...additions);
  const entries = clips.map(c=>({path:dbaName(c),data:facialDba(c)}));
  writeFileSync(destination,buildStoredZip([...entries,
    {path:img,data:extended},{path:json,data:Buffer.from(JSON.stringify(rules))},
  ]));
}
