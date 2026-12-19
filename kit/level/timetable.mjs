// A change remains in effect until the next entry, including across midnight.
// Validation uses half-open minute intervals so a handover can reuse the same slot.
export function timetable(plans, targets, capacities = {}, resources = {}) {
  const usage = new Map();
  const result = {};
  for (const [actor, plan] of Object.entries(plans)) {
    const changes = plan.trim().split(/\s+/).map(token => {
      const m = /^(\d\d)([0-5]\d):([a-zA-Z0-9_]+)$/.exec(token);
      if (!m || +m[1] > 23) throw Error(actor + ': invalid time or job ' + token);
      const job = m[3];
      if (!Object.hasOwn(targets, job) || !targets[job]) throw Error(actor + ': missing target ' + job);
      return { start: +m[1]*60 + +m[2], job, target: targets[job] };
    });
    if (changes.length < 2) throw Error(actor + ': expected multiple activities');
    result[actor] = changes.map((change,i) => {
      const {start,job} = change;
      if (i && start <= changes[i-1].start) throw Error(actor + ': unordered or duplicate change ' + start);
      const end = changes[(i+1) % changes.length].start;
      const duration = (end - start + 1440) % 1440;
      const resource = resources[job] ?? job;
      if (Object.hasOwn(capacities,resource)) {
        const limit = capacities[resource];
        if (!Number.isInteger(limit) || limit < 1) throw Error('Invalid capacity for ' + resource);
        if (!usage.has(resource)) usage.set(resource, new Uint16Array(1440));
        const count = usage.get(resource);
        for (let t=start;t<start+duration;t++) {
          if (++count[t%1440] > limit) throw Error(actor + ': overbooked ' + resource + ' at minute ' + (t%1440));
        }
      }
      return {...change, end, duration};
    });
  }
  return result;
}
