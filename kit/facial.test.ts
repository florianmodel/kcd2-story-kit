import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { animateSpeech, dbaName, diagnosticFacialPose, extendFacialIndex, facialDba } from './facial.ts';
import { mouthTimeline } from './lip-timing.ts';
import { main } from './cli.ts';

const cues = [{start:0,end:.1,value:'X'},{start:.1,end:.3,value:'A'},
  {start:.3,end:.7,value:'D'},{start:.7,end:1,value:'X'}];
const ogg = 'dialog/kutnohorsko/nsp_demo/bmcf_demo_Foo.ogg';
const clip = animateSpeech(ogg,mouthTimeline({mouthCues:cues},1),1);

test('global facial overrides require a voiced local build',()=>{
  for (const command of ['release','deploy']) {
    assert.throws(()=>main([command,'facial_fixture','--voice=German','--local-facials']),/npm run kit/);
  }
  assert.throws(()=>main(['build','fixture','--local-facials']),/npm run kit/);
});

test('mouth motion follows the actual WAV and closes between spoken lines', () => {
  assert.equal(clip.path,'animations/humans/facials/dialog/kutnohorsko/nsp_demo/bmcf_demo_foo.caf');
  const jaw = clip.tracks.get('FA_POSE_C_jawDrop')!;
  assert.equal(jaw.length,31);
  assert.equal(jaw[0],0);
  assert.equal(jaw.at(-1),0);
  assert.equal(jaw[6],0);
  assert.ok(clip.tracks.get('FA_POSE_C_press')![6]! > .25);
  assert.ok(jaw[15]! > .2);
  assert.throws(()=>mouthTimeline({mouthCues:cues},2),/duration/);
  assert.throws(()=>mouthTimeline({mouthCues:cues.slice(1)},1),/Discontinuous/);
  assert.throws(()=>animateSpeech('../other.ogg',[],1),/path/);
});

test('a diagnostic pose isolates clip binding without changing the normal speech or catalogue', () => {
  const original = facialDba(clip);
  const open = diagnosticFacialPose(clip, 'open');
  const neutral = diagnosticFacialPose(clip, 'neutral');
  assert.equal(dbaName(open), dbaName(clip));
  assert.equal(open.frames, clip.frames);
  assert.deepEqual(open.tracks.get('FA_POSE_C_jawDrop'), [0,0,0,...Array(25).fill(1),0,0,0]);
  for (const side of ['L','R']) {
    assert.equal(open.tracks.get('FA_POSE_'+side+'_lowLipDepressor')![15], .85);
    assert.equal(open.tracks.get('FA_POSE_'+side+'_upLipRaise')![15], .65);
  }
  for (const samples of neutral.tracks.values()) assert.ok(samples.every(x => x === 0));
  assert.notDeepEqual(facialDba(open), facialDba(neutral));
  assert.deepEqual(facialDba(clip), original);
  assert.throws(() => diagnosticFacialPose({...clip, frames:5}, 'open'), /six frames/);
});

test('DBA descriptor, 30 Hz motion samples, channel ids and end-relative offsets agree',()=>{
  const b = facialDba(clip);
  const count = clip.tracks.size+1;
  assert.equal(b.readUInt32LE(16),0x0905100d);
  assert.equal(b.readUInt32LE(24),b.length-32);
  assert.equal(b.readUInt32LE(32),count);
  const offsets = 48+2*(count+1+2)+100;
  const padding = offsets+4*(count+1+2+1);
  const descriptor = Math.ceil((padding+4)/4)*4+b.readUInt32LE(padding);
  const meta = descriptor+2+b.readUInt16LE(descriptor);
  assert.equal(b.toString('ascii',descriptor+2,meta),clip.path);
  assert.equal(b.readUInt32LE(meta+20),30);
  assert.equal(b.readUInt16LE(meta+134),count);
  const controllers = descriptor+b.readUInt32LE(meta+136);
  assert.equal(controllers,meta+140);
  assert.equal(b.readUInt32LE(controllers),crc32('Human_Male'));
  const time = b.length+b.readInt32LE(offsets+4);
  assert.equal(b.readUInt16LE(time+60),30);
  let i=1;
  for (const [channel,samples] of clip.tracks) {
    const at = controllers+i*20;
    assert.equal(b.readUInt32LE(at),crc32(channel));
    assert.equal(b.readUInt32LE(at+4),1);
    assert.equal(b.readUInt32LE(at+8),i);
    assert.equal(b.readInt32LE(at+12),-1);
    const start = b.length+b.readInt32LE(offsets+(2+i)*4);
    samples.forEach((v,j)=>assert.equal(b.readFloatLE(start+j*12),Math.fround(v)));
    i++;
  }
  assert.equal(Math.ceil((controllers+count*20)/4)*4,b.length+b.readInt32LE(padding-4));
});

test('facial catalogue keeps existing records and rejects collisions and malformed offsets',()=>{
  const empty = Buffer.alloc(16);
  empty.write('CrCh'); empty.writeUInt32LE(0x746,4); empty.writeUInt32LE(16,12);
  const first = extendFacialIndex(empty,[clip]);
  const next = {...clip,path:clip.path.replace('foo','bar')};
  const merged = extendFacialIndex(first,[next]);
  assert.equal(merged.readUInt32LE(8),2);
  assert.deepEqual(merged.subarray(48,452),first.subarray(32));
  assert.equal(merged.readUInt32LE(44),452);
  assert.equal(merged.readUInt32LE(452+264),crc32(dbaName(next)));
  assert.equal(merged.readUInt32LE(452+312),1+clip.tracks.size);
  assert.throws(()=>extendFacialIndex(first,[clip]),/overlapping/);
  first.writeUInt32LE(0,28);
  assert.throws(()=>extendFacialIndex(first,[next]),/Unexpected/);
});
