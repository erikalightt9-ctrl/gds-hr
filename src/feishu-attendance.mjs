// Pulls Feishu Attendance clock-in / clock-out into TimeHub. Off until an administrator turns it on.
// Imported days are unapproved and labelled as Feishu. A day that was approved, typed in TimeHub,
// or corrected by a person is never overwritten: the difference goes to the review list.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError, permit, saveRecord } from './service.mjs';
import { scheduleOn } from './engine.mjs';
import { feishuFlags, feishuCredentials, ensureFeishuTables, rememberFeishuEmployee, explainFeishuFailure } from './feishu-hub.mjs';

const SYSTEM = { id: 'feishu-sync', username: 'feishu-sync', role: 'admin' };
const running = new WeakSet();

export function manilaStamp(unixSeconds) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const parts = Object.fromEntries(fmt.formatToParts(new Date(Number(unixSeconds) * 1000)).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${hour}:${parts.minute}` };
}
export const ymd = date => Number(date.replaceAll('-', ''));
const dayText = n => { const s = String(n); return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`; };
export function shiftDate(date, days) {
  const t = new Date(`${date}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

export async function tenantToken(creds, fetchImpl) {
  const base = creds.domain === 'lark' ? 'https://open.larksuite.com' : 'https://open.feishu.cn';
  const response = await fetchImpl(`${base}/open-apis/auth/v3/tenant_access_token/internal`, {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ app_id: creds.appId, app_secret: creds.appSecret }), signal: AbortSignal.timeout(10000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.code !== 0 || !body.tenant_access_token) throw new Error(explainFeishuFailure(body, response.status));
  return { token: body.tenant_access_token, base };
}
export async function feishuPost(fetchImpl, url, token, payload) {
  const response = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: `Bearer ${token}` }, body: JSON.stringify(payload), signal: AbortSignal.timeout(20000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || (body.code !== 0 && body.code !== undefined)) throw new Error(explainFeishuFailure(body, response.status));
  return body;
}

export function mappedEmployees(store) {
  ensureFeishuTables(store);
  const state = store.read();
  return store.db.prepare('SELECT * FROM feishu_employees').all().map(row => ({
    row, employee: state.employees.find(e => e.id === row.employee_id && !e.archived && !e.draft),
  })).filter(item => item.employee);
}

export async function resolveUserId(store, item, creds, token, base, fetchImpl) {
  if (item.row.user_id) return item.row.user_id;
  if (item.row.email) {
    const body = await feishuPost(fetchImpl, `${base}/open-apis/contact/v3/users/batch_get_id?user_id_type=user_id`, token, { emails: [item.row.email] });
    const found = (body.data?.user_list || []).find(u => u.user_id);
    if (found?.user_id) { rememberFeishuEmployee(store, item.employee.id, { userId: found.user_id, by: 'feishu-sync' }); return found.user_id; }
  }
  if (item.row.open_id) {
    const response = await fetchImpl(`${base}/open-apis/contact/v3/users/${encodeURIComponent(item.row.open_id)}?user_id_type=open_id`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
    const body = await response.json().catch(() => ({}));
    const userId = body.data?.user?.user_id;
    if (response.ok && body.code === 0 && userId) { rememberFeishuEmployee(store, item.employee.id, { userId, by: 'feishu-sync' }); return userId; }
  }
  return '';
}

function punchPair(records) {
  const normal = records.filter(r => r.task_shift_type !== 1);
  const use = normal.length ? normal : records;
  const timed = list => list.map(r => Number(r)).filter(n => Number.isFinite(n) && n > 0);
  const ins = timed(use.map(r => r.check_in_record?.check_time));
  const outs = timed(use.map(r => r.check_out_record?.check_time));
  const inRec = use.find(r => Number(r.check_in_record?.check_time) === Math.min(...ins));
  const outRec = use.find(r => Number(r.check_out_record?.check_time) === Math.max(...outs));
  return {
    inAt: ins.length ? Math.min(...ins) : 0,
    outAt: outs.length ? Math.max(...outs) : 0,
    inId: inRec?.check_in_record_id || inRec?.check_in_record?.record_id || '',
    outId: outRec?.check_out_record_id || outRec?.check_out_record?.record_id || '',
    location: inRec?.check_in_record?.location_name || outRec?.check_out_record?.location_name || '',
  };
}

function touchedByPerson(store, attendanceId) {
  return store.db.prepare('SELECT data FROM attendance_corrections WHERE attendance_id=?').all(attendanceId).some(row => {
    try { return JSON.parse(row.data).correctedBy !== 'feishu-sync'; } catch { return true; }
  });
}

function queueConflict(store, { employee, date, attendance, punch, reason }) {
  const detail = { feishuIn: punch.inAt ? manilaStamp(punch.inAt).time : '', feishuOut: punch.outAt ? manilaStamp(punch.outAt).time : '', location: punch.location || '', inId: punch.inId, outId: punch.outId };
  const current = store.db.prepare("SELECT id FROM feishu_attendance_conflicts WHERE employee_id=? AND date=? AND status='pending'").get(employee.id, date);
  if (current) {
    store.db.prepare('UPDATE feishu_attendance_conflicts SET attendance_id=?, feishu_in=?, feishu_out=?, existing_in=?, existing_out=?, reason=?, detail=? WHERE id=?')
      .run(attendance?.id || '', detail.feishuIn, detail.feishuOut, attendance?.timeIn || '', attendance?.timeOut || '', reason, JSON.stringify(detail), current.id);
    return current.id;
  }
  const id = randomUUID();
  store.db.prepare('INSERT INTO feishu_attendance_conflicts VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, employee.id, date, attendance?.id || '', detail.feishuIn, detail.feishuOut, attendance?.timeIn || '', attendance?.timeOut || '', reason, 'pending', new Date().toISOString(), JSON.stringify(detail));
  return id;
}

function buildRecord(employee, profile, date, punch) {
  const inn = manilaStamp(punch.inAt), out = manilaStamp(punch.outAt);
  const schedule = scheduleOn(employee, profile, date);
  return {
    id: `feishu-${employee.id}-${date}`,
    employeeId: employee.id,
    date,
    status: 'present',
    scheduledIn: schedule.start || inn.time,
    timeIn: inn.time,
    timeOut: out.time,
    endNextDay: out.date > date,
    breaks: [],
    approved: false,
    offsetMinutes: 0,
    exception: false,
    explanation: `Imported from Feishu (${punch.inId || 'in'} / ${punch.outId || 'out'}). Source: Feishu Attendance. Not approved until HR reviews it.`.slice(0, 1000),
    holidayEligible: false,
    location: `Feishu: ${punch.location || 'clock record'}`.slice(0, 200),
  };
}

export async function syncFeishuAttendance(store, { fetchImpl = globalThis.fetch, env = process.env, manual = false } = {}) {
  const flags = feishuFlags(store);
  if (!flags.attendance) return { ok: false, skipped: true, reason: 'Attendance sync is off.' };
  if (running.has(store)) return { ok: false, skipped: true, reason: 'A sync is already running.' };
  running.add(store);
  const summary = { imported: 0, updated: 0, unchanged: 0, conflicts: 0, unmapped: 0, errors: [] };
  try {
    const creds = feishuCredentials(store, env);
    if (!(creds.appId && creds.appSecret)) throw new Error('Attendance sync needs the Feishu App ID and App Secret.');
    const { token, base } = await tenantToken(creds, fetchImpl);
    const people = [];
    for (const item of mappedEmployees(store)) {
      try {
        const userId = await resolveUserId(store, item, creds, token, base, fetchImpl);
        if (!userId) { summary.unmapped += 1; continue; }
        people.push({ ...item, userId });
      } catch (error) { summary.errors.push(`${item.employee.name}: ${error.message}`); }
    }
    const today = manilaStamp(Date.now() / 1000).date;
    const from = shiftDate(today, -(flags.lookbackDays || 7) + 1);
    const byUser = new Map();
    for (let i = 0; i < people.length; i += 50) {
      const chunk = people.slice(i, i + 50);
      const body = await feishuPost(fetchImpl, `${base}/open-apis/attendance/v1/user_tasks/query?employee_type=employee_id&ignore_invalid_users=true`, token, {
        user_ids: chunk.map(p => p.userId), check_date_from: ymd(from), check_date_to: ymd(today),
      });
      for (const task of body.data?.user_task_results || []) {
        const list = byUser.get(task.user_id) || [];
        list.push(task);
        byUser.set(task.user_id, list);
      }
      for (const id of body.data?.invalid_user_ids || []) summary.errors.push(`Feishu user ${id} was not recognised.`);
    }
    const state = store.read();
    for (const person of people) {
      for (const task of byUser.get(person.userId) || []) {
        const date = dayText(task.day);
        const punch = punchPair(task.records || []);
        const existing = state.attendance.find(a => a.employeeId === person.employee.id && a.date === date);
        if (!punch.inAt || !punch.outAt) {
          queueConflict(store, { employee: person.employee, date, attendance: existing, punch, reason: 'Feishu has no complete clock-in and clock-out for this day.' });
          summary.conflicts += 1;
          store.log(SYSTEM, 'feishu-attendance-conflict', 'attendance', person.employee.id, null, { date, reason: 'incomplete' });
          continue;
        }
        const record = buildRecord(person.employee, state.employeeProfiles.find(p => p.employeeId === person.employee.id && p.section === 'attendance') || {}, date, punch);
        if (existing && existing.timeIn === record.timeIn && existing.timeOut === record.timeOut && !!existing.endNextDay === !!record.endNextDay) { summary.unchanged += 1; continue; }
        const lock = existing && (existing.approved ? 'approved' : !String(existing.id).startsWith('feishu-') ? 'timehub' : touchedByPerson(store, existing.id) ? 'corrected' : '');
        if (lock) {
          const why = lock === 'approved' ? 'The TimeHub record is already approved.' : lock === 'corrected' ? 'A person already corrected this day.' : 'TimeHub already has a clock or manual record for this day.';
          queueConflict(store, { employee: person.employee, date, attendance: existing, punch, reason: `${why} Feishu shows ${record.timeIn}–${record.timeOut}.` });
          summary.conflicts += 1;
          store.log(SYSTEM, 'feishu-attendance-conflict', 'attendance', existing.id, { timeIn: existing.timeIn, timeOut: existing.timeOut }, { date, timeIn: record.timeIn, timeOut: record.timeOut, source: 'feishu' });
          continue;
        }
        try {
          saveRecord(store, SYSTEM, 'attendance', existing ? { ...record, id: existing.id, correctionReason: 'Feishu attendance sync refreshed an unapproved Feishu import.' } : record, { trusted: true });
          const saved = state.attendance.find(a => a.employeeId === person.employee.id && a.date === date);
          if (saved) Object.assign(saved, record, { id: existing?.id || record.id });
          else state.attendance.push({ ...record, id: existing?.id || record.id });
          summary[existing ? 'updated' : 'imported'] += 1;
          store.log(SYSTEM, existing ? 'feishu-attendance-update' : 'feishu-attendance-import', 'attendance', existing?.id || record.id, existing ? { timeIn: existing.timeIn, timeOut: existing.timeOut } : null, { date, timeIn: record.timeIn, timeOut: record.timeOut, source: 'feishu', employeeId: person.employee.id });
        } catch (error) {
          queueConflict(store, { employee: person.employee, date, attendance: existing, punch, reason: error.message });
          summary.conflicts += 1;
          store.log(SYSTEM, 'feishu-attendance-conflict', 'attendance', person.employee.id, null, { date, reason: error.message, source: 'feishu' });
        }
      }
    }
    const flagsNow = feishuFlags(store);
    store.db.prepare("INSERT INTO integrations(name, data) VALUES('feishu-hub', ?) ON CONFLICT(name) DO UPDATE SET data=excluded.data")
      .run(JSON.stringify({ ...flagsNow, lastAttendanceAt: new Date().toISOString(), lastAttendanceError: summary.errors.join(' ').slice(0, 500), lastAttendanceSummary: summary }));
    store.log(SYSTEM, 'feishu-attendance-sync', 'integrations', 'feishu-attendance', null, { ...summary, manual: !!manual, from, to: today });
    return { ok: true, ...summary, from, to: today };
  } catch (error) {
    const flagsNow = feishuFlags(store);
    store.db.prepare("INSERT INTO integrations(name, data) VALUES('feishu-hub', ?) ON CONFLICT(name) DO UPDATE SET data=excluded.data")
      .run(JSON.stringify({ ...flagsNow, lastAttendanceAt: new Date().toISOString(), lastAttendanceError: error.message }));
    store.log(SYSTEM, 'feishu-attendance-sync', 'integrations', 'feishu-attendance', null, { ok: false, error: error.message });
    return { ok: false, error: error.message, ...summary };
  } finally { running.delete(store); }
}

export function feishuConflictList(store, actor) {
  permit(actor, ['admin']);
  ensureFeishuTables(store);
  const names = Object.fromEntries(store.read().employees.map(e => [e.id, e.name]));
  return store.db.prepare("SELECT * FROM feishu_attendance_conflicts WHERE status='pending' ORDER BY date DESC, employee_id LIMIT 200").all().map(row => ({
    id: row.id, employeeId: row.employee_id, employeeName: names[row.employee_id] || row.employee_id, date: row.date,
    feishuIn: row.feishu_in, feishuOut: row.feishu_out, existingIn: row.existing_in, existingOut: row.existing_out, reason: row.reason, createdAt: row.created_at,
  }));
}

const resolveSchema = z.object({ action: z.enum(['keep', 'apply']), note: z.string().trim().max(500).default('') }).strict();
export function resolveFeishuConflict(store, actor, id, input) {
  permit(actor, ['admin']);
  const v = resolveSchema.parse(input);
  ensureFeishuTables(store);
  const row = store.db.prepare("SELECT * FROM feishu_attendance_conflicts WHERE id=? AND status='pending'").get(id);
  if (!row) throw new AppError('That review item is no longer waiting.', 404);
  if (v.action === 'apply') {
    if (v.note.trim().length < 3) throw new AppError('Enter a reason (at least 3 characters) for using the Feishu times.', 400);
    if (!row.feishu_in || !row.feishu_out) throw new AppError('Feishu did not send both a clock-in and a clock-out, so there is nothing to apply.', 400);
    const state = store.read();
    const employee = state.employees.find(e => e.id === row.employee_id);
    if (!employee) throw new AppError('Employee ID does not exist.', 404);
    const existing = state.attendance.find(a => a.employeeId === row.employee_id && a.date === row.date);
    const detail = JSON.parse(row.detail || '{}');
    const record = buildRecord(employee, state.employeeProfiles.find(p => p.employeeId === employee.id && p.section === 'attendance') || {}, row.date, {
      inAt: 0, outAt: 0, inId: detail.inId, outId: detail.outId, location: detail.location,
    });
    record.timeIn = row.feishu_in; record.timeOut = row.feishu_out; record.endNextDay = row.feishu_out < row.feishu_in;
    if (!/^\d{2}:\d{2}$/.test(record.scheduledIn)) record.scheduledIn = row.feishu_in;
    record.explanation = `Imported from Feishu and applied by ${actor.username}. Source: Feishu Attendance. ${v.note}`.slice(0, 1000);
    saveRecord(store, actor, 'attendance', existing ? { ...record, id: existing.id, approved: existing.approved, correctionReason: v.note } : { ...record, approved: false }, { trusted: true });
  }
  store.db.prepare('UPDATE feishu_attendance_conflicts SET status=? WHERE id=?').run(v.action === 'keep' ? 'kept' : 'applied', id);
  store.log(actor, v.action === 'keep' ? 'feishu-conflict-keep' : 'feishu-conflict-apply', 'attendance', row.attendance_id || row.employee_id, { date: row.date, timeIn: row.existing_in, timeOut: row.existing_out }, { date: row.date, timeIn: row.feishu_in, timeOut: row.feishu_out, source: 'feishu' });
  return { ok: true };
}

export async function testFeishuAttendance(store, actor, { fetchImpl = globalThis.fetch, env = process.env } = {}) {
  permit(actor, ['admin']);
  const creds = feishuCredentials(store, env);
  if (!(creds.appId && creds.appSecret)) throw new AppError('Add the Feishu App ID and App Secret first.', 400);
  try {
    const { token, base } = await tenantToken(creds, fetchImpl);
    const first = mappedEmployees(store)[0];
    if (!first) return { ok: true, message: 'Feishu accepted the app credentials. Map at least one employee before syncing attendance.' };
    const userId = await resolveUserId(store, first, creds, token, base, fetchImpl);
    if (!userId) return { ok: true, message: 'Feishu accepted the app credentials. The first mapped employee has no Feishu user ID yet.' };
    const today = ymd(manilaStamp(Date.now() / 1000).date);
    await feishuPost(fetchImpl, `${base}/open-apis/attendance/v1/user_tasks/query?employee_type=employee_id&ignore_invalid_users=true`, token, { user_ids: [userId], check_date_from: today, check_date_to: today });
    return { ok: true, message: `Feishu attendance responded for ${first.employee.name}.` };
  } catch (error) { throw new AppError(error.message, 502); }
}
