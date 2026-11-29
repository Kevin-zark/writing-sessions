// The four passages retain their bearings when sprint lengths change or an
// additional break interrupts a leg. Station dwell does not advance distance.
export function passageTime(plan, leg, time) {
  let length=0, sailed=0;
  for (const span of plan.legSpans) {
    if (span.leg!==leg) continue;
    const duration=span.end-span.start;
    length+=duration;
    sailed+=Math.max(0,Math.min(duration,time-span.start));
  }
  return 1500*sailed/Math.max(.001,length);
}

export function passageCueTime(plan, leg, fraction) {
  const spans=plan.legSpans.filter(s=>s.leg===leg);
  let distance=fraction*spans.reduce((sum,s)=>sum+s.end-s.start,0);
  for (const span of spans) {
    if (distance<=span.end-span.start) return span.start+distance;
    distance-=span.end-span.start;
  }
  return spans.at(-1)?.end;
}

// Passage seconds from the mooring to exposed water at each port.
const harborPassages = [75, 120, 95, 105];
export function portExposure(leg, course) {
  const clearing = course / harborPassages[leg];
  const entering = leg < 3 ? (1500 - course) / harborPassages[leg + 1] : 1;
  const u = Math.max(0, Math.min(1, clearing, entering));
  return u * u * (3 - 2 * u);
}

// Integrate a forward-only turning path at one-metre intervals. Curvature
// eases in and out; the last tangent is perpendicular to the berth heading.
const turnLength = 32;
const arcX = [0], arcZ = [0];
function turnAngle(metres) {
  const u = Math.min(1, Math.max(0, metres / turnLength));
  return .5 * Math.PI * u * u * (3 - 2 * u);
}
for (let metre = 0; metre < turnLength; metre++) {
  const tangent = turnAngle(metre + .5);
  arcX.push(arcX[metre] + Math.sin(tangent));
  arcZ.push(arcZ[metre] + Math.cos(tangent));
}

export function departurePose(leg, metres) {
  const sign = leg % 2 === 0 ? 1 : -1;
  const i = Math.min(turnLength - 1, Math.floor(Math.max(0, metres)));
  const fraction = Math.min(1, Math.max(0, metres - i));
  const x = arcX[i] + fraction * (arcX[i + 1] - arcX[i]) + Math.max(0, metres - turnLength);
  const z = arcZ[i] + fraction * (arcZ[i + 1] - arcZ[i]);
  const yaw = sign * turnAngle(metres);
  return { x: sign * x, z, yaw, bearing: (sign === 1 ? 0 : Math.PI / 2) + yaw };
}

// The ocean's Z axis follows the outbound storm passage. Accumulate each
// leg's endpoint so a foam patch stays in the same place across a port call.
const legMetres = (1500 - 30) * 1.7;
const moorings = [{ x:0, z:0 }];
for (let leg=0; leg<4; leg++) {
  const end=departurePose(leg,legMetres), origin=moorings[leg];
  moorings.push({x:origin.x+(leg%2 ? end.x : -end.z),
                 z:origin.z+(leg%2 ? end.z : end.x)});
}
export function waterPose(leg, pose) {
  const origin=moorings[leg], stormExit=moorings[3];
  return {
    x:origin.x+(leg%2 ? pose.x : -pose.z)-stormExit.x,
    z:origin.z+(leg%2 ? pose.z : pose.x)-stormExit.z+3*legMetres,
    angle:pose.bearing-Math.PI/2
  };
}
