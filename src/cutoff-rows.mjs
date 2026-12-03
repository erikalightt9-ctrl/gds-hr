// Payroll rows of one cutoff for the monthly reports (Government contributions, BIR 1601-C), Dec 3, 2026.
// A cutoff can be posted in parts: employees held for HR review are posted later in a second run for the same dates,
// or are still waiting. Every posted run of the cutoff counts (the later row of an employee wins), and anyone in the
// draft computation who is not in a posted run yet is taken from the draft (the result is then marked draft).
export function cutoffRows(state, start, end, draftRows) {
  const posted = state.runs.filter(r => r.status === 'posted' && r.start === start && r.end === end);
  if (!posted.length) return { rows: draftRows(), draft: true, postedRuns: 0 };
  const byEmployee = new Map();
  for (const run of [...posted].sort((a, b) => String(a.postedAt || '').localeCompare(String(b.postedAt || '')))) for (const row of run.rows) byEmployee.set(row.employeeId, row);
  const waiting = (draftRows() || []).filter(row => !byEmployee.has(row.employeeId));
  return { rows: [...byEmployee.values(), ...waiting], draft: waiting.length > 0, postedRuns: posted.length, waiting: waiting.map(r => r.employeeId) };
}
