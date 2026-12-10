import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { completeState, admin } from './helpers.mjs';
import { saveFeishuLogin } from '../src/feishu-login.mjs';
import { saveFeishuHub, saveFeishuEmployee } from '../src/feishu-hub.mjs';
import { syncFeishuLeave, feishuLeaveReviewList, resolveFeishuLeaveReview, feishuLeaveTypes, saveFeishuLeaveType } from '../src/feishu-leave.mjs';

const APP = { appId: 'cli_a1b2c3d4e5f6a7b8', appSecret: 'not-a-real-secret-0123456789' };
const SIL_DAY = '2026-10-05';   // Monday
const MARRIAGE_DAY = '2026-10-06'; // Tuesday, a different day so it never overlaps the SIL leave

function setup() {
  const store = new Store(':memory:');
  store.write(completeState());
  saveFeishuLogin(store, admin, { ...APP, enabled: false });
  saveFeishuEmployee(store, admin, { employeeId: 'EMP-001', openId: '', userId: 'fsuser1', email: '' });
  return store;
}

const leave = (idem, uniqId, names, day) => ({
  approval_id: `ap-${idem}`, uniq_id: uniqId, unit: 1, interval: 8,
  start_time: `${day} 09:00:00`, end_time: `${day} 18:00:00`, i18n_names: names, default_locale: 'en',
  reason: 'family matter', idempotent_id: idem, __day: day,
});
const sil = leave('idem-sil', '700', { en: 'Service Incentive Leave', ch: '服务' }, SIL_DAY);
const marriage = leave('idem-mar', '800', { en: 'Marriage Leave' }, MARRIAGE_DAY);

function fetchFor(approvedLeaves, withdrawnLeaves = []) {
  return async (url, init = {}) => {
    if (String(url).includes('tenant_access_token')) return { ok: true, json: async () => ({ code: 0, tenant_access_token: 't', expire: 7200 }) };
    if (String(url).includes('user_approvals/query')) {
      const body = init.body ? JSON.parse(init.body) : {};
      const picked = body.status === 3 ? withdrawnLeaves : approvedLeaves;
      return { ok: true, json: async () => ({ code: 0, data: { user_approvals: picked.map(l => ({ user_id: 'fsuser1', date: Number(l.__day.replaceAll('-', '')), leaves: [l], time_zone: 'Asia/Manila' })) } }) };
    }
    throw new Error(`unexpected ${url}`);
  };
}

test('leave sync stays off until an administrator turns it on', async () => {
  const store = setup();
  const result = await syncFeishuLeave(store, { fetchImpl: fetchFor([sil]) });
  assert.equal(result.skipped, true);
  store.close();
});

test('an approved Feishu leave is recorded as approved, matched to a TimeHub type, and never imported twice', async () => {
  const store = setup();
  saveFeishuHub(store, admin, { leave: true, lookbackDays: 31 }, { env: {} });
  const fetchImpl = fetchFor([sil, marriage]);

  const first = await syncFeishuLeave(store, { fetchImpl, manual: true, env: {} });
  assert.equal(first.ok, true);
  assert.equal(first.imported, 1, 'the mapped SIL leave is imported');
  assert.equal(first.unmapped, 1, 'the unknown Marriage type goes to review');
  const leaves = store.read().leaves.filter(l => l.employeeId === 'EMP-001');
  assert.equal(leaves.length, 1);
  assert.equal(leaves[0].typeId, 'sil');
  assert.equal(leaves[0].status, 'approved');
  assert.equal(leaves[0].startDate, SIL_DAY);

  // Idempotent: a second sync of the same data creates nothing new.
  const again = await syncFeishuLeave(store, { fetchImpl, manual: true, env: {} });
  assert.equal(again.imported, 0);
  assert.equal(again.unchanged, 1);
  assert.equal(store.read().leaves.filter(l => l.employeeId === 'EMP-001').length, 1);

  // The unmapped type sits in the review list; mapping it and retrying imports it as approved.
  const reviews = feishuLeaveReviewList(store, admin);
  assert.equal(reviews.length, 1);
  assert.match(reviews[0].typeName, /Marriage/);
  saveFeishuLeaveType(store, admin, { uniqId: '800', typeId: 'unpaid' });
  assert.equal(feishuLeaveTypes(store, admin).feishuTypes.find(t => t.uniqId === '800').mappedTo, 'unpaid');
  const retried = resolveFeishuLeaveReview(store, admin, reviews[0].id, { action: 'retry' });
  assert.equal(retried.ok, true);
  const now = store.read().leaves.filter(l => l.employeeId === 'EMP-001');
  assert.equal(now.length, 2);
  assert.ok(now.some(l => l.typeId === 'unpaid' && l.startDate === MARRIAGE_DAY));
  assert.equal(feishuLeaveReviewList(store, admin).length, 0);

  // Audit trail, with no secret leaked.
  assert.ok(store.db.prepare("SELECT 1 FROM audit WHERE action='feishu-leave-import'").get());
  assert.ok(store.db.prepare("SELECT 1 FROM audit WHERE action='feishu-leave-sync'").get());
  assert.equal(JSON.stringify(store.db.prepare("SELECT after_json FROM audit WHERE action LIKE 'feishu-leave%'").all()).includes(APP.appSecret), false);
  store.close();
});

test('a leave withdrawn in Feishu is flagged for HR, not cancelled (approved TimeHub leave is final)', async () => {
  const store = setup();
  saveFeishuHub(store, admin, { leave: true, lookbackDays: 31 }, { env: {} });
  await syncFeishuLeave(store, { fetchImpl: fetchFor([sil]), manual: true, env: {} });
  assert.equal(store.read().leaves.filter(l => l.employeeId === 'EMP-001').length, 1);

  const result = await syncFeishuLeave(store, { fetchImpl: fetchFor([sil], [sil]), manual: true, env: {} });
  assert.equal(result.withdrawn, 1);
  assert.equal(store.read().leaves.find(l => l.employeeId === 'EMP-001').status, 'approved', 'the leave is kept');
  const reviews = feishuLeaveReviewList(store, admin);
  assert.ok(reviews.some(r => /withdrawn in Feishu/i.test(r.reason)));
  store.close();
});
