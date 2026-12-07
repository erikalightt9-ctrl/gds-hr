import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { completeState } from './helpers.mjs';
import { issueSystemMemo, myMemos, memoDetail } from '../src/memos.mjs';
import { sendExplanation, explanationFile, recentExplanations, ackEvidence } from '../src/memo-tracking.mjs';
import { localToday } from '../src/profiles.mjs';

const hr = { username: 'hr1', role: 'hr' };
const worker = { username: 'emp', role: 'employee', employeeId: 'EMP-001' };
const other = { username: 'emp2', role: 'employee', employeeId: 'EMP-002' };
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('memos: the employee sends a written explanation (with an optional file); HR sees it; it does not acknowledge', () => {
  const store = new Store(':memory:'); store.write(completeState());
  try {
    const memo = store.transaction(() => issueSystemMemo(store, { title: 'Notice to Explain', category: 'Notice to Explain', body: 'Fictional notice.', employeeIds: ['EMP-001'], issueDate: localToday(), issuedBy: 'hr1' }));
    assert.throws(() => sendExplanation(store, worker, memo.id, 1, { text: 'short' }), /at least 10/);
    assert.throws(() => sendExplanation(store, other, memo.id, 1, { text: 'I was not there that day at all.' }), /not addressed to you/);
    assert.throws(() => sendExplanation(store, hr, memo.id, 1, { text: 'HR cannot answer for the employee.' }), /permission/i);
    sendExplanation(store, worker, memo.id, 1, { text: 'I was late because of a road closure.' });
    const sent = sendExplanation(store, worker, memo.id, 1, { text: 'Attaching the traffic advisory.', file: { name: 'advisory.png', mime: 'image/png', data: PNG } });
    assert.ok(sent.id);
    const mine = myMemos(store, worker)[0];
    assert.equal(mine.explanations.length, 2);
    assert.equal(mine.acknowledgedAt, null, 'an explanation is not an acknowledgment');
    const x = mine.explanations[1];
    assert.equal(x.fileName, 'advisory.png');
    assert.equal(explanationFile(store, worker, x.fileId).name, 'advisory.png');
    assert.throws(() => explanationFile(store, other, x.fileId), /not found/i);
    assert.equal(ackEvidence(store, hr, x.fileId).mime, 'image/png', 'HR opens the file');
    const row = memoDetail(store, hr, memo.id).versions[0].assignments[0];
    assert.deepEqual(row.explanations.map(e => e.text), ['I was late because of a road closure.', 'Attaching the traffic advisory.']);
    assert.ok(store.db.prepare("SELECT 1 FROM notifications WHERE employee_id IS NULL AND message LIKE '%sent an explanation on memo%'").get(), 'HR is notified');
    const audit = store.db.prepare("SELECT * FROM audit WHERE action='send-explanation'").all();
    assert.equal(audit.length, 2);
    assert.ok(!audit.some(a => /road closure/.test(JSON.stringify(a))), 'the audit row never holds the text');
    const recent = recentExplanations(store, new Set([memo.id]));
    assert.equal(recent.length, 1); assert.deepEqual(recent[0].employeeIds, ['EMP-001']);
    assert.equal(recentExplanations(store, new Set()).length, 0, 'only memos the login can see');
  } finally { store.close(); }
});
