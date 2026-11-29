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
