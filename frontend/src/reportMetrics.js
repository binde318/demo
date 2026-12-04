const day = 86400000;

function addSample(groups, key, value) {
  const group = groups.get(key) ?? { sum: 0, count: 0 };
  group.sum += value;
  group.count++;
  groups.set(key, group);
}

function averages(groups) {
  return Array.from(groups, ([label, { sum, count }]) => ({
    label, value: sum / count, count,
  }));
}

export function reportMetrics(memos) {
  const review = new Map();
  const punctuality = new Map();
  const turnaround = new Map();
  const volume = new Map();
  for (const memo of memos) {
    const submitted = Date.parse(memo.submittedAt);
    const closed = Date.parse(memo.closedAt);
    if (Number.isFinite(submitted)) {
      const month = new Date(submitted).toISOString().slice(0, 7);
      volume.set(month, (volume.get(month) ?? 0) + 1);
      if (closed >= submitted) {
        addSample(turnaround, new Date(closed).toISOString().slice(0, 7), (closed - submitted) / day);
      }
    }
    for (const step of memo.route) {
      if (step.type !== "COMMITTEE" || !["APPROVED", "DECLINED", "RETURNED"].includes(step.status)) continue;
      const decision = Date.parse(step.decidedAt);
      if (!Number.isFinite(decision)) continue;
      const start = Date.parse(step.activatedAt);
      const due = Date.parse(step.dueAt);
      if (decision >= start) addSample(review, step.targetName, (decision - start) / day);
      if (Number.isFinite(due)) addSample(punctuality, step.targetName, decision <= due ? 100 : 0);
    }
  }
  return [
    { title: "Average committee review time", description: "Calendar days from assignment to decision, including deferrals. Includes stages with both timestamps.", unit: "days", sample: "stages", rows: averages(review).sort((a,b) => b.value - a.value) },
    { title: "Committee decisions on time", description: "Share of decided committee stages completed by their recorded deadline.", unit: "%", sample: "stages", rows: averages(punctuality).sort((a,b) => a.value - b.value) },
    { title: "Average memo turnaround", description: "Calendar days from submission to closure, grouped by month of closure (UTC).", unit: "days", sample: "memos", rows: averages(turnaround).sort((a,b) => a.label.localeCompare(b.label)) },
    { title: "Monthly submissions", description: "Memos submitted in each month with activity (UTC).", unit: "memos", rows: Array.from(volume, ([label, value]) => ({ label, value })).sort((a,b) => a.label.localeCompare(b.label)) },
  ];
}
