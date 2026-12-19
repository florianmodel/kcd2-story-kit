import { SaxesParser } from 'saxes';

export type MarkerLink = {
  objective: string;
  state: string;
  marker: string;
  tracked: boolean;
  assetType?: string;
  soulGuids?: string;
};

/** Check XML references and activation wiring. This cannot predict map visibility. */
export function auditMarkers(xml: string, giver?: {module: string; guid: string}): { links: MarkerLink[]; issues: string[] } {
  const parser = new SaxesParser();
  const path: string[] = [];
  const assets = new Map<string, { type: string; guids?: string }>();
  const links: MarkerLink[] = [];
  const issues: string[] = [];
  let objective = '';
  let quest = '', port = false, unstarted = false;
  parser.on('opentag', tag => {
    const parent = path.at(-1);
    const inQuest = path.includes('Quest');
    const a = tag.attributes;
    if (tag.name === 'Quest') quest = a.Name ?? '';
    if (inQuest && tag.name === 'Port' && a.Name === 'q_unstarted')
      port = a.Direction === 'Out' && a.Type === 'bool';
    if (inQuest && parent === 'Output' && tag.name === 'Edge' && a.To === 'q_unstarted')
      unstarted = a.From === 'questState.None';
    if (inQuest && parent === 'Assets' && path.at(-2) === 'Quest' && tag.name.endsWith('Asset')) {
      const name = a.Name ?? '';
      if (assets.has(name)) issues.push('Duplicate quest asset: ' + name);
      assets.set(name, { type: tag.name, guids: a.SharedSoulGuids });
    }
    if (inQuest && tag.name === 'Objective' && parent === 'Objectives') objective = a.Name ?? '';
    if (inQuest && tag.name === 'EnumLog' && parent === 'Logs' && path.at(-2) === 'Objective') {
      if (a.Marker) links.push({ objective, state: a.Name ?? '', marker: a.Marker, tracked: a.IsTracked === 'true' });
      else if (a.IsTracked === 'true') issues.push('Tracked log without marker: ' + objective);
    }
    path.push(tag.name);
  });
  parser.on('closetag', () => { path.pop(); });
  parser.write(xml).close();
  if (giver) {
    const module = new SaxesParser();
    const souls = new Map<string,string>();
    let markers = 0, target = '', type = '', gate = '';
    module.on('opentag', tag => {
      const a = tag.attributes;
      if (tag.name === 'SoulAsset' && path.at(-1) === 'Assets' && path.at(-2) === 'Module' && a.Name && a.SharedSoulGuids)
        souls.set(a.Name, a.SharedSoulGuids);
      if (tag.name === 'ShowMapMarker') markers++;
      if (path.at(-1) === 'ShowMapMarker') {
        if (tag.name === 'Asset' && a.Name === 'MarkerObject') target = a.Alias ?? '';
        if (tag.name === 'Constant' && a.Name === 'MarkerType') type = a.Value ?? '';
        if (tag.name === 'Edge' && a.To === 'IsActive') gate = a.From ?? '';
      }
      path.push(tag.name);
    });
    module.on('closetag', () => { path.pop(); });
    module.write(giver.module).close();
    if (markers !== 1 || type !== 'QuestGiver' || souls.get(target) !== giver.guid)
      issues.push('Quest giver marker must reference the introductory speaker');
    if (!port || !unstarted || !quest || gate !== quest + '.q_unstarted')
      issues.push('Quest giver marker must be active only before the quest starts');
  }
  for (const link of links) {
    const asset = assets.get(link.marker);
    if (!asset) issues.push('Unresolved quest marker: ' + link.marker);
    else {
      link.assetType = asset.type;
      if (asset.guids !== undefined) link.soulGuids = asset.guids;
      if (asset.type === 'SoulAsset' && !asset.guids?.trim())
        issues.push('Soul marker without shared soul GUID: ' + link.marker);
    }
  }
  return { links, issues };
}
