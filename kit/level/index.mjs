import { readFromPak } from './pak.mjs';

import { newGuid, newUuid } from './clone-guid.mjs';

// all <Entity ...>...</Entity> or <Entity .../> blocks whose Name contains the tag
function blocksWithTag(xml, tag) {
	const out = [];
	const needle = `[${tag}]"`;
	let i = 0;
	while ((i = xml.indexOf(needle, i)) >= 0) {
		const st = xml.lastIndexOf('<Entity ', i);
		const headEnd = xml.indexOf('>', i);
		const end = xml[headEnd - 1] === '/' ? headEnd + 1 : xml.indexOf('</Entity>', headEnd) + '</Entity>'.length;
		if (st < 0 || headEnd < 0 || end <= headEnd) throw new Error('Malformed donor entity for ' + tag);
		out.push(xml.slice(st, end));
		i = end;
	}
	return out;
}

const attr = (b, k) => (b.match(new RegExp(` ${k}="([^"]*)"`)) || [])[1];
const setAttr = (b, k, v) => b.replace(new RegExp(`( ${k}=")[^"]*(")`), `$1${v}$2`);
// Deterministic IDs (clone-guid.mjs): the same clone always gets the same guids; Data3 is 4xxx.

const nums = (v) => v.split(',').map(Number);
const qYaw = (q) => 2 * Math.atan2(q[3], q[0]); // (w,x,y,z), pure z rotation assumed for the anchor
const fmtQ = (q) => q.map((v) => +v.toFixed(7)).join(',');
// qz(dyaw) * q, quaternions as (w,x,y,z)
const qMulZ = (dyaw, q) => {
	const aw = Math.cos(dyaw / 2), az = Math.sin(dyaw / 2);
	return [aw * q[0] - az * q[3], aw * q[1] - az * q[2], aw * q[2] + az * q[1], aw * q[3] + az * q[0]];
};

/**
 * Clone entities and their internal waiting links.
 * @param {object} options
 * @param {string} options.xml Source objects XML.
 * @param {string} options.linksXml Source waiting links XML.
 * @param {Array<{tag:string, anchor:string, newName:string, to:{x:number,y:number,z:number}, yawDeg?:number, lateral?:{from:{x:number,y:number,z:number},d:number}, kind:string, place:string}>} options.recipes Ordered clone declarations.
 * @param {Array<{name:string,pos:{x:number,y:number,z:number}}>} options.proxyRecipes Ordered TagPoint declarations.
 * @param {string} options.layer Editor layer.
 * @param {number} options.firstId First candidate ID.
 * @param {number[]} options.reservedIds IDs reserved for extra entities.
 * @param {string} options.extraXml Additional serialized entities appended after proxies.
 */
export function cloneLevelObjects({ xml, linksXml, recipes, proxyRecipes, layer: LAYER, firstId, reservedIds, extraXml }) {
	const taken = new Set([...xml.matchAll(/EntityId="(\d+)"/g)].map((m) => +m[1]));
	for (const id of reservedIds) taken.add(id);
	let nextId = firstId;
	const allocId = () => { while (taken.has(nextId)) nextId++; taken.add(nextId); return nextId++; };
	let added = '';
	const report = [];
	const clones = [];
	const guidMaps = []; // per clone: donor EntityGuid -> clone EntityGuid, for the AI links (one donor can be cloned twice)
	for (const original of recipes) {
		const c = { ...original };
		const blocks = blocksWithTag(xml, c.tag);
		if (!blocks.length) throw new Error(`no entities for ${c.tag}`);
		const anchor = blocks.find((b) => attr(b, 'EntityClass') === c.anchor);
		if (!anchor) throw new Error(`no ${c.anchor} in ${c.tag}`);
		// Tool slots and work helpers can be separate prefab instances. Share the
		// parent's transform and ID map so both editor and waiting links survive.
		const tags = [c.tag, ...(c.linkedTags ?? [])];
		if (new Set(tags).size !== tags.length) throw Error('Repeated linked prefab in ' + c.newName);
		for (const tag of tags.slice(1)) {
			const children = blocksWithTag(xml, tag);
			if (!children.length) throw Error('Missing linked prefab ' + tag);
			blocks.push(...children);
		}
		const [ax, ay, az] = nums(attr(anchor, 'Pos'));
		const anchorQ = attr(anchor, 'Rotate') ? nums(attr(anchor, 'Rotate')) : [1, 0, 0, 0];
		const donorYaw = qYaw(anchorQ);
		if (c.lateral) { // along the lateral axis of the donor-rotated bed (local +X = (cos yaw, sin yaw))
			const f = c.lateral.from, yaw = c.yawDeg !== undefined ? c.yawDeg * Math.PI / 180 : donorYaw;
			c.to = { x: f.x + c.lateral.d * Math.cos(yaw), y: f.y + c.lateral.d * Math.sin(yaw), z: f.z };
		}
		const dyaw = c.yawDeg !== undefined ? c.yawDeg * Math.PI / 180 - donorYaw : 0;
		const cs = Math.cos(dyaw), sn = Math.sin(dyaw);
		// old id/guid -> new id/guid for every entity of the instance
		const map = new Map();
		for (const b of blocks) map.set(attr(b, 'EntityId'), { id: String(allocId()), guid: newGuid(`${c.newName}|${attr(b, 'EntityGuid')}`), oldGuid: attr(b, 'EntityGuid'), cls: attr(b, 'EntityClass') });
		guidMaps.push(new Map([...map.values()].map((v) => [v.oldGuid, v.guid])));
		const instance = `${c.newName}_${newUuid(c.newName)}`;
		for (let b of blocks) {
			const m = map.get(attr(b, 'EntityId'));
			const [x, y, z] = nums(attr(b, 'Pos'));
			const ox = x - ax, oy = y - ay;
			b = setAttr(b, 'Pos', `${(c.to.x + ox * cs - oy * sn).toFixed(4)},${(c.to.y + ox * sn + oy * cs).toFixed(4)},${(c.to.z + (z - az)).toFixed(4)}`);
			if (dyaw !== 0) {
				const q = qMulZ(dyaw, attr(b, 'Rotate') ? nums(attr(b, 'Rotate')) : [1, 0, 0, 0]);
				b = attr(b, 'Rotate') ? setAttr(b, 'Rotate', fmtQ(q)) : b.replace(/( Pos="[^"]*")/, `$1 Rotate="${fmtQ(q)}"`);
			}
			b = setAttr(b, 'EntityId', m.id);
			b = setAttr(b, 'EntityGuid', m.guid);
			b = setAttr(b, 'EditorLayer', LAYER);
			for (const [i, tag] of tags.entries()) {
				const child = c.newName + '_part' + i;
				b = b.replace(`[${tag}]"`, `[${i ? child + '_' + newUuid(child) : instance}]"`);
			}
			// links: remap the ones inside the instance, drop the rest (hubs, bowls of the donor camp)
			b = b.replace(/[ \t]*<Link TargetId="(\d+)" TargetGuid="[^"]*"([^>]*)\/>\r?\n?/g, (line, tid, rest) => {
				const t = map.get(tid);
				return t ? line.replace(/TargetId="\d+" TargetGuid="[^"]*"/, `TargetId="${t.id}" TargetGuid="${t.guid}"`) : '';
			});
			b = b.replace(/[ \t]*<EntityLinks>\s*<\/EntityLinks>\r?\n?/g, '');
			added += '\t' + b + '\n';
		}
		const am = [...map.values()].find((v) => v.cls === c.anchor);
		const yawDeg = (donorYaw + dyaw) * 180 / Math.PI;
		clones.push({ newName: c.newName, tag: c.tag, kind: c.kind, place: c.place, anchorOld: am.oldGuid, anchorNew: am.guid, anchorId: am.id,
			from: { x: ax, y: ay, z: az }, to: c.to, dyaw, yawDeg: +(((yawDeg + 180) % 360 + 360) % 360 - 180).toFixed(2),
			entities: [...map.values()].map((v) => ({ cls: v.cls, id: v.id, oldGuid: v.oldGuid, newGuid: v.guid })) });
		report.push(`${c.newName}: ${blocks.length} entities, ids ${[...map.values()].map((v) => v.id).join(',')}, anchor id ${am.id} at ${c.to.x.toFixed(2)},${c.to.y.toFixed(2)},${c.to.z.toFixed(2)} yaw ${clones[clones.length - 1].yawDeg}`);
	}

	const proxies = [];
	for (const p of proxyRecipes) {
		const id = String(allocId()), guid = newGuid(`proxy|${p.name}`);
		added += `\t<Entity Name="${p.name}" Pos="${p.pos.x},${p.pos.y},${p.pos.z}" EntityClass="TagPoint" EntityId="${id}" EntityGuid="${guid}" CastShadowMinSpec="1" EditorLayer="${LAYER}">\n\t\t<Properties bSaved_by_game="0" />\n\t</Entity>\n`;
		proxies.push({ name: p.name, id, guid, pos: p.pos });
		report.push(`proxy ${p.name}: id ${id} guid ${guid}`);
	}

	added += '\t' + extraXml + '\n';
	const close = xml.lastIndexOf('</Objects>');
	if (close < 0) throw new Error('</Objects> not found');
	const patched = xml.slice(0, close) + added + xml.slice(close);
	const links = linksXml;
	let addedLinks = '';
	let linkCount = 0;
	for (const m of links.matchAll(/[ \t]*<WaitingLink SourceId="([^"]+)" TargetId="([^"]+)">[\s\S]*?<\/WaitingLink>\r?\n/g)) {
		for (const gm of guidMaps) {
			const src = gm.get(m[1]), dst = gm.get(m[2]);
			if (src && dst) {
				addedLinks += m[0].replace(`SourceId="${m[1]}" TargetId="${m[2]}"`, `SourceId="${src}" TargetId="${dst}"`);
				linkCount++;
			}
		}
	}
	const wlClose = links.indexOf('\t</WaitingLinks>');
	if (wlClose < 0) throw new Error('</WaitingLinks> not found');
	const patchedLinks = links.slice(0, wlClose) + addedLinks + links.slice(wlClose);
	report.push(`waiting links cloned: ${linkCount}`);

	return { patched, patchedLinks, clones, proxies, report, addedLength: added.length };
}
export { readFromPak };
