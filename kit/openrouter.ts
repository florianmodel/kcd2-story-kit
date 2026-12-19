import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { VoiceLine } from './graph.ts';
import { wavSeconds } from './voice.ts';
import { alignSpeech } from './lip-timing.ts';

const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const endpoint = 'https://openrouter.ai/api/v1/audio/speech';

export function speechRequest(line: VoiceLine) {
  const role = line.speech?.openrouter;
  if (!role?.voice || !role.model) throw Error('Set speech.openrouter for ' + line.actor);
  const input = role.direction ? '[' + role.direction + '] ' + line.text : line.text;
  const body = {model:role.model,voice:role.voice,input,response_format:'pcm'};
  return {body, contentHash:digest(JSON.stringify(body))};
}

function pcmWave(pcm: Buffer) {
  // OpenRouter audio/speech PCM is signed little-endian mono at 24 kHz.
  if (pcm.length < 4800 || pcm.length % 2 || pcm.subarray(0,4).toString() === 'RIFF')
    throw Error('Unexpected raw PCM response');
  let peak = 0;
  for (let i=0;i<pcm.length;i+=2) peak = Math.max(peak,Math.abs(pcm.readInt16LE(i)));
  if (peak < 64) throw Error('Silent speech response');
  const h = Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(pcm.length+36,4); h.write('WAVEfmt ',8);
  h.writeUInt32LE(16,16); h.writeUInt16LE(1,20); h.writeUInt16LE(1,22);
  h.writeUInt32LE(24000,24); h.writeUInt32LE(48000,28); h.writeUInt16LE(2,32);
  h.writeUInt16LE(16,34); h.write('data',36); h.writeUInt32LE(pcm.length,40);
  return Buffer.concat([h,pcm]);
}

export async function renderOpenRouter(lines: VoiceLine[], outDir: string, options: {
  apiKey?: string; request?: typeof fetch; offline?: boolean; visemes?: boolean;
} = {}) {
  const jobs = [...lines].sort((a,b) => a.id.localeCompare(b.id)).map(line => ({line,...speechRequest(line)}));
  if (!jobs.length || new Set(lines.map(l=>l.id)).size !== lines.length) throw Error('Missing or duplicate speech lines');
  mkdirSync(outDir,{recursive:true});
  const entries = [];
  for (const {line,body,contentHash} of jobs) {
    // Reuse successful responses on retries even when a later line failed.
    const wav = contentHash + '.wav', path = join(outDir,wav);
    let bytes: Buffer;
    if (existsSync(path)) {
      bytes = readFileSync(path);
      if (digest(bytes) !== readFileSync(path+'.sha256','utf8').trim()) throw Error('Changed cached WAV ' + line.id);
    } else {
      if (options.offline) throw Error('Missing recording for ' + line.id + '. Render with the voices command first.');
      const key = options.apiKey ?? process.env.OPENROUTER_API_KEY;
      if (!key) throw Error('Set OPENROUTER_API_KEY to render missing recordings');
      const result = await (options.request ?? fetch)(endpoint,{
        method:'POST', redirect:'error', signal:AbortSignal.timeout(90000),
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        body:JSON.stringify(body),
      });
      const type = result.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
      if (!result.ok || !['audio/pcm','audio/x-pcm','audio/l16','application/octet-stream'].includes(type ?? '')) {
        const detail = await result.json().catch(()=>null) as {error?:{message?:unknown}} | null;
        const message = detail?.error?.message;
        const reason = typeof message === 'string' ? message.replaceAll(key,'[redacted]').slice(0,200) : '';
        throw Error('Speech request for '+line.id+' failed ('+result.status+', '+type+') '+reason);
      }
      bytes = pcmWave(Buffer.from(await result.arrayBuffer()));
      writeFileSync(path+'.tmp',bytes);
      writeFileSync(path+'.sha256',digest(bytes));
      renameSync(path+'.tmp',path);
    }
    const seconds = wavSeconds(bytes);
    const visemes = contentHash + '.visemes.json';
    const timing = options.visemes ? JSON.stringify(alignSpeech(path,line.text,seconds),null,2)+'\n' : undefined;
    if (timing) writeFileSync(join(outDir,visemes),timing);
    entries.push({id:line.id,actor:line.actor,text:line.text,model:body.model,voice:body.voice,
      contentHash,wav,wavHash:digest(bytes),lip:null,lipHash:null,
      ...(timing ? {visemes,visemesHash:digest(timing),alignment:'rhubarb'} : {})});
  }
  writeFileSync(join(outDir,'manifest.json.tmp'),JSON.stringify({version:1,provider:'openrouter',lines:entries},null,2)+'\n');
  renameSync(join(outDir,'manifest.json.tmp'),join(outDir,'manifest.json'));
  return entries;
}
