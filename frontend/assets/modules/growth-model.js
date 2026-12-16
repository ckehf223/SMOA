// Periods and stage counts come from the same scoped report. Keep prior-only rows
// and join on the report key (including a valid empty class key), never on names.
export function pairGroups({ current, previous }) {
  const groups = new Map();
  for (const row of current.rows) {
    groups.set(row.selection, { district: row.district, group: row.group, selection: row.selection,
      current: row.values, previous: {} });
  }
  for (const row of previous.rows) {
    const group = groups.get(row.selection);
    if (group) group.previous = row.values;
    else groups.set(row.selection, { district: row.district, group: row.group, selection: row.selection,
      current: {}, previous: row.values });
  }
  return [...groups.values()];
}

export function changeFor(pair, key) {
  const current = pair.current[key] ?? 0;
  const previous = pair.previous[key] ?? 0;
  const delta = current - previous;
  return { current, previous, delta, rate: previous ? 100 * delta / previous : null,
    direction: delta > 0 ? 'up' : delta < 0 ? 'down' : current ? 'steady' : 'zero' };
}

export function growthBreakdown(pairs, key) {
  const counts = { up: 0, steady: 0, down: 0, zero: 0 };
  let gained = 0, lost = 0;
  const rows = pairs.map(pair => {
    const row = { ...pair, change: changeFor(pair, key) };
    const { direction, delta } = row.change;
    counts[direction]++;
    if (delta > 0) gained += delta;
    else lost -= delta;
    return row;
  });
  rows.sort((a, b) => Math.abs(b.change.delta) - Math.abs(a.change.delta)
    || b.change.current - a.change.current);
  return { rows, counts, gained, lost };
}

// Compare independent milestone counts. A cross-stage ratio would mix cohorts.
export function stageReview(pair, metrics, key) {
  const stages = metrics.map(metric => ({ ...metric, ...changeFor(pair, metric.key) }));
  const selected = stages.find(stage => stage.key === key);
  const rising = stages.filter(stage => stage.delta > 0).sort((a, b) => b.delta - a.delta);
  const falling = stages.filter(stage => stage.delta < 0).sort((a, b) => a.delta - b.delta);
  const next = stages[stages.indexOf(selected) + 1];
  return { stages, selected, rising, falling, next };
}

// A comparison point for the same number of days, never a saved goal.
export function nextStep(selected, breakdown) {
  if (selected.delta < 0) return { type: 'recover', count: selected.previous };
  const lag = breakdown?.rows.find(row => row.change.delta < 0);
  if (lag) return { type: 'group', count: selected.current - lag.change.delta, lag };
  return { type: 'increase', count: selected.current + 1 };
}
