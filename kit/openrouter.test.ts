import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { VoiceLine } from './graph.ts';
import { renderOpenRouter } from './openrouter.ts';
import { voicePack } from './voice-pack.ts';
import { renderVoices, wavSeconds } from './voice.ts';

const line: VoiceLine = { id:'nsp_demo_test', text:'The gate is open.', actor:'nsp_demo_guard',
  namespace:'nsp_demo',abbreviation:'bmcf',
  speech:{openrouter:{voice:'alice',model:'elevenlabs/eleven-v4',direction:'wryly'}} };
const sample = () => new Response(new Uint8Array(48000).fill(5),{headers:{'Content-Type':'audio/pcm;rate=24000'}});

test('an OpenRouter cast cannot silently revert to default speech or a stale Windows manifest', async t=>{
  const dir = mkdtempSync(join(tmpdir(),'kit-cast-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  assert.throws(()=>renderVoices([line],dir,'sapi'),/with OpenRouter/);
  const [recording] = await renderOpenRouter([line],dir,{apiKey:'mock-only',request:async()=>sample()});
  writeFileSync(join(dir,'manifest.json'),JSON.stringify({
    version:1,provider:'sapi',lines:[{...recording,voice:undefined}],
  }));
  assert.throws(()=>voicePack([line],dir,join(dir,'test.pak'),b=>b),/with OpenRouter/);
});

test('OpenRouter sends only the selected performance and reuses verified recordings offline', async t => {
  const dir = mkdtempSync(join(tmpdir(),'kit-speech-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let calls = 0;
  const request:typeof fetch = async (url,init) => {
    calls++;
    assert.equal(url,'https://openrouter.ai/api/v1/audio/speech');
    assert.equal(new Headers(init?.headers).get('authorization'),'Bearer mock-only');
    assert.equal(init?.redirect,'error');
    assert.deepEqual(JSON.parse(String(init?.body)),{
      model:'elevenlabs/eleven-v4',voice:'alice',input:'[wryly] The gate is open.',response_format:'pcm',
    });
    return sample();
  };
  const entries = await renderOpenRouter([line],dir,{apiKey:'mock-only',request});
  assert.equal(wavSeconds(readFileSync(join(dir,entries[0]!.wav))),1);
  assert.equal(entries[0]!.text,line.text);
  assert.ok(!readFileSync(join(dir,'manifest.json'),'utf8').includes('mock-only'));
  await renderOpenRouter([line],dir,{offline:true,request});
  assert.equal(calls,1);
  const pack = (l:VoiceLine) => voicePack([l],dir,join(dir,'test.pak'),b=>b);
  pack(line);
  for (const change of [{voice:'lily'},{model:'other'},{direction:'laughing'}]) {
    const changed = {...line,speech:{openrouter:{...line.speech!.openrouter!,...change}}};
    assert.throws(()=>pack(changed),/Render voices again/);
    await assert.rejects(renderOpenRouter([changed],dir,{offline:true,request}),/Missing recording/);
  }
  writeFileSync(join(dir,entries[0]!.wav),'changed');
  await assert.rejects(renderOpenRouter([line],dir,{offline:true,request}),/Changed cached WAV/);
  assert.equal(calls,1);
});

test('missing cast, rejected requests and silent PCM cannot publish a voice manifest',async t=>{
  const dir = mkdtempSync(join(tmpdir(),'kit-speech-errors-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const apiKey = 'dummy-test-only';
  await assert.rejects(renderOpenRouter([line,{...line,id:'b',speech:undefined}],dir,
    {apiKey,request:async()=>assert.fail('preflight should run before any request')}),/speech.openrouter/);
  await assert.rejects(renderOpenRouter([line],dir,{apiKey,request:async()=>
    Response.json({error:{message:apiKey}},{status:403})}),/403.*\[redacted\]/);
  await assert.rejects(renderOpenRouter([line],dir,{apiKey,request:async()=>
    new Response(new Uint8Array(48000),{headers:{'Content-Type':'audio/pcm'}})}),/Silent/);
  assert.throws(()=>readFileSync(join(dir,'manifest.json')),/ENOENT/);
});
