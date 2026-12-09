// Pulls approved leave from Feishu Attendance into TimeHub, so an employee who files leave in Feishu does not file it
// again here. Off until an administrator turns it on. Each Feishu leave is matched to an employee and to a TimeHub leave
// type, then created through the normal leave flow (apply + approve) so eligibility, balance, overlap and the approval
// chain all run. Anything that cannot be applied cleanly (unmapped type, not eligible, not enough credits, overlaps an
// existing leave or posted payroll) goes to a review list instead of being forced in. Feishu is the source of the
// approval decision (HR chose "record as approved"); a leave later withdrawn in Feishu is flagged for HR, never
// auto-cancelled, because an approved TimeHub leave is final.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError, permit, reviewLeave } from './service.mjs';
import { applyLeave } from './portal.mjs';
import { feishuFlags, feishuCredentials, ensureFeishuTables, explainFeishuFailure } from './feishu-hub.mjs';
import { tenantToken, feishuPost, mappedEmployees, resolveUserId, manilaStamp, shiftDate, ymd } from './feishu-attendance.mjs';

const SYSTEM = { id: 'feishu-sync', username: 'feishu-sync', role: 'admin' };
const MAP_KEY = 'feishu-leave-map';
const MAX_WINDOW = 30; // Feishu allows at most a 30-day query range.
const running = new WeakSet();

// TimeHub leave type guessed from the Feishu leave-type name (English or Chinese). First match wins; HR can override the
// mapping per Feishu type. Keep unpaid last so a paid type is preferred.
const MATCHERS = [
  ['vacation', ['vacation', 'annual', '年假', '年休']],
  ['sick', ['sick', 'medical', '病假']],
  ['bereavement', ['bereavement', 'funeral', 'compassionate', '丧假']],
  ['maternity', ['maternity', '产假', '產假']],
  ['paternity', ['paternity', '陪产假', '陪產假']],
  ['solo-parent', ['solo parent', 'solo-parent']],
  ['parental', ['parental']],
  ['sil', ['service incentive', 'sil']],
  ['emergency', ['emergency', 'personal', 'casual', '事假']],
  ['unpaid', ['unpaid', 'without pay', 'lwop', 'leave without', 'absent', '无薪', '無薪']],
];

export function ensureLeaveTables(store) {
  ensureFeishuTables(store);
  store.db.exec(`
    CREATE TABLE IF NOT EXISTS feishu_leave_imports (
      idempotent_id TEXT PRIMARY KEY, employee_id TEXT NOT NULL, leave_id TEXT, approval_id TEXT,
      status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS feishu_leave_conflicts (
      id TEXT PRIMARY KEY, employee_id TEXT NOT NULL, idempotent_id TEXT NOT NULL, uniq_id TEXT, type_name TEXT,
      date_from TEXT NOT NULL, date_to TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, detail TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS feishu_leave_conflict_open ON feishu_leave_conflicts(employee_id, idempotent_id) WHERE status='pending';`);
}

function readMap(store) {
  ensureFeishuTables(store);
  const row = store.db.prepare('SELECT data FROM integrations WHERE name=?').get(MAP_KEY);
  const parsed = row ? JSON.parse(row.data) : {};
  return { map: parsed.map || {}, seen: parsed.seen || {} };
}
function writeMap(store, value) {
  store.db.prepare("INSERT INTO integrations(name, data) VALUES(?, ?) ON CONFLICT(name) DO UPDATE SET data=excluded.data").run(MAP_KEY, JSON.stringify(value));
}

function autoMatchType(state, names) {
  const hay = Object.values(names || {}).join(' ').toLowerCase();
  for (const [typeId, words] of MATCHERS) {
    if (!state.leaveTypes.some(t => t.id === typeId)) continue;
    if (words.some(w => hay.includes(w))) return typeId;
  }
  // Fall back to a direct name match against the configured leave types.
  const direct = state.leaveTypes.find(t => hay.includes(t.name.toLowerCase()));
  return direct ? direct.id : '';
}

// Chosen TimeHub leave type for a Feishu leave type: the saved mapping wins, otherwise a best-guess by name.
function resolveTypeId(store, state, uniqId, names) {
  const { map } = readMap(store);
  if (map[uniqId]) return state.leaveTypes.some(t => t.id === map[uniqId]) ? map[uniqId] : '';
  return autoMatchType(state, names);
}

function rememberSeen(store, uniqId, names) {
  const current = readMap(store);
  const name = names?.en || names?.ch || names?.ja || Object.values(names || {})[0] || uniqId;
  current.seen[uniqId] = { name, lastSeen: new Date().toISOString() };
  writeMap(store, current);
}

function queueConflict(store, group, reason) {
  const existing = store.db.prepare("SELECT id FROM feishu_leave_conflicts WHERE employee_id=? AND idempotent_id=? AND status='pending'").get(group.employeeId, group.idempotentId);
  const detail = JSON.stringify({ names: group.names, reason: group.reason, unit: group.unit, startTime: group.startTime, endTime: group.endTime });
  if (existing) {
    store.db.prepare('UPDATE feishu_leave_conflicts SET uniq_id=?, type_name=?, date_from=?, date_to=?, reason=?, detail=? WHERE id=?')
      .run(group.uniqId, group.typeName, group.startDate, group.endDate, reason, detail, existing.id);
    return existing.id;
  }
  const id = randomUUID();
  store.db.prepare('INSERT INTO feishu_leave_conflicts VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, group.employeeId, group.idempotentId, group.uniqId, group.typeName, group.startDate, group.endDate, reason, 'pending', new Date().toISOString(), detail);
  return id;
}

async function queryLeaves(fetchImpl, base, token, userIds, from, to, status) {
  const out = [];
  for (let i = 0; i < userIds.length; i += 50) {
    const body = await feishuPost(fetchImpl, `${base}/open-apis/attendance/v1/user_approvals/query?employee_type=employee_id`, token, {
      user_ids: userIds.slice(i, i + 50), check_date_from: ymd(from), check_date_to: ymd(to), status,
    });
    for (const ua of body.data?.user_approvals || []) for (const leave of ua.leaves || []) out.push({ userId: ua.user_id, leave });
  }
  return out;
}

// One Feishu leave can appear under several dates; group by its idempotent id and take the whole span.
function groupLeaves(items, userToEmployee) {
  const groups = new Map();
  for (const { userId, leave } of items) {
    const employee = userToEmployee.get(userId);
    if (!employee) continue;
    const key = `${employee.id}:${leave.idempotent_id || leave.approval_id || `${leave.uniq_id}:${leave.start_time}`}`;
    const startAt = String(leave.start_time || ''), endAt = String(leave.end_time || '');
    const g = groups.get(key) || {
      idempotentId: leave.idempotent_id || leave.approval_id || key, approvalId: leave.approval_id || '', employeeId: employee.id,
      uniqId: leave.uniq_id || '', names: leave.i18n_names || {}, reason: leave.reason || '', unit: Number(leave.unit) || 1,
      startAt, endAt,
    };
    if (startAt && (!g.startAt || startAt < g.startAt)) g.startAt = startAt;
    if (endAt && (!g.endAt || endAt > g.endAt)) g.endAt = endAt;
    g.names = Object.keys(g.names).length ? g.names : (leave.i18n_names || {});
    g.reason = g.reason || leave.reason || '';
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    g.startDate = (g.startAt || '').slice(0, 10);
    g.endDate = (g.endAt || '').slice(0, 10) || g.startDate;
    g.startTime = (g.startAt || '').slice(11, 16);
    g.endTime = (g.endAt || '').slice(11, 16);
    g.typeName = g.names.en || g.names.ch || g.names.ja || g.uniqId;
  }
  return [...groups.values()];
}

function recordImport(store, group, leaveId, status) {
  const now = new Date().toISOString();
  store.db.prepare(`INSERT INTO feishu_leave_imports(idempotent_id, employee_id, leave_id, approval_id, status, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(idempotent_id) DO UPDATE SET leave_id=excluded.leave_id, status=excluded.status, updated_at=excluded.updated_at`)
    .run(group.idempotentId, group.employeeId, leaveId || null, group.approvalId || null, status, now, now);
}

// Create the leave through the normal employee flow, then approve it as the system (Feishu is the approver). All the
// usual guards run; any rejection becomes the message HR sees in the review list.
function applyApprovedLeave(store, type, group) {
  const actor = { role: 'employee', username: 'feishu-sync', employeeId: group.employeeId };
  const partial = group.unit !== 1 && group.startDate === group.endDate && /^\d{2}:\d{2}$/.test(group.startTime) && /^\d{2}:\d{2}$/.test(group.endTime);
  const leave = applyLeave(store, actor, {
    typeId: type.id, startDate: group.startDate, endDate: group.endDate,
    startTime: partial ? group.startTime : '', endTime: partial ? group.endTime : '',
    reason: (group.reason || 'Imported from Feishu leave approval.').slice(0, 1000),
  });
  let approved = false;
  try {
    const result = reviewLeave(store, SYSTEM, leave.id, { decision: 'approve', remarks: 'Imported from Feishu (approved in Feishu).' });
    approved = result?.status === 'approved';
  } catch { /* chain may need another approver; the leave stays pending for HR */ }
  return { leaveId: leave.id, approved };
}

export async function syncFeishuLeave(store, { fetchImpl = globalThis.fetch, env = process.env, manual = false } = {}) {
  const flags = feishuFlags(store);
  if (!flags.leave) return { ok: false, skipped: true, reason: 'Leave sync is off.' };
  if (running.has(store)) return { ok: false, skipped: true, reason: 'A sync is already running.' };
  running.add(store);
  ensureLeaveTables(store);
  const summary = { imported: 0, pending: 0, unchanged: 0, unmapped: 0, conflicts: 0, withdrawn: 0, people: 0, errors: [] };
  try {
    const creds = feishuCredentials(store, env);
    if (!(creds.appId && creds.appSecret)) throw new Error('Leave sync needs the Feishu App ID and App Secret.');
    const { token, base } = await tenantToken(creds, fetchImpl);
    const userToEmployee = new Map();
    for (const item of mappedEmployees(store)) {
      try {
        const userId = await resolveUserId(store, item, creds, token, base, fetchImpl);
        if (userId) userToEmployee.set(userId, item.employee);
      } catch (error) { summary.errors.push(`${item.employee.name}: ${error.message}`); }
    }
    summary.people = userToEmployee.size;
    if (!userToEmployee.size) { summary.errors.push('No mapped employee has a Feishu user ID yet.'); }
    const userIds = [...userToEmployee.keys()];
    const today = manilaStamp(Date.now() / 1000).date;
    const from = shiftDate(today, -Math.min((flags.lookbackDays || 7), MAX_WINDOW) + 1);

    const approved = groupLeaves(await queryLeaves(fetchImpl, base, token, userIds, from, today, 2), userToEmployee);
    const state = store.read();
    for (const group of approved) {
      rememberSeen(store, group.uniqId, group.names);
      const already = store.db.prepare('SELECT status FROM feishu_leave_imports WHERE idempotent_id=?').get(group.idempotentId);
      if (already && already.status !== 'conflict') { summary.unchanged += 1; continue; }
      const typeId = resolveTypeId(store, state, group.uniqId, group.names);
      const type = state.leaveTypes.find(t => t.id === typeId);
      if (!type) {
        queueConflict(store, group, `No TimeHub leave type is mapped to the Feishu type "${group.typeName}". Map it in Settings → Feishu → Leave types, then retry.`);
        recordImport(store, group, '', 'conflict');
        summary.unmapped += 1; summary.conflicts += 1;
        continue;
      }
      try {
        const { leaveId, approved: ok } = applyApprovedLeave(store, type, group);
        recordImport(store, group, leaveId, ok ? 'approved' : 'pending');
        store.db.prepare("DELETE FROM feishu_leave_conflicts WHERE employee_id=? AND idempotent_id=? AND status='pending'").run(group.employeeId, group.idempotentId);
        summary[ok ? 'imported' : 'pending'] += 1;
        store.log(SYSTEM, 'feishu-leave-import', 'leaves', leaveId, null, { employeeId: group.employeeId, typeId: type.id, from: group.startDate, to: group.endDate, approved: ok, source: 'feishu' });
      } catch (error) {
        queueConflict(store, group, error.message);
        recordImport(store, group, '', 'conflict');
        summary.conflicts += 1;
        store.log(SYSTEM, 'feishu-leave-conflict', 'leaves', group.employeeId, null, { idempotentId: group.idempotentId, reason: error.message, from: group.startDate, to: group.endDate });
      }
    }

    // Withdrawn in Feishu after we imported it: an approved TimeHub leave is final, so flag it instead of cancelling.
    const withdrawn = groupLeaves(await queryLeaves(fetchImpl, base, token, userIds, from, today, 3), userToEmployee);
    for (const group of withdrawn) {
      const imported = store.db.prepare('SELECT * FROM feishu_leave_imports WHERE idempotent_id=?').get(group.idempotentId);
      if (!imported || imported.status === 'withdrawn-feishu') continue;
      queueConflict(store, group, `This leave (${group.startDate} → ${group.endDate}) was withdrawn in Feishu after it was imported. The TimeHub leave is already recorded; HR decides what to do.`);
      recordImport(store, group, imported.leave_id, 'withdrawn-feishu');
      summary.withdrawn += 1; summary.conflicts += 1;
      store.log(SYSTEM, 'feishu-leave-withdrawn', 'leaves', imported.leave_id || group.employeeId, null, { idempotentId: group.idempotentId, from: group.startDate, to: group.endDate });
    }

    const flagsNow = feishuFlags(store);
    store.db.prepare("INSERT INTO integrations(name, data) VALUES('feishu-hub', ?) ON CONFLICT(name) DO UPDATE SET data=excluded.data")
      .run(JSON.stringify({ ...flagsNow, lastLeaveAt: new Date().toISOString(), lastLeaveError: summary.errors.join(' ').slice(0, 500), lastLeaveSummary: summary }));
    store.log(SYSTEM, 'feishu-leave-sync', 'integrations', 'feishu-leave', null, { ...summary, manual: !!manual, from, to: today });
    return { ok: true, ...summary, from, to: today };
  } catch (error) {
    const flagsNow = feishuFlags(store);
    store.db.prepare("INSERT INTO integrations(name, data) VALUES('feishu-hub', ?) ON CONFLICT(name) DO UPDATE SET data=excluded.data")
      .run(JSON.stringify({ ...flagsNow, lastLeaveAt: new Date().toISOString(), lastLeaveError: error.message }));
    store.log(SYSTEM, 'feishu-leave-sync', 'integrations', 'feishu-leave', null, { ok: false, error: error.message });
    return { ok: false, error: error.message, ...summary };
  } finally { running.delete(store); }
}

export function feishuLeaveReviewList(store, actor) {
  permit(actor, ['admin']);
  ensureLeaveTables(store);
  const names = Object.fromEntries(store.read().employees.map(e => [e.id, e.name]));
  return store.db.prepare("SELECT * FROM feishu_leave_conflicts WHERE status='pending' ORDER BY date_from DESC, employee_id LIMIT 200").all().map(row => ({
    id: row.id, employeeId: row.employee_id, employeeName: names[row.employee_id] || row.employee_id,
    typeName: row.type_name, dateFrom: row.date_from, dateTo: row.date_to, reason: row.reason, createdAt: row.created_at,
  }));
}

const resolveSchema = z.object({ action: z.enum(['retry', 'dismiss']), note: z.string().trim().max(500).default('') }).strict();
export function resolveFeishuLeaveReview(store, actor, id, input) {
  permit(actor, ['admin']);
  const v = resolveSchema.parse(input);
  ensureLeaveTables(store);
  const row = store.db.prepare("SELECT * FROM feishu_leave_conflicts WHERE id=? AND status='pending'").get(id);
  if (!row) throw new AppError('That review item is no longer waiting.', 404);
  if (v.action === 'dismiss') {
    store.db.prepare('UPDATE feishu_leave_conflicts SET status=? WHERE id=?').run('dismissed', id);
    store.log(actor, 'feishu-leave-dismiss', 'leaves', row.employee_id, null, { idempotentId: row.idempotent_id, note: v.note });
    return { ok: true };
  }
  // Retry: HR has mapped the type / fixed eligibility; attempt the import again.
  const state = store.read();
  const detail = JSON.parse(row.detail || '{}');
  const group = {
    idempotentId: row.idempotent_id, approvalId: '', employeeId: row.employee_id, uniqId: row.uniq_id, names: detail.names || {},
    reason: detail.reason || '', unit: detail.unit || 1, startDate: row.date_from, endDate: row.date_to,
    startTime: detail.startTime || '', endTime: detail.endTime || '', typeName: row.type_name,
  };
  const typeId = resolveTypeId(store, state, group.uniqId, group.names);
  const type = state.leaveTypes.find(t => t.id === typeId);
  if (!type) throw new AppError(`Map the Feishu type "${group.typeName}" to a TimeHub leave type first (Settings → Feishu → Leave types).`, 400);
  const { leaveId, approved } = applyApprovedLeave(store, type, group);
  recordImport(store, group, leaveId, approved ? 'approved' : 'pending');
  store.db.prepare('UPDATE feishu_leave_conflicts SET status=? WHERE id=?').run('applied', id);
  store.log(actor, 'feishu-leave-import', 'leaves', leaveId, null, { employeeId: group.employeeId, typeId: type.id, from: group.startDate, to: group.endDate, approved, source: 'feishu', retried: true });
  return { ok: true, approved };
}

export function feishuLeaveTypes(store, actor) {
  permit(actor, ['admin']);
  ensureLeaveTables(store);
  const state = store.read();
  const { map, seen } = readMap(store);
  const owlynxTypes = state.leaveTypes.map(t => ({ id: t.id, name: t.name }));
  const feishuTypes = Object.entries(seen).map(([uniqId, info]) => ({
    uniqId, name: info.name, lastSeen: info.lastSeen || '',
    mappedTo: map[uniqId] || autoMatchType(state, { en: info.name }) || '',
    mapped: !!map[uniqId],
  })).sort((a, b) => a.name.localeCompare(b.name));
  return { owlynxTypes, feishuTypes };
}

const mapSchema = z.object({ uniqId: z.string().trim().min(1).max(80), typeId: z.string().trim().max(80).default('') }).strict();
export function saveFeishuLeaveType(store, actor, input) {
  permit(actor, ['admin']);
  const v = mapSchema.parse(input);
  ensureLeaveTables(store);
  if (v.typeId && !store.read().leaveTypes.some(t => t.id === v.typeId)) throw new AppError('Unknown leave type.', 400);
  const current = readMap(store);
  if (v.typeId) current.map[v.uniqId] = v.typeId; else delete current.map[v.uniqId];
  writeMap(store, current);
  store.log(actor, 'feishu-leave-map', 'integrations', 'feishu-leave', null, { uniqId: v.uniqId, typeId: v.typeId });
  return feishuLeaveTypes(store, actor);
}

export async function testFeishuLeave(store, actor, { fetchImpl = globalThis.fetch, env = process.env } = {}) {
  permit(actor, ['admin']);
  const creds = feishuCredentials(store, env);
  if (!(creds.appId && creds.appSecret)) throw new AppError('Add the Feishu App ID and App Secret first.', 400);
  try {
    const { token, base } = await tenantToken(creds, fetchImpl);
    const first = mappedEmployees(store)[0];
    if (!first) return { ok: true, message: 'Feishu accepted the app credentials. Map at least one employee before syncing leave.' };
    const userId = await resolveUserId(store, first, creds, token, base, fetchImpl);
    if (!userId) return { ok: true, message: 'Feishu accepted the app credentials. The first mapped employee has no Feishu user ID yet.' };
    const today = manilaStamp(Date.now() / 1000).date;
    await queryLeaves(fetchImpl, base, token, [userId], today, today, 2);
    return { ok: true, message: `Feishu leave data responded for ${first.employee.name}.` };
  } catch (error) { throw new AppError(explainFeishuFailure({ msg: error.message }) || error.message, 502); }
}
