import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const cue = z.object({
  start:z.number().nonnegative(), end:z.number().positive(),
  value:z.enum(['A','B','C','D','E','F','G','H','X']),
});
export const mouthPose = z.object({
  shape:cue.shape.value, ticks:z.number().int().nonnegative(), durationTicks:z.number().int().positive(),
});
export type MouthPose = z.infer<typeof mouthPose>;

export function validatePoses(data:unknown, seconds:number) {
  const poses = z.array(mouthPose).min(1).parse(data);
  let end = 0;
  for (const pose of poses) {
    if (pose.ticks !== end) throw Error('Discontinuous mouth timeline');
    end += pose.durationTicks;
  }
  if (end !== Math.round(seconds*1e7)) throw Error('Mouth timeline does not match the WAV');
  if (poses.every(p=>p.shape === 'X')) throw Error('No speech detected in recording');
  return poses;
}

export function mouthTimeline(raw:unknown, seconds:number) {
  const cues = z.object({mouthCues:z.array(cue).min(1)}).parse(raw).mouthCues;
  const ticks = Math.round(seconds*1e7);
  const poses = cues.map(({start,end,value},i) => {
    const begin = Math.round(start*1e7), stop = Math.round(end*1e7);
    const last = i === cues.length-1;
    // Rhubarb reports centiseconds. Snap only the final rounding remainder.
    if (last && Math.abs(stop-ticks)>100001) throw Error('Wrong recording duration in Rhubarb output');
    return {shape:value,ticks:begin,durationTicks:(last?ticks:stop)-begin};
  });
  return validatePoses(poses,seconds);
}

export function alignSpeech(wav:string, text:string, seconds:number) {
  const dir = mkdtempSync(join(tmpdir(),'kit-align-'));
  try {
    const dialog = join(dir,'line.txt');
    const output = join(dir,'alignment.json');
    writeFileSync(dialog,text);
    const proc = spawnSync(process.env.KIT_RHUBARB || 'rhubarb',
      ['-q','-f','json','--threads','2','--dialogFile',dialog,'-o',output,wav],
      {windowsHide:true,encoding:'utf8',timeout:120000});
    if (proc.status !== 0 || proc.error)
      throw Error('Set KIT_RHUBARB to the Rhubarb executable. ' + (proc.error?.message ?? proc.stderr));
    return mouthTimeline(JSON.parse(readFileSync(output,'utf8')),seconds);
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
