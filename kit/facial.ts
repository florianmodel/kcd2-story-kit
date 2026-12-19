import { crc32 } from 'node:zlib';
import type { MouthPose } from './lip-timing.ts';
import { validatePoses } from './lip-timing.ts';

// Original, conservative pose weights. These are rig controls, not mesh vertices.
// One 30 Hz sample per frame, with a short crossfade between neighboring cues.
const controls = ['C_jawDrop','C_mouthStretch','C_press','C_bite','C_O','C_U','C_funnel',
  'L_upLipRaise','R_upLipRaise','L_lowLipDepressor','R_lowLipDepressor'];
const pose: Record<MouthPose['shape'],number[]> = {
  // jaw, stretch, press, bite, O, U, funnel, upper lip, lower lip
  X: [0,0,0,0,0,0,0,0,0],
  A: [0,0,.39,0,0,0,0,0,0],
  B: [.035,.04,0,0,0,0,0,.10,.045],
  C: [.14,.105,0,0,0,0,0,.105,.12],
  D: [.30,.19,0,0,0,0,0,.10,.165],
  E: [.155,.035,0,0,.27,.055,.17,.025,.05],
  F: [.065,0,0,0,.05,.39,.245,0,.005],
  G: [.038,0,0,.37,0,0,0,.12,0],
  H: [.105,.065,0,0,0,0,0,.085,.095],
};

export type FacialClip = {path:string; frames:number; tracks:Map<string,number[]>};
export function animateSpeech(oggPath:string, poses:MouthPose[], seconds:number): FacialClip {
  if (!/^dialog\/[a-z0-9_]+\/[a-z0-9_]+\/[a-z0-9_]+\.ogg$/i.test(oggPath)) throw Error('Invalid dialogue path');
  const path = 'animations/humans/facials/' + oggPath.toLowerCase().replace(/\.ogg$/,'.caf');
  const frames = Math.round(seconds*30);
  if (path.length >= 256 || frames < 2 || frames >= 65535) throw Error('Unsupported facial path or duration');
  validatePoses(poses,seconds);
  const tracks = new Map(controls.map(c=>['FA_POSE_'+c,[] as number[]]));
  let index = 0;
  for (let i=0;i<=frames;i++) {
    const t = i/30*1e7;
    while (index+1 < poses.length && t >= poses[index+1]!.ticks) index++;
    const current = poses[index]!;
    const start = t-current.ticks, end = current.durationTicks-start;
    const neighbor = poses[index+(start<end?-1:1)]?.shape ?? 'X';
    const mix = .5*Math.max(0,1-Math.min(start,end)/400000);
    const scale = Math.min(1,i/2,(frames-i)/2);
    controls.forEach((c,j) => {
      const col = j<7 ? j : j<9 ? 7 : 8;
      const weight = (1-mix)*pose[current.shape][col]! + mix*pose[neighbor][col]!;
      tracks.get('FA_POSE_'+c)!.push(scale*weight);
    });
  }
  return {path,frames,tracks};
}

// For isolated A/B tests only. A held pose makes it possible to distinguish a
// bound clip from ordinary idle motion without changing the audio or catalogue.
export function diagnosticFacialPose(clip: FacialClip, mode: 'open' | 'neutral'): FacialClip {
  const weights = new Map([
    ['FA_POSE_C_jawDrop', 1], ['FA_POSE_C_mouthStretch', .8],
    ['FA_POSE_L_upLipRaise', .65], ['FA_POSE_R_upLipRaise', .65],
    ['FA_POSE_L_lowLipDepressor', .85], ['FA_POSE_R_lowLipDepressor', .85],
  ]);
  if (clip.frames < 6 || [...weights.keys()].some(key => !clip.tracks.has(key)))
    throw Error('Expected a human speech clip with at least six frames');
  const tracks = new Map<string, number[]>();
  for (const [channel, samples] of clip.tracks) {
    const weight = mode === 'open' ? weights.get(channel) ?? 0 : 0;
    tracks.set(channel, samples.map((_, i) => i >= 3 && i < clip.frames - 2 ? weight : 0));
  }
  return {...clip, tracks};
}

const align = (n:number) => Math.ceil(n/4)*4;
const u32 = (...values:number[]) => {
  const b = Buffer.alloc(values.length*4);
  values.forEach((v,i)=>b.writeUInt32LE(v>>>0,i*4));
  return b;
};
const u16 = (...values:number[]) => {
  const b = Buffer.alloc(values.length*2);
  values.forEach((v,i)=>b.writeUInt16LE(v,i*2));
  return b;
};
function histogram(count:number, slot:number, length:number) {
  const b = Buffer.alloc(length*4);
  b.writeUInt32LE(count,slot*4);
  return b;
}
function transforms(b:Buffer, offset:number) {
  // Reference orientation of the character root. The translation stays zero.
  for (const p of [offset,offset+28]) {
    b.writeFloatLE(Math.SQRT1_2,p+4);
    b.writeFloatLE(Math.SQRT1_2,p+8);
  }
}
function unknownMotion(b:Buffer,offset:number) {
  for (let i=0;i<8;i++) b.writeFloatLE(-10000,offset+4*i);
}

// KCD2 1.5.6 CrCh 0x746, controller chunk 0x0905. One DBA per line keeps
// track references self-contained. No game clip or controller samples are copied.
export function facialDba(clip:FacialClip) {
  const {path,frames,tracks} = clip;
  const n = frames+1, count = 1+tracks.size;
  if (frames<2 || frames>=65535 || !Number.isInteger(frames) || !tracks.size || path.length>=256)
    throw Error('Invalid facial clip');
  const times = Buffer.alloc(align(2*n));
  for (let i=0;i<n;i++) times.writeUInt16LE(i,2*i);
  // Format 1 key times (uint16), format 2 translations (float XYZ) and one
  // format 8 constant root rotation (two packed identity quaternions).
  const streams = [u16(0,frames),times,Buffer.alloc(24)];
  const controllers = [u32(crc32('Human_Male'),0,0,0,0)];
  for (const [channel,samples] of tracks) {
    if (samples.length !== n || samples.some(x=>!Number.isFinite(x) || x<0 || x>1)) throw Error('Bad pose samples');
    const v = Buffer.alloc(12*n);
    samples.forEach((x,i)=>v.writeFloatLE(x,12*i));
    controllers.push(u32(crc32(channel),1,controllers.length,-1,-1));
    streams.push(v);
  }
  streams.push(u32(0xffefffff,0xdffffdff,0xffefffff,0xdffffdff));
  let length = 0;
  const offsets = streams.map(s => -(length+=s.length));
  const table = Buffer.concat([
    u32(count,1,2,1), u16(2,n),histogram(2,1,7),
    u16(2,...Array<number>(tracks.size).fill(n)),histogram(count,2,9),
    u16(2),histogram(1,8,9),u32(...offsets,-length),
  ]);
  const descriptor = Buffer.alloc(140);
  u32(2,100,1).copy(descriptor);
  descriptor.writeFloatLE(1/30,12);
  descriptor.writeUInt32LE(frames,20);
  transforms(descriptor,44);
  unknownMotion(descriptor,100);
  descriptor.writeUInt16LE(count,134);
  descriptor.writeUInt32LE(2+path.length+descriptor.length,136);
  const metadata = Buffer.concat([u16(path.length),Buffer.from(path,'ascii'),descriptor,...controllers]);
  // The resident controller storage can be expanded in place by the loader.
  const base = align(32+table.length+4);
  const reserved = Math.max(0,68+48*count-base-align(metadata.length));
  const data = Buffer.concat([table,u32(reserved),Buffer.alloc(base-32-table.length-4+reserved),
    metadata,Buffer.alloc(align(metadata.length)-metadata.length),...streams.reverse()]);
  return Buffer.concat([Buffer.from('CrCh'),u32(0x746,1,16,0x0905100d,1,data.length,32),data]);
}

export const dbaName = (clip:FacialClip) => clip.path.replace(/\.caf$/,'.dba');

const recordSize = 404;
const imgType = 0x09713007;
// A facial IMG is a whole-language catalogue. Only use a local copy. Reject
// other layouts, duplicate paths and foreign DBA hashes instead of overwriting.
export function extendFacialIndex(img:Buffer, clips:FacialClip[]) {
  if (img.length<16 || img.toString('ascii',0,4)!=='CrCh' || img.readUInt32LE(4)!==0x746 ||
      img.readUInt32LE(12)!==16 || img.length!==16+img.readUInt32LE(8)*(16+recordSize))
    throw Error('Unsupported facial index layout');
  const original = img.readUInt32LE(8), count = original+clips.length;
  const first = 16+original*16, start = 16+count*16;
  const out = Buffer.alloc(start+recordSize*count);
  img.copy(out,0,0,16);
  out.writeUInt32LE(count,8);
  const added = new Set<string>(), hashes = new Set<number>();
  for (const clip of clips) {
    const hash = crc32(dbaName(clip));
    if (clip.path.length>=256 || added.has(clip.path) || hashes.has(hash)) throw Error('Conflicting facial clip');
    added.add(clip.path); hashes.add(hash);
  }
  for (let i=0;i<count;i++) {
    const header = 16+i*16, record = start+i*recordSize;
    if (i<original) {
      const src = first+i*recordSize;
      if (img.readUInt32LE(header)!==imgType || img.readUInt32LE(header+4)!==i+1 ||
          img.readUInt32LE(header+8)!==recordSize || img.readUInt32LE(header+12)!==src)
        throw Error('Unexpected facial index entry '+i);
      const end = img.indexOf(0,src+4);
      if (end<0 || end>=src+260 || added.has(img.toString('ascii',src+4,end).toLowerCase()) ||
          hashes.has(img.readUInt32LE(src+264))) throw Error('Invalid or overlapping facial index entry '+i);
    } else {
      const clip = clips[i-original]!;
      out.writeUInt32LE(6,record);
      out.write(clip.path,record+4,'ascii');
      out.writeUInt32LE(crc32(dbaName(clip)),record+264);
      unknownMotion(out,record+268);
      out.writeFloatLE(clip.frames/30,record+304);
      out.writeFloatLE(clip.frames/30,record+308);
      out.writeUInt32LE(1+clip.tracks.size,record+312);
      transforms(out,record+316);
    }
    out.writeUInt32LE(imgType,header);
    out.writeUInt32LE(i+1,header+4);
    out.writeUInt32LE(recordSize,header+8);
    out.writeUInt32LE(record,header+12);
  }
  img.copy(out,start,first);
  return out;
}
