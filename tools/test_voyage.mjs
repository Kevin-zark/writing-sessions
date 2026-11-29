import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTimeline, DEFAULT_SETTINGS } from '../js/engine.js';
import { planJourney } from '../js/journey.js';
import { departurePose, waterPose, passageCueTime, passageTime } from '../js/voyage-clock.js';

const theme=JSON.parse(readFileSync(new URL('../themes/pirate-voyage/manifest.json',import.meta.url)));
for (const sprints of [1,2,4,6,12]) {
  const timeline=buildTimeline({...DEFAULT_SETTINGS,sprints});
  const plan=planJourney(timeline,theme);
  for (const [leg,passage] of theme.legs.entries()) {
    for (const fraction of [0,.5,1,...(passage.cues||[]).map(cue=>cue.at)]) {
      const time=passageCueTime(plan,leg,fraction);
      assert.ok(Number.isFinite(time));
      assert.ok(Math.abs(passageTime(plan,leg,time)-fraction*1500)<.001);
    }
    for (const stop of plan.stops) {
      assert.ok(Math.abs(passageTime(plan,leg,stop.start)-passageTime(plan,leg,stop.end))<.001);
    }
  }
  if (sprints===4) {
    assert.equal(timeline.total,7200);
    assert.equal(plan.items.at(-1).station,4);
    assert.equal(timeline.segs.filter(s=>s.type==='break').length,3);
  }
}
console.log('Voyage clock, cue positions, and docked intervals passed.');

const legMetres=(1500-30)*1.7;
for (let leg=0;leg<4;leg++) {
  let last=departurePose(leg,0);
  assert.equal(Math.abs(last.yaw),0);
  for (let metre=1;metre<=50;metre++) {
    const next=departurePose(leg,metre);
    const dx=next.x-last.x, dz=next.z-last.z;
    assert.ok(Math.abs(Math.hypot(dx,dz)-1)<1e-9);
    assert.ok(dx*Math.sin(next.yaw)+dz*Math.cos(next.yaw)>.99);
    last=next;
  }
  assert.equal(Math.abs(last.yaw),Math.PI/2);
  if (leg<3) {
    const outgoing=waterPose(leg,departurePose(leg,legMetres));
    const incoming=waterPose(leg+1,departurePose(leg+1,0));
    assert.deepEqual(outgoing,incoming);
  }
}
console.log('Forward motion, quarter-turn tangents and ocean coordinates passed.');
