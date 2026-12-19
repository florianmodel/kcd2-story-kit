import test from 'node:test';
import assert from 'node:assert/strict';
import { timetable } from './timetable.mjs';

const targets = {bed:'b',work:'w',guard:'g'};
test('daily changes wrap overnight, allowing exact shift handovers', () => {
  const t = timetable({a:'0600:work 2200:guard', b:'0600:guard 2200:bed'}, targets, {guard:1});
  assert.deepEqual(t.a[1], {job:'guard', target:'g', start:1320, end:360, duration:480});
  assert.equal(t.a.reduce((n,x)=>n+x.duration,0),1440);
  assert.throws(()=>timetable({a:'0600:work 2200:guard',b:'0559:guard 2100:bed'},targets,{guard:1}),/overbooked/);
  assert.throws(()=>timetable({a:'0600:work 2200:bed',b:'1000:guard 2100:bed'},targets,{post:1},{guard:'post',work:'post'}),/overbooked post/);
});
test('invalid authoring fails before writing scheduler data', () => {
  for (const a of ['2600:bed 0900:work','0600:bed 0600:guard','0800:bed 0500:work','0100:absent 0800:work']) {
    assert.throws(()=>timetable({a},targets));
  }
});
