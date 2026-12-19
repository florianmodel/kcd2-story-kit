import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Actor } from './schema.ts';
import { writeCast } from './cast.ts';

const actor: Actor = {
  did: 'anna', guid: '8ee9ceb6-13f0-48d5-9009-3f97d46de10c',
  name: 'Anna & "Co" <test>', cls: 1, faction: 'friends', archetype: 0,
  skald: { age: 1, gender: 0, voice: 87, cat: 'generic christian' },
  preset: 'outfit & gear', talks: true, female: false,
};

test('creates, merges and replaces cast blocks and registers sources', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kcd-cast-'));
  const read = (file: string) => fs.readFileSync(path.join(dir, file), 'utf8');
  try {
    writeCast(dir, 'demo', 'nsp_demo', [actor]);
    const soul = 'Libs/Tables/rpg/soul__demo.xml';
    const loc = 'Localization/text__demo.xml';
    assert.match(read(loc), /Anna &amp; &quot;Co&quot; &lt;test&gt;/);
    assert.match(read('Libs/Storm/equipment/nsp_demo.xml'), /outfit &amp; gear/);
    const second = { ...actor, guid: '6d0b2f5a-7439-4691-aa28-569fbca54bd3', talks: false };
    writeCast(dir, 'demo', 'quest_two', [second]);
    writeCast(dir, 'demo', 'nsp_demo', [{ ...actor, name: 'Updated' }]);
    assert.match(read(soul), /quest_two_anna/);
    assert.equal((read(soul).match(/soul_name="nsp_demo_anna"/g) ?? []).length, 1);
    assert.match(read(loc), /Updated/);
    const contexts = 'Libs/Storm/contexts/nsp_demo_dialogue.xml';
    writeCast(dir, 'demo', 'nsp_demo', [{ ...actor, disableReputationDenial: true }]);
    assert.match(read(contexts), /crime_disabledDenialDialog/);
    writeCast(dir, 'demo', 'nsp_demo', [{ ...actor, name: 'Updated' }]);
    assert.doesNotMatch(read(contexts), /crime_disabledDenialDialog/);
    const root = read('Libs/Storm/storm__demo.xml');
    assert.equal((root.match(/roles\\nsp_demo.xml/g) ?? []).length, 1);
    assert.match(root, /quest_two/);
    assert.doesNotMatch(read('Libs/Storm/roles/quest_two.xml'), /addRole/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('rejects duplicate identities before writing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kcd-cast-'));
  try {
    assert.throws(() => writeCast(dir, 'demo', 'quest', [actor, actor]), /duplicate did/);
    assert.throws(() => writeCast(dir, 'demo', 'quest', [actor, { ...actor, did: 'other' }]), /GUID/);
    assert.deepEqual(fs.readdirSync(dir), []);
    writeCast(dir, 'demo', 'quest', [actor]);
    assert.throws(() => writeCast(dir, 'demo', 'other', [actor]), /already exists/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('replaces legacy markers and preserves unrelated rows', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kcd-cast-'));
  const file = path.join(dir, 'Localization/text__demo.xml');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '<Table><Row>keep</Row><!-- nsp_demo cast --><Row>old</Row><!-- /nsp_demo cast --></Table>');
    writeCast(dir, 'demo', 'nsp_demo', [actor]);
    const xml = fs.readFileSync(file, 'utf8');
    assert.match(xml, /keep/);
    assert.doesNotMatch(xml, /old/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
