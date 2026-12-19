export interface Position {
  x: number;
  y: number;
  z: number;
}
export interface CloneRecipe {
  tag: string;
  linkedTags?: readonly string[];
  anchor: string;
  newName: string;
  kind: string;
  place: string;
  to: Position;
  yawDeg?: number;
  lateral?: { from: Position; d: number };
}
export interface ProxyRecipe {
  name: string;
  pos: Position;
}
export interface CloneOptions {
  xml: string;
  linksXml: string;
  recipes: readonly CloneRecipe[];
  proxyRecipes: readonly ProxyRecipe[];
  layer: string;
  firstId: number;
  reservedIds: readonly number[];
  extraXml: string;
}
export interface CloneRecord {
  newName: string;
  tag: string;
  kind: string;
  place: string;
  anchorOld: string;
  anchorNew: string;
  anchorId: string;
  from: Position;
  to: Position;
  dyaw: number;
  yawDeg: number;
  entities: { cls: string; id: string; oldGuid: string; newGuid: string }[];
}
export interface CloneResult {
  patched: string;
  patchedLinks: string;
  clones: CloneRecord[];
  proxies: (ProxyRecipe & { id: string; guid: string })[];
  report: string[];
  addedLength: number;
}
export function cloneLevelObjects(options: CloneOptions): CloneResult;
export function readFromPak(pak: string, name: string): Buffer;
