const classNumber = value => /^([123])(?:B|반)?$/.exec(String(value ?? '').replace(/\s/g, ''))?.[1];

export function classGoalMatrix(goals, classOptions, selectedClass, metrics) {
  const numbers = new Map();
  const classes = new Map();
  for (const option of classOptions) {
    const number = classNumber(option.value) || classNumber(option.label);
    if (!number) continue;
    numbers.set(option.value, number);
    numbers.set(option.label, number);
    if (!selectedClass || selectedClass === option.value || selectedClass === option.label || classNumber(selectedClass) === number)
      classes.set(number, { number, className: number + '반' });
  }
  const scoped = goals.filter(goal => classes.has(numbers.get(goal.className) || classNumber(goal.className)));
  const registeredStages = [...new Set(scoped.map(goal => goal.stage))];
  const stageLabels = metrics.filter(metric => !['activities', 'minutes', 'matched'].includes(metric.key)).map(metric => metric.label);
  const stages = registeredStages.length ? [
    ...stageLabels.filter(label => registeredStages.includes(label)),
    ...registeredStages.filter(label => !stageLabels.includes(label)),
  ] : stageLabels;
  const lookup = new Map(scoped.map(goal => [JSON.stringify([numbers.get(goal.className) || classNumber(goal.className), goal.stage]), goal]));
  const rows = [...classes.values()].sort((a, b) => Number(a.number) - Number(b.number)).map(row => ({
    className: row.className,
    cells: stages.map(stage => {
      const goal = lookup.get(JSON.stringify([row.number, stage]));
      return goal ? { target: goal.target, actual: goal.actual,
        rate: goal.target > 0 ? 100 * goal.actual / goal.target : null } : { target: null, actual: null, rate: null };
    }),
  }));
  return { stages, rows, hasGoals: scoped.length > 0 };
}
