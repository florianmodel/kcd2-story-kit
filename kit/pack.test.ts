import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateSource, packMod } from './pack.ts';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'kcd-pack-'));
  const src = join(root, 'src');
  const put = (path: string, value: string) => {
    const parts = path.split('/');
    const name = parts.pop()!;
    const dir = join(src, ...parts);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), value);
  };
  put('mod.manifest', '<kcd_mod><modid>sample</modid></kcd_mod>');
  put('Localization/text__sample.xml', '<Table><Row><Cell>hello</Cell></Row></Table>');
  put('Quests/a.xml', '<Module Name="one"><Text StringName="hello"/></Module>');
  put('Scripts/a.lua', 'script');
  put('Libs/b.lua', 'lib');
  put('Levels/a.xml', 'level'); // Levels are deliberately outside XML validation.
  put('Other/ignored.txt', 'ignored');
  return { root, src, put, clean: () => rmSync(root, { recursive: true, force: true }) };
}

function names(zip: Buffer): string[] {
  const result: string[] = [];
  let offset = 0;
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    const size = zip.readUInt32LE(offset + 18);
    const length = zip.readUInt16LE(offset + 26);
    const extra = zip.readUInt16LE(offset + 28);
    result.push(zip.subarray(offset + 30, offset + 30 + length).toString());
    offset += 30 + length + extra + size;
  }
  return result;
}

test('packs deterministic whitelisted data and language archives', () => {
  const f = fixture();
  try {
    const dest = join(f.root, 'out');
    packMod(f.src, dest, 'sample', ['English', 'German']);
    const pak = readFileSync(join(dest, 'Data/sample.pak'));
    assert.deepEqual(names(pak), ['Libs/b.lua', 'Quests/a.xml', 'Scripts/a.lua']);
    assert.deepEqual(names(readFileSync(join(dest, 'Localization/English_xml.pak'))), ['text__sample.xml']);
    assert.deepEqual(readFileSync(join(dest, 'Localization/German_xml.pak')), readFileSync(join(dest, 'Localization/English_xml.pak')));
    assert.equal(readFileSync(join(dest, 'mod.manifest'), 'utf8'), '<kcd_mod><modid>sample</modid></kcd_mod>');
    packMod(f.src, dest, 'sample', ['English']);
    assert.deepEqual(readFileSync(join(dest, 'Data/sample.pak')), pak);
    packMod(f.src, dest, 'sample', [], { includeLevels: true, ipc: true });
    assert.ok(names(readFileSync(join(dest, 'Data/sample.pak'))).includes('Levels/a.xml'));
    assert.ok(existsSync(join(dest, 'ipc')));
  } finally { f.clean(); }
});

test('aggregates validation errors before writing output', () => {
  const f = fixture();
  try {
    f.put('mod.manifest', '<modid>wrong</modid>');
    f.put('Localization/text__sample.xml', '<Table><Row><Cell>x</Cell></Row><Row><Cell>x</Cell></Row></Table>');
    f.put('Quests/b.xml', '<Module Name="one"><Definition File="../outside"/><Text StringName="missing"/></Module>');
    const dest = join(f.root, 'out');
    assert.throws(() => packMod(f.src, dest, 'sample', []), (err: unknown) => {
      assert.ok(err instanceof Error);
      for (const fragment of ['Manifest modid', 'Duplicate text', 'defined twice', 'unsafe Definition', 'no text row'])
        assert.ok(err.message.includes(fragment), err.message);
      return true;
    });
    assert.equal(existsSync(dest), false);
  } finally { f.clean(); }
});

test('parses attributes, text and comments as XML', () => {
  const f = fixture();
  try {
    f.put('mod.manifest', "<kcd_mod><!-- <modid>wrong</modid> --><modid> sample </modid></kcd_mod>");
    f.put('Quests/a.xml', `<Root><!-- <Module Name="one"/> -->
      <Module Other="x" Name = 'one'><Text Other='x' StringName = 'a&amp;b'/></Module>
    </Root>`);
    f.put('Localization/text__sample.xml', '<Table><Row>\n<Cell> a&amp;b </Cell></Row></Table>');
    validateSource(f.src, 'sample');
    f.put('Quests/b.xml', "<Root><Module Extra='x' Name='one'/></Root>");
    assert.throws(() => validateSource(f.src, 'sample'), /defined twice/);
  } finally { f.clean(); }
});

test('aggregates malformed XML in manifest, quests, libs and localization', () => {
  const f = fixture();
  try {
    f.put('mod.manifest', '<kcd_mod><modid>sample</kcd_mod>');
    f.put('Quests/a.xml', '<Module>');
    f.put('Libs/b.xml', '<Lib attr=unquoted/>');
    f.put('Localization/extra.xml', '<Table><Row></Table>');
    f.put('Localization/text__sample.xml', '<Table>');
    assert.throws(() => validateSource(f.src, 'sample'), (error: unknown) => {
      assert.ok(error instanceof Error);
      for (const path of ['mod.manifest', 'Quests/a.xml', 'Libs/b.xml', 'Localization/extra.xml', 'Localization/text__sample.xml'])
        assert.ok(error.message.includes(path + ': invalid XML'), error.message);
      return true;
    });
  } finally { f.clean(); }
});
