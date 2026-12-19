import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderVoices, wavSeconds } from './voice.ts';
import { voicePack } from './voice-pack.ts';

test('external offline provider produces deterministic indexed assets', () => {
  const dir = mkdtempSync(join(tmpdir(), 'voice-test-'));
  try {
    const provider = join(dir, 'fake.mjs'), out = join(dir, 'out');
    writeFileSync(provider, `
import { writeFileSync } from 'node:fs';
const [, , request, wav, lip] = process.argv;
const b = Buffer.alloc(46);
b.write('RIFF'); b.writeUInt32LE(38, 4); b.write('WAVEfmt ', 8);
b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28);
b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
b.write('data', 36); b.writeUInt32LE(2, 40);
writeFileSync(wav, b); writeFileSync(lip, 'test lip');
`);
    const lines = [{ id: 'b', actor: 'NPC', text: 'Hello' }, { id: 'a', actor: 'NPC', text: 'Good day' }];
    renderVoices(lines, out, provider);
    const manifest = readFileSync(join(out, 'manifest.json'), 'utf8');
    const parsed = JSON.parse(manifest);
    assert.deepEqual(parsed.lines.map((l: { id: string }) => l.id), ['a', 'b']);
    assert.ok(existsSync(join(out, parsed.lines[0].wav)));
    assert.ok(existsSync(join(out, parsed.lines[0].lip)));
    renderVoices([...lines].reverse(), out, provider);
    assert.equal(readFileSync(join(out, 'manifest.json'), 'utf8'), manifest);
    const dest = join(dir,'English.pak');
    const packLines = lines.map(l => ({...l,namespace:'nsp_demo',abbreviation:'test'}));
    voicePack(packLines,out,dest,() => Buffer.from('mock ogg'));
    const archive = readFileSync(dest);
    assert.ok(archive.includes('dialog/kutnohorsko/nsp_demo/test_b.ogg'));
    assert.ok(!archive.includes('dialog/nsp_demo/'), 'a missing level folder produces silent dialogue');
    assert.throws(() => voicePack([{...packLines[0]!,text:'Edited'}],out,dest), /changed or missing/);
    assert.throws(() => voicePack([{...packLines[0]!,abbreviation:undefined}],out,dest), /voicePrefix/);
    assert.throws(() => renderVoices([lines[0]!, lines[0]!], out, provider));
    assert.throws(() => renderVoices(lines, out, provider, { visemes: true }), /requires sapi/);
    writeFileSync(provider, "import { writeFileSync } from 'node:fs'; writeFileSync(process.argv[3], 'bad');");
    assert.throws(() => renderVoices(lines, out, provider), /WAV/);
    assert.equal(readFileSync(join(out, 'manifest.json'), 'utf8'), manifest);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('SAPI captures a file-only viseme timeline', {
  skip: process.platform !== 'win32' || process.env.TEST_SAPI !== '1',
}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'sapi-test-'));
  try {
    renderVoices([{ id: 'hello', actor: 'NPC', text: 'Good morning, friend.' }], dir, 'sapi', { visemes: true });
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    const line = manifest.lines[0];
    assert.equal(line.text, 'Good morning, friend.');
    assert.ok(line.wavHash && line.visemesHash);
    const poses = JSON.parse(readFileSync(join(dir, line.visemes), 'utf8'));
    assert.ok(poses.length > 0);
    let end = 0;
    for (const pose of poses) {
      assert.equal(pose.ticks,end);
      end += pose.durationTicks;
    }
    assert.equal(end, Math.round(wavSeconds(readFileSync(join(dir,line.wav))) * 1e7));
    assert.ok(poses.every((p: { ticks: number; viseme: number }) => p.ticks >= 0 && Number.isInteger(p.viseme)));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
