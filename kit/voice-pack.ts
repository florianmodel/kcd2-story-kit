import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { VoiceLine } from './graph.ts';
import { buildStoredZip } from './zip.ts';
import { speakerVoice, wavSeconds } from './voice.ts';
import { speechRequest } from './openrouter.ts';
import { validatePoses } from './lip-timing.ts';
import { animateSpeech } from './facial.ts';

const index = z.object({
  version: z.literal(1),
  provider: z.string(),
  lines: z.array(z.object({
    id: z.string(), actor: z.string(), text: z.string(), voice: z.string().optional(),
    contentHash:z.string().optional(), model:z.string().optional(),
    alignment:z.string().optional(), visemesHash:z.string().optional(),
    visemes:z.string().regex(/^[a-f0-9]{64}\.visemes\.json$/).optional(),
    wav: z.string().regex(/^[a-f0-9]{64}\.wav$/), wavHash: z.string(),
  })),
});

export function voiceTimings(rendered: string) {
  const manifest = index.parse(JSON.parse(readFileSync(join(rendered,'manifest.json'),'utf8')));
  return new Map(manifest.lines.map(row => [row.id,wavSeconds(readFileSync(join(rendered,row.wav)))]));
}

function vorbis(wav: Buffer): Buffer {
  const result = spawnSync(process.env.KIT_FFMPEG || 'ffmpeg',
    ['-v','error','-i','pipe:0','-ac','1','-c:a','libvorbis','-q:a','5','-f','ogg','pipe:1'],
    {input:wav, maxBuffer:32*1024*1024, windowsHide:true});
  if (result.error || result.status !== 0 || result.stdout.toString('ascii',0,4) !== 'OggS')
    throw new Error('Cannot encode Vorbis. Set KIT_FFMPEG to an FFmpeg executable with libvorbis. ' +
      (result.error?.message ?? result.stderr.toString()));
  return result.stdout;
}

// The compiler places its voice namespaces directly under the Kuttenberg level.
// KCD2 mounts a pak without the level directory too, but the responses stay silent.
function recordings(lines: VoiceLine[], rendered: string) {
  const manifest = index.parse(JSON.parse(readFileSync(join(rendered,'manifest.json'),'utf8')));
  const sources = new Map(manifest.lines.map(row => [row.id,row]));
  return lines.map(line => {
    const row = sources.get(line.id);
    if (!row || row.actor !== line.actor || row.text !== line.text || row.voice !== speakerVoice(line, manifest.provider) ||
        (manifest.provider === 'openrouter' && (row.contentHash !== speechRequest(line).contentHash || row.model !== line.speech?.openrouter?.model)))
      throw new Error('Render voices again for changed or missing line ' + line.id);
    if (!line.abbreviation) throw new Error('Set voicePrefix on actor ' + line.actor);
    const wav = readFileSync(join(rendered,row.wav));
    if (createHash('sha256').update(wav).digest('hex') !== row.wavHash) throw new Error('Changed WAV ' + line.id);
    return {path: `dialog/kutnohorsko/${line.namespace}/${line.abbreviation}_${line.id}.ogg`, wav, row};
  });
}

export function voicePack(lines: VoiceLine[], rendered: string, dest: string, encode = vorbis) {
  const entries = recordings(lines,rendered).map(({path,wav})=>({path,data:encode(wav)}));
  writeFileSync(dest,buildStoredZip(entries));
}

export function facialClips(lines: VoiceLine[], rendered: string) {
  return recordings(lines,rendered).map(({path,wav,row}) => {
    if (row.alignment !== 'rhubarb' || !row.visemes) throw Error('Render with OpenRouter and --visemes for '+row.id);
    const bytes = readFileSync(join(rendered,row.visemes));
    if (createHash('sha256').update(bytes).digest('hex') !== row.visemesHash) throw Error('Changed mouth timeline '+row.id);
    const seconds = wavSeconds(wav);
    return animateSpeech(path,validatePoses(JSON.parse(bytes.toString('utf8')),seconds),seconds);
  });
}
