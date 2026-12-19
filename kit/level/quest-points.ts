import { createHash } from 'node:crypto';
import type { Quest } from '../schema.ts';

// Replicate the Kuttenberg LevelHolder -> module -> quest -> named asset
// chain in the staged local level, including the compiled AI waiting links.
export function attachQuestPoints(objects:string, links:string, prefix:string, q:Quest, polygons?:Buffer) {
  const places = new Set(q.steps.slice(1).flatMap(s => s.markerPlace ? [s.markerPlace] : []));
  const areas = new Set(q.steps.slice(1).flatMap(s => s.markerArea ? [s.markerArea] : []));
  if (!places.size && !areas.size) return {objects,links};
  const holder = /<Entity [^>]*Name="kutnohorsko"[^>]*EntityClass="LevelHolder"[^>]*>/.exec(objects);
  const levelGuid = holder?.[0].match(/EntityGuid="([^"]+)"/)?.[1];
  if (!holder || !levelGuid || !objects.includes('</Objects>') || !links.includes('</WaitingLinks>'))
    throw Error('Missing level holder or links for '+prefix);
  const levelEnd = objects.indexOf('</EntityLinks>',holder.index);
  if (levelEnd < 0 || levelEnd > objects.indexOf('</Entity>',holder.index)) throw Error('Missing level module links');
  const ids = new Set([...objects.matchAll(/ EntityId="(\d+)"/g)].map(m=>Number(m[1])));
  let next = 142000;
  const added:string[] = [], waiting:string[] = [];
  function entity(name:string) {
    while (ids.has(next)) next++;
    const h=createHash('sha1').update('quest-point|'+name).digest('hex');
    const guid=h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(12,15);
    if (objects.includes('EntityGuid="'+guid+'"') || objects.includes('Name="'+name+'"'))
      throw Error('Duplicate quest point or holder '+name);
    return {name,guid,id:next++};
  }
  function connect(src:string, dst:ReturnType<typeof entity>, label:string) {
    waiting.push(`<WaitingLink SourceId="${src}" TargetId="${dst.guid}"><LinkDefinition>${label}</LinkDefinition></WaitingLink>`);
    return `<Link TargetId="${dst.id}" TargetGuid="${dst.guid}" Name="${label}" />`;
  }
  function emit(e:ReturnType<typeof entity>,pos:string,children:string[]) {
    const cls=children.length ? 'SmartObjectHolder' : 'TagPoint';
    const refs=children.length ? '<EntityLinks>'+children.join('\n')+'</EntityLinks>' : '';
    added.push(`<Entity Name="${e.name}" Pos="${pos}" EntityClass="${cls}" EntityId="${e.id}" EntityGuid="${e.guid}" CastShadowMinSpec="1" EditorLayer="Main/_quest/_script">${refs}<Properties bSaved_by_game="0" /></Entity>`);
  }
  const mod=entity(prefix), quest=entity(prefix+'_quest'), targets:string[]=[];
  let origin='';
  for (const id of places) {
    const p=q.places.find(a=>a.id===id);
    if (!p) throw Error('Missing map point '+id);
    const name=prefix+'_at_'+id, point=entity(name);
    const pos=[p.x,p.y,p.z].join(',');
    origin ||= pos;
    emit(point,pos,[]);
    targets.push(connect(quest.guid,point,`asset[&apos;${name}&apos;]`));
  }
  for (const name of areas) {
    const start=objects.indexOf('<Entity Name="'+name+'"');
    const row=objects.slice(start,objects.indexOf('>',start));
    const guid=row.match(/EntityGuid="([^"]+)"/)?.[1];
    const id=Number(row.match(/EntityId="([0-9]+)"/)?.[1]);
    const pos=row.match(/Pos="([^"]+)"/)?.[1];
    if (start<0 || !guid || !id || !pos || !row.includes('EntityClass="TriggerArea"'))
      throw Error('Missing TriggerArea '+name);
    if (!polygons || !hasArea(polygons,guid)) throw Error('Missing trigger polygon for '+name);
    origin ||= pos;
    targets.push(connect(quest.guid,{name,guid,id},"asset[&apos;"+prefix+"_area_"+name+"&apos;]"));
  }
  emit(quest,origin,targets);
  emit(mod,origin,[connect(mod.guid,quest,'module')]);
  objects=objects.slice(0,levelEnd)+connect(levelGuid,mod,'module')+'\n'+objects.slice(levelEnd);
  return {
    objects:objects.replace('</Objects>',added.join('\n')+'\n</Objects>'),
    links:links.replace('</WaitingLinks>',waiting.join('\n')+'\n</WaitingLinks>'),
  };
}

// TriggerArea geometry lives in triggerareas.fubar, keyed by the three GUID fields in reverse order.
function hasArea(data:Buffer,guid:string) {
  if (data.length<12 || data.readUInt32LE(0)!==3) throw Error('Unknown triggerareas format');
  const key=BigInt('0x'+guid.split('-').reverse().join(''));
  let at=12;
  for(let i=0;i<data.readUInt32LE(8);i++) {
    if (at+16>data.length) throw Error('Truncated trigger area');
    const n=data.readUInt32LE(at+12);
    const end=at+16+n*12;
    if (end>data.length) throw Error('Truncated trigger polygon');
    if (data.readBigUInt64LE(at)===key) return n>=3;
    at=end;
  }
  return false;
}
