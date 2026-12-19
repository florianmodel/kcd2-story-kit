import test from 'node:test';
import assert from 'node:assert/strict';
import { cloneLevelObjects } from './index.mjs';
import { newGuid } from './clone-guid.mjs';

const xml = '<Objects><Entity Name="donor [sample]" EntityClass="Anchor" EntityId="10" EntityGuid="aaaa" Pos="1,2,3" EditorLayer="old" /></Objects>';
const options = {
  xml, linksXml: '<WaitingLinks>\n\t</WaitingLinks>',
  recipes: [{ tag: 'sample', anchor: 'Anchor', newName: 'copy', kind: 'test', place: 'test', to: { x: 4, y: 5, z: 6 } }],
  proxyRecipes: [{ name: 'proxy', pos: { x: 0, y: 0, z: 0 } }],
  layer: 'layer', firstId: 10, reservedIds: [11], extraXml: '',
};

test('allocates around existing and reserved IDs deterministically', () => {
  const result = cloneLevelObjects(options);
  assert.equal(result.clones[0].anchorId, '12');
  assert.equal(result.clones[0].anchorNew, newGuid('copy|aaaa'));
  assert.equal(result.proxies[0].id, '13');
  assert.match(result.patched, /Pos="4.0000,5.0000,6.0000"/);
  assert.deepEqual(cloneLevelObjects(options), result);
  assert.equal(options.recipes[0].to.x, 4);
});

test('rejects missing donors and malformed link containers', () => {
  assert.throws(() => cloneLevelObjects({ ...options, xml: '<Objects></Objects>' }), /no entities/);
  assert.throws(() => cloneLevelObjects({ ...options, linksXml: '' }), /WaitingLinks/);
});

test('workplace clones retain tool coordinates and private cross-prefab links', () => {
  const src = xml.replace(' /></Objects>', '><EntityLinks><Link TargetId="21" TargetGuid="bbbb" Name="tool" /></EntityLinks></Entity><Entity Name="tool [tools]" EntityClass="ItemSlot" EntityId="21" EntityGuid="bbbb" Pos="2,2,3" EditorLayer="old" /></Objects>');
  const linksXml = '<WaitingLinks>\n<WaitingLink SourceId="aaaa" TargetId="bbbb"><LinkDefinition>tool</LinkDefinition></WaitingLink>\n\t</WaitingLinks>';
  const recipes = ['one','two'].map(newName => ({...options.recipes[0], newName, linkedTags:['tools']}));
  const r = cloneLevelObjects({...options, xml:src, linksXml, recipes});
  for (const c of r.clones) {
    const tool = c.entities[1];
    assert.ok(r.patchedLinks.includes(`SourceId="${c.anchorNew}" TargetId="${tool.newGuid}"`));
    assert.ok(r.patched.includes(`TargetId="${tool.id}" TargetGuid="${tool.newGuid}"`));
  }
  assert.equal(r.patched.match(/Pos="5.0000,5.0000,6.0000"/g).length, 2);
  assert.throws(() => cloneLevelObjects({...options, recipes}), /Missing linked/);
});
