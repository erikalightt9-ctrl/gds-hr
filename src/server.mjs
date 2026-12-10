import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { Store } from './store.mjs';
import { mailerFromEnv } from './mailer.mjs';
import { handleHrRoutes } from './hr-routes.mjs';
import { handleComplianceRoutes } from './compliance-routes.mjs';
import { dayStatuses } from './attendance-days.mjs';
import { refreshCases, endOfDayCheck, listCases, myCases, setTreatment, decideOverpayment } from './attendance-cases.mjs';
import { sendDailyReminders } from './memo-tracking.mjs';
import { recordPayrollDecision } from './attendance-validation.mjs';
import { approvalMatrix, usersAndRoles } from './access-matrix.mjs';
import { requestMovement, decideMovement, clearItem, listMovements, applyDueMovements } from './movements.mjs';
import { resolveClockFlag, suggestedOfficeAddresses } from './clock-flags.mjs';
import { requestSalaryChange, decideSalaryChange, salaryHistory, applyDueSalaryChanges } from './salary-changes.mjs';
import { dpReminderLines } from './discipline-service.mjs';
import { savePayrollInput, deletePayrollInput } from './payroll-inputs.mjs';
import { publicBranding, readSettings } from './hr201.mjs';
import { LEGACY_WORKSPACE } from './roles.mjs';
import { inspectImport, previewImport, commitImport } from './attendance-import.mjs';
import { contributionReview, submitContributionChange, reviewContributionChange, calculateContributions } from './contribution-basis.mjs';
import { saveRecord, deleteRecord, preview, postPayroll, AppError, permit, entityRoles, reviewLeave, reversePayroll, releasePayslips, withholdFromRelease } from './service.mjs';
import { decideLoanApplication, releaseLoan, loanDashboard, setLoanSkips, setLoanSchedule, loanApplicationRecord } from './loans.mjs';
import { renderLoanApplicationPdf } from './loan-pdf.mjs';
import { overtimeQueue, decideOvertime, fileOvertime } from './overtime.mjs';
import { renderFinalPayPdf } from './final-pay-pdf.mjs';
import { renderThirteenthPdf } from './thirteenth-pdf.mjs';
import { thirteenthStatement, finalizeThirteenthPayslip, voidThirteenthPayslip, thirteenthPayslip, thirteenthPayslips, addThirteenthAdjustment, reviewThirteenthAdjustment, thirteenthAdjustments } from './thirteenth-payslip.mjs';
import { renderLeavePdf } from './leave-pdf.mjs';
import { staffNames, fullNameOf } from './staff-names.mjs';
import { messageContacts, unreadMessages, conversation, sendMessage, onChat } from './messages.mjs';
import { thirteenthOverview, savePriorEarnings, saveThirteenthOverrides, computeFinalPay, finalPayRecord, finalPayOverview, setFinalPayRelease, approveFinalPay, addThirteenthYear } from './thirteenth.mjs';
import { contributionOverview, confirmContributionMonth } from './contribution-report.mjs';
import { reopenMonth as reopenContributionMonth } from './contribution-confirm.mjs';
import { officeNetworks, networkStatus, changeOfficeNetworks } from './office-network.mjs';
import { addContributionEmployee } from './contribution-encode.mjs';
import { saveMonthEdit } from './contribution-month.mjs';
import { myEmployment } from './my-employment.mjs';
import { myAttendanceSummary } from './attendance-summary.mjs';
import { myBenefits, employeeBenefits, benefitsOverview, recordRemittance, saveHmo, saveAllowance, recordAllowancePayment, proofFile } from './benefits.mjs';
import { connectFeishu, feishuStatus, saveFeishu, sendFeishuTest } from './feishu.mjs';
import { feishuLoginStatus, saveFeishuLogin, feishuLoginAvailable, startFeishu, finishFeishu, completeFeishuTotp, myFeishu, unlinkFeishu } from './feishu-login.mjs';
import { feishuHubStatus, saveFeishuHub, feishuEmployeeMap, saveFeishuEmployee, feishuAllowlist, lookupFeishuEgressIp } from './feishu-hub.mjs';
import { attachFeishuNotify, sendFeishuNotifyTest, testFeishuApp } from './feishu-notify.mjs';
import { syncFeishuAttendance, feishuConflictList, resolveFeishuConflict, testFeishuAttendance } from './feishu-attendance.mjs';
import { syncFeishuLeave, feishuLeaveReviewList, resolveFeishuLeaveReview, feishuLeaveTypes, saveFeishuLeaveType, testFeishuLeave } from './feishu-leave.mjs';
import { activeMailer, sendFeishuMailTest } from './feishu-mail.mjs';
import { phoneCheck, setPhoneCheck, loginGate, finishPasskeyLogin, passkeyOptions, registerPasskey, myDevices, rememberDevice, fingerprintOptions, fingerprintSignIn, removePasskey, resetDevices, deviceHash, deviceTokenFromCookie, newDeviceToken } from './devices.mjs';
import { inbox as approvalInbox, myDecisions } from './approval-chain.mjs';
import { confirmRunPayment, confirmLoanPayment } from './payment-tracking.mjs';
import { setAccountScope, scopeOf, canSeePay, canSeeSensitive, PAY_PATHS, stripForPermissions } from './account-scope.mjs';
import { permissionContext } from './company-scope.mjs';
import { scopeContext, companyScope, filterPayload, refusedSingle, recordOwner, namedEmployees, REFUSED } from './company-scope.mjs';
import { addUser, setDisplayName, login, issueSession, session, checkLimit, changePassword, requestRecovery, issuePasswordReset, setUserEmail, registeredEmail, redeemPasswordReset, setDisabled, deleteUser, configureMfa, createEmployeeAccounts, signOutEverywhere, activeSessionUsers, myAccount, linkMyAccount } from './auth.mjs';
import { previewSchema, postSchema } from './schema.mjs';
import { leaveBalance } from './engine.mjs';
import { payrollWorkbook } from './export.mjs';
import { availableReports, buildReport, payrollRunPdf } from './reports.mjs';
import { getProfile, saveProfile, uploadDocument, getDocument, updateDocument, visibleAudit, derivedInformation } from './profiles.mjs';
import { employeeDashboard, locateAddress, punch, applyLeave, attachLeaveProof, reviewLeaveProof, requestLeaveProof, cancelLeave, submitExplanation, reviewExplanation, returnExplanation, replyExplanation, liveDashboard, correctClock, ownPayslip, payslipPdf, payslipFromRow, staffPayslip, designationOf, employeeCompany, locationAddress, earlierHistory, announceDuePayslips, employeeClockEvents, explanationsOverview } from './portal.mjs';
import { runMigrations } from './migrations.mjs';
import { runTardinessMemos } from './tardiness-memo.mjs';
import { submitAttendanceRequest, ownAttendanceRequests, cancelAttendanceRequest, replyAttendanceRequest, attendanceRequestsOverview, startReview, requestInformation, addRemark, rejectAttendanceRequest, approveAttendanceRequest, remindOverdueRequests } from './attendance-requests.mjs';
import { runReminders } from './reminders.mjs';
import { startBackupSchedule } from './backup-r2.mjs';
import { runLocalBackup, checkBackupHealth, backupStatus } from './local-backup.mjs';
import { ensureHolidayYears, addNextHolidayYear, ensureHolidayYear } from './holidays-auto.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const loginSchema = z.object({ username: z.string().min(1).max(80), password: z.string().min(1).max(200), otp: z.string().max(6).default('') }).strict();
async function readBody(req, maximum = 256000) {
  const body = await readBodyRaw(req, maximum), limited = scopeContext.getStore();
  if (limited && namedEmployees(new URL('http://x/'), body).some(id => !limited.scope.ids.has(id) && limited.scope.blocked.includes(id))) throw new AppError(REFUSED, 403);
  // Payroll preview / posting (start, end, pay13th): a company-limited login computes and posts only its companies.
  if (limited && body && typeof body === 'object' && 'start' in body && 'end' in body && 'pay13th' in body && !(Array.isArray(body.employeeIds) && body.employeeIds.length)) return { ...body, employeeIds: [...limited.scope.ids] };
  return body;
}
async function readBodyRaw(req, maximum = 256000) {
  if (!String(req.headers['content-type']).startsWith('application/json')) throw new AppError('Use application/json.', 415);
  let length = 0; const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > maximum) throw new AppError('Request is too large.', 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { throw new AppError('Invalid JSON.'); }
}
function interfaceVersion() {
  const dir = path.join(directory, '../public');
  return readdirSync(dir).filter(f => /\.(js|css|html)$/.test(f)).map(f => `${f}:${Math.round(statSync(path.join(dir, f)).mtimeMs)}`).sort().join('|').split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
}
function constantEqual(a, b) { const x = Buffer.from(a || ''), y = Buffer.from(b || ''); return x.length === y.length && timingSafeEqual(x, y); }
// What an employee sees in their notification bell after each of their own submissions.
const days = (a, b) => (b && b !== a ? `${a} to ${b}` : a);
export function employeeNotice(pathname, data = {}) {
  const rules = [
    [/^\/api\/me\/clock$/, () => `Time ${data.kind === 'out' ? 'out' : 'in'} recorded${data.time ? ` at ${data.time}` : ''} and sent to HR.`],
    [/^\/api\/me\/leaves$/, () => `Leave request submitted${data.startDate ? ` for ${days(data.startDate, data.endDate)}` : ''}. Waiting for HR approval.`],
    [/^\/api\/me\/leaves\/[^/]+\/cancel$/, () => 'Leave request cancelled.'],
    [/^\/api\/me\/leaves\/[^/]+\/proof$/, () => 'Leave proof uploaded. Waiting for HR review.'],
    [/^\/api\/me\/explanations\/[^/]+\/reply$/, () => `Your reply on the attendance explanation${data.date ? ` for ${data.date}` : ''} was sent to HR.`],
    [/^\/api\/me\/explanations$/, () => `Attendance explanation submitted${data.date ? ` for ${data.date}` : ''}. Waiting for HR review.`],
    [/^\/api\/me\/documents$/, () => `Supporting document uploaded${data.name ? `: ${data.name}` : ''}.`],
    [/^\/api\/hr\/me\/overtime$/, () => `Overtime filed for ${data.date} (${data.hours} h). Waiting for HR approval.`],
    [/^\/api\/hr\/me\/overtime\/[^/]+\/cancel$/, () => `Overtime filing for ${data.date} cancelled.`],
    [/^\/api\/hr\/me\/overtime\/[^/]+$/, () => `Overtime application for ${data.date} updated (${data.hours} h). Waiting for HR approval.`],
    [/^\/api\/hr\/me\/loans$/, () => `${data.type || 'Loan'} application submitted. Waiting for HR review.`],
    [/^\/api\/hr\/me\/loans\/[^/]+\/cancel$/, () => 'Loan application cancelled.'],
    [/^\/api\/hr\/me\/datasheet$/, () => (data.status === 'submitted' ? 'Data sheet submitted. Waiting for HR review.' : 'Data sheet draft saved.')],
    [/^\/api\/hr\/me\/documents$/, () => `201 document uploaded${data.requirementName ? `: ${data.requirementName}` : ''}. Waiting for HR review.`],
    [/^\/api\/hr\/me\/memos\/.+\/acknowledge$/, () => 'Memo receipt acknowledged.'],
  ];
  const match = rules.find(([re]) => re.test(pathname));
  return match ? match[1]() : null;
}
export function createApp({ store, origin, setupToken, demo = false, mailer = null, fetchImpl = fetch }) {
  const secure = origin.startsWith('https:');
  // Fingerprint sign-in (WebAuthn) is bound to the site's host name; it needs https (or localhost).
  const webauthn = { origin, rpId: new URL(origin).hostname, rpName: 'GDS HR' };
  // Feishu group alerts: HR notices and new leave applications go to the HR group chat when set up (Settings).
  connectFeishu(store, { origin, fetchImpl });
  attachFeishuNotify(store);
  return http.createServer(async (req, res) => {
    let selfNotice = null;   // set for an employee's own submissions; recorded in their notification bell
    const send = (status, data) => {
      if (selfNotice && status < 300) { try { const text = employeeNotice(selfNotice.pathname, data); if (text) store.notify(selfNotice.employeeId, text); } catch { /* a notice never blocks the submission */ } }
      const perms = permissionContext.getStore();
      if (perms && status < 300) data = stripForPermissions(data, perms);
      const limited = scopeContext.getStore();
      if (limited && status < 300) {
        if (refusedSingle(data, limited.scope)) { res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: REFUSED })); return; }
        data = filterPayload(data, limited.scope);
      }
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data));
    };
    // no-transform: Cloudflare must not inject scripts (its Web Analytics beacon, which the CSP blocks) or alter pages.
    res.setHeader('Cache-Control', 'no-store, no-transform');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self' https://www.openstreetmap.org; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const url = new URL(req.url, origin), pathname = url.pathname;
      if (!pathname.startsWith('/api/')) {
        const files = { '/welcome-mascot.png': ['welcome-mascot.png', 'image/png'], '/gds-logo.png': ['gds-logo.png', 'image/png'], '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/profiles.js': ['profiles.js', 'text/javascript'], '/searchable-select.js': ['searchable-select.js', 'text/javascript'], '/bir-ui.js': ['bir-ui.js', 'text/javascript'], '/discipline-ui.js': ['discipline-ui.js', 'text/javascript'], '/discipline-case.js': ['discipline-case.js', 'text/javascript'], '/report-library-ui.js': ['report-library-ui.js', 'text/javascript'], '/attendance-cases-ui.js': ['attendance-cases-ui.js', 'text/javascript'], '/memo-viewer.js': ['memo-viewer.js', 'text/javascript'], '/payroll-review.js': ['payroll-review.js', 'text/javascript'], '/salary-ui.js': ['salary-ui.js', 'text/javascript'], '/access-ui.js': ['access-ui.js', 'text/javascript'], '/approvals-inbox.js': ['approvals-inbox.js', 'text/javascript'], '/movements-ui.js': ['movements-ui.js', 'text/javascript'], '/portal-cases.js': ['portal-cases.js', 'text/javascript'], '/portal-benefits.js': ['portal-benefits.js', 'text/javascript'], '/portal-employment.js': ['portal-employment.js', 'text/javascript'], '/portal-attendance-stats.js': ['portal-attendance-stats.js', 'text/javascript'], '/benefits-ui.js': ['benefits-ui.js', 'text/javascript'], '/portal.js': ['portal.js', 'text/javascript'], '/contributions.js': ['contributions.js', 'text/javascript'], '/install.js': ['install.js', 'text/javascript'], '/welcome.js': ['welcome.js', 'text/javascript'], '/timecard.js': ['timecard.js', 'text/javascript'], '/attendance-import.js': ['attendance-import.js', 'text/javascript'], '/contribution-basis.js': ['contribution-basis.js', 'text/javascript'], '/hr-common.js': ['hr-common.js', 'text/javascript'], '/messages.js': ['messages.js', 'text/javascript'], '/notice-detail.js': ['notice-detail.js', 'text/javascript'], '/overtime-ui.js': ['overtime-ui.js', 'text/javascript'], '/clock-records-ui.js': ['clock-records-ui.js', 'text/javascript'], '/requests-ui.js': ['requests-ui.js', 'text/javascript'], '/attendance-month.js': ['attendance-month.js', 'text/javascript'], '/hr-files.js': ['hr-files.js', 'text/javascript'], '/hr-dashboard.js': ['hr-dashboard.js', 'text/javascript'], '/hr-memos.js': ['hr-memos.js', 'text/javascript'], '/hr-trainings.js': ['hr-trainings.js', 'text/javascript'], '/hr-admin.js': ['hr-admin.js', 'text/javascript'], '/feishu-admin.js': ['feishu-admin.js', 'text/javascript'], '/portal-hr.js': ['portal-hr.js', 'text/javascript'], '/payroll-breakdown.js': ['payroll-breakdown.js', 'text/javascript'], '/loans-ui.js': ['loans-ui.js', 'text/javascript'], '/thirteenth-ui.js': ['thirteenth-ui.js', 'text/javascript'], '/contributions-ui.js': ['contributions-ui.js', 'text/javascript'], '/hr201.css': ['hr201.css', 'text/css'], '/theme-forest.css': ['theme-forest.css', 'text/css'], '/welcome-handshake.webp': ['welcome-handshake.webp', 'image/webp'], '/fonts/dancing-script-700.woff2': ['fonts/dancing-script-700.woff2', 'font/woff2'], '/sw.js': ['sw.js', 'text/javascript'], '/offline.html': ['offline.html', 'text/html'], '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'], '/icons/icon-192.png': ['icons/icon-192.png', 'image/png'], '/icons/icon-512.png': ['icons/icon-512.png', 'image/png'], '/icons/icon-maskable-512.png': ['icons/icon-maskable-512.png', 'image/png'], '/icons/apple-touch-icon.png': ['icons/apple-touch-icon.png', 'image/png'], '/theme.css': ['theme.css', 'text/css'], '/style.css': ['style.css', 'text/css'] };
        const file = files[pathname];
        if (req.method !== 'GET' || !file) throw new AppError('Not found.', 404);
        const body = await readFile(path.join(directory, '../public', file[0]));
        res.writeHead(200, { 'Content-Type': file[1].startsWith('text/') ? `${file[1]}; charset=utf-8` : file[1] }); res.end(body); return;
      }
      const mutation = req.method !== 'GET';
      if (mutation && req.headers.origin !== origin) throw new AppError('Request origin is not allowed.', 403);
      const client = req.socket.remoteAddress || 'unknown';
      // The visitor's public address: from Cloudflare when the request comes through the local tunnel, else the socket.
      const visitorIp = /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(client) && req.headers['cf-connecting-ip'] ? String(req.headers['cf-connecting-ip']) : client;
      if (pathname === '/api/branding' && req.method === 'GET') { send(200, publicBranding(store)); return; }
      // Interface version: every open tab compares this to the version it loaded and offers a safe refresh when it changes.
      if (pathname === '/api/version' && req.method === 'GET') { send(200, { version: interfaceVersion() }); return; }
      if (pathname === '/api/session' && req.method === 'GET') {
        const auth = session(store, req.headers.cookie);
        send(200, { user: auth?.user || null, csrf: auth?.csrf || null, demo, setup: store.db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0 }); return;
      }
      if (pathname === '/api/setup' && req.method === 'POST') {
        checkLimit(store, `setup:${visitorIp}`);
        const body = await readBody(req);
        if (typeof body.token !== 'string' || !setupToken || !constantEqual(body.token, setupToken)) throw new AppError('The setup code is incorrect.', 403);
        const user = await addUser(store, { username: body.username, password: body.password, role: 'admin' });
        send(201, { user }); return;
      }
      if (pathname === '/api/login' && req.method === 'POST') {
        const body = loginSchema.parse(await readBody(req));
        // Employee phones are recognised by a long-lived device cookie; a new phone needs fingerprint verification.
        const existingDevice = deviceTokenFromCookie(req.headers.cookie), deviceToken = existingDevice || newDeviceToken();
        const deviceCookie = `hr_device=${deviceToken}; Path=/; HttpOnly; SameSite=Strict; Max-Age=157680000${secure ? '; Secure' : ''}`;
        const gate = user => loginGate(store, user, deviceHash(deviceToken), webauthn, String(req.headers['user-agent'] || ''));
        let auth;
        try { auth = await login(store, body.username, body.password, `login:${visitorIp}`, body.otp, { currentTokenHash: session(store, req.headers.cookie)?.tokenHash || '', gate }); }
        finally { if (!existingDevice) res.setHeader('Set-Cookie', deviceCookie); }
        if (auth.needsPasskey) { send(200, { needsPasskey: true, pendingToken: auth.pendingToken, options: auth.options }); return; }
        res.setHeader('Set-Cookie', [`hr_session=${auth.token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secure ? '; Secure' : ''}`, ...(existingDevice ? [] : [deviceCookie])]);
        send(200, { user: auth.user, csrf: auth.csrf, demo }); return;
      }
      if (pathname === '/api/login/passkey' && req.method === 'POST') {
        checkLimit(store, `passkey:${visitorIp}`, 30);
        const body = z.object({ pendingToken: z.string().max(80), credential: z.object({ id: z.string().max(1400), rawId: z.string().max(1400).optional(), type: z.string().max(40).optional(), response: z.record(z.string(), z.string().max(20000)) }).passthrough() }).strict().parse(await readBody(req));
        const user = finishPasskeyLogin(store, body.pendingToken, body.credential, webauthn);
        const auth = issueSession(store, user, session(store, req.headers.cookie)?.tokenHash || '');
        res.setHeader('Set-Cookie', `hr_session=${auth.token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secure ? '; Secure' : ''}`);
        send(200, { user: auth.user, csrf: auth.csrf, demo }); return;
      }
      // Sign in with the fingerprint alone (employees with a fingerprint set up): no username or password.
      if (pathname === '/api/login/fingerprint/options' && req.method === 'POST') {
        checkLimit(store, `fingerprint:${visitorIp}`, 200);
        const existing = deviceTokenFromCookie(req.headers.cookie), token = existing || newDeviceToken();
        if (!existing) res.setHeader('Set-Cookie', `hr_device=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=157680000${secure ? '; Secure' : ''}`);
        send(200, fingerprintOptions(store, deviceHash(token), webauthn, String(req.headers['user-agent'] || ''))); return;
      }
      if (pathname === '/api/login/fingerprint' && req.method === 'POST') {
        checkLimit(store, `fingerprint:${visitorIp}`, 200);
        const body = z.object({ token: z.string().max(80), credential: z.object({ id: z.string().max(1400), rawId: z.string().max(1400).optional(), type: z.string().max(40).optional(), response: z.record(z.string(), z.string().max(20000)) }).passthrough() }).strict().parse(await readBody(req));
        const user = fingerprintSignIn(store, body.token, body.credential, webauthn);
        const auth = issueSession(store, user, session(store, req.headers.cookie)?.tokenHash || '');
        res.setHeader('Set-Cookie', `hr_session=${auth.token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secure ? '; Secure' : ''}`);
        send(200, { user: auth.user, csrf: auth.csrf, demo }); return;
      }
      // Sign in with Feishu (feishu-login.mjs): start sends the browser to Feishu; the callback links or signs in.
      // The callback page moves on with a same-site refresh so the Strict session cookie is used from the first page.
      const backTo = (hash, cookie) => { if (cookie) res.setHeader('Set-Cookie', cookie); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/${hash}"><title>GDS HR</title><p>Continuing… <a href="/${hash}">Open the HR system</a></p>`); };
      if (pathname === '/api/login/feishu/available' && req.method === 'GET') { send(200, feishuLoginAvailable(store)); return; }
      if (pathname === '/api/login/feishu/start' && req.method === 'GET') {
        checkLimit(store, `feishu:${visitorIp}`, 200);
        try { res.writeHead(302, { Location: startFeishu(store, { kind: 'login' }, { origin }) }); res.end(); } catch (error) { backTo(`#feishu-error=${encodeURIComponent(error.message)}`); }
        return;
      }
      if (pathname === '/api/login/feishu/callback' && req.method === 'GET') {
        checkLimit(store, `feishu:${visitorIp}`, 200);
        try {
          if (url.searchParams.get('error')) throw new AppError('Feishu sign-in was cancelled.', 400);
          const done = await finishFeishu(store, { code: url.searchParams.get('code'), state: url.searchParams.get('state') }, { origin, fetchImpl });
          if (done.kind === 'link') { backTo('#feishu-linked'); return; }
          if (done.kind === 'totp') { backTo(`#feishu-totp=${done.pendingToken}`); return; }
          const auth = issueSession(store, done.user, session(store, req.headers.cookie)?.tokenHash || '');
          backTo('', `hr_session=${auth.token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secure ? '; Secure' : ''}`);
        } catch (error) { backTo(`#feishu-error=${encodeURIComponent(error.message)}`); }
        return;
      }
      if (pathname === '/api/login/feishu/totp' && req.method === 'POST') {
        checkLimit(store, `feishu-totp:${visitorIp}`, 10);
        const body = z.object({ pendingToken: z.string().regex(/^[a-f0-9]{64}$/), otp: z.string().regex(/^\d{6}$/) }).strict().parse(await readBody(req));
        const user = completeFeishuTotp(store, body.pendingToken, body.otp);
        const auth = issueSession(store, user, session(store, req.headers.cookie)?.tokenHash || '');
        res.setHeader('Set-Cookie', `hr_session=${auth.token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secure ? '; Secure' : ''}`);
        send(200, { user: auth.user, csrf: auth.csrf, demo }); return;
      }
      if (pathname === '/api/recovery/request' && req.method === 'POST') {
        checkLimit(store, `recovery:${visitorIp}`); const body = z.object({ identifier: z.string().trim().min(1).max(80) }).strict().parse(await readBody(req));
        send(200, { message: requestRecovery(store, body.identifier, { mailer: activeMailer(store, mailer), origin }).message }); return;
      }
      if (pathname === '/api/recovery/reset' && req.method === 'POST') {
        checkLimit(store, `reset:${visitorIp}`); const body = z.object({ token: z.string().max(64), password: z.string().min(9).max(200) }).strict().parse(await readBody(req));
        send(200, await redeemPasswordReset(store, body.token, body.password)); return;
      }
      const auth = session(store, req.headers.cookie);
      if (!auth) throw new AppError('Please sign in.', 401);
      if (mutation && !constantEqual(String(req.headers['x-csrf-token'] || ''), auth.csrf)) throw new AppError('Your session token is invalid. Reload and try again.', 403);
      // Salary and sensitive-file permissions (Account & access → Access): pay modules closed, values stripped.
      if (auth.user.role !== 'employee' && !pathname.startsWith('/api/me/') && !pathname.startsWith('/api/hr/me/')) {
        const pay = canSeePay(auth.user), sensitive = canSeeSensitive(auth.user);
        if (!pay && PAY_PATHS.test(pathname)) throw new AppError('Salary and compensation records need the Salary permission (Account & access → Access).', 403);
        if (!pay || !sensitive) permissionContext.enterWith({ pay, sensitive });
      }
      // Company separation for a company-limited login (src/company-scope.mjs): every read, reply and named record.
      {
        const full = store.read(), scope = companyScope(full, auth.user);
        if (scope) {
          const outside = id => id && full.employees.some(e => e.id === id) && !scope.ids.has(id);
          if (namedEmployees(url, null).some(outside)) throw new AppError(REFUSED, 403);
          for (const segment of pathname.split('/').map(decodeURIComponent).map(s => s.replace(/\.(pdf|xlsx|csv)$/, '')).filter(s => s.length >= 6 && !/^api$/.test(s))) {
            if (outside(segment) || outside(recordOwner(store, full, segment))) throw new AppError(REFUSED, 403);
          }
          scopeContext.enterWith({ scope, filterReads: !mutation });
        }
      }
      // The service account (integrations such as the AI assistant) reads only: changes and approvals need a named person.
      if (auth.user.finance && mutation && !['/api/logout', '/api/password', '/api/me/mfa'].includes(pathname) && !pathname.startsWith('/api/me/') && !/\/release$|\/withheld$|\/settle$|\/confirm$|^\/api\/benefits\/(remittances$|allowances\/[a-f0-9-]+\/payments$)/.test(pathname)) throw new AppError('The Finance / Releasing Officer records releases and payment references; other changes are made by HR or Payroll.', 403);
      if (auth.user.service && mutation && !['/api/logout', '/api/password'].includes(pathname)) throw new AppError('The service account is read-only. Changes and approvals must be made with a named person\'s account.', 403);
      if (auth.user.role === 'employee' && req.method === 'POST') selfNotice = { pathname, employeeId: auth.user.employeeId };
      // A default password must be replaced before anything else can be used.
      if (auth.user.mustChangePassword && !['/api/events', '/api/logout', '/api/password', '/api/version'].includes(pathname)) throw new AppError('Choose your own password first.', 403);
      // Two-factor sign-in is required for HR, HR Staff, Payroll and Management accounts: nothing else until it is set up.
      if (auth.user.mfaRequired && !['/api/events', '/api/logout', '/api/mfa', '/api/version', '/api/session'].includes(pathname)) throw new AppError('Set up two-factor sign-in first (required for HR, Payroll and Management accounts).', 403);
      if (pathname === '/api/events' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        const valid = () => !!session(store, req.headers.cookie);
        const changed = () => { if (!valid()) { res.end(); return; } res.write(`event: change\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`); };
        res.write('event: ready\ndata: {}\n\n');
        const removeChat = onChat(ids => { if (ids.includes(auth.user.id) && valid()) res.write('event: chat\ndata: {}\n\n'); });
        const remove = store.onChange(changed), heartbeat = setInterval(() => { if (!valid()) res.end(); else res.write(': heartbeat\n\n'); }, 15000);
        res.on('close', () => { clearInterval(heartbeat); remove(); removeChat(); }); return;
      }
      if (pathname === '/api/logout' && req.method === 'POST') {
        store.db.prepare('DELETE FROM sessions WHERE token_hash=?').run(auth.tokenHash);
        res.setHeader('Set-Cookie', `hr_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`);
        send(200, { ok: true }); return;
      }
      if (pathname === '/api/me/account' && req.method === 'GET') { send(200, myAccount(store, auth.user, store.read().employees)); return; }
      if (pathname === '/api/me/account/link' && req.method === 'POST') { const b = z.object({ employeeId: z.string().max(40) }).strict().parse(await readBody(req)); send(200, linkMyAccount(store, auth.user, b.employeeId, store.read().employees)); return; }
      if (pathname === '/api/password' && req.method === 'POST') {
        checkLimit(store, `password:${auth.user.id}`);
        const body = z.object({ currentPassword: z.string().max(200), newPassword: z.string().min(9).max(200) }).strict().parse(await readBody(req));
        await changePassword(store, auth.user, body.currentPassword, body.newPassword); send(200, { ok: true }); return;
      }
      // Feishu sign-in: settings (admin) and each person's own link.
      if (pathname === '/api/integrations/feishu-login' && req.method === 'GET') { send(200, feishuLoginStatus(store, auth.user, { origin })); return; }
      if (pathname === '/api/integrations/feishu-login' && req.method === 'POST') { send(200, saveFeishuLogin(store, auth.user, await readBody(req), { origin })); return; }
      if (pathname === '/api/me/feishu' && req.method === 'GET') { send(200, myFeishu(store, auth.user)); return; }
      if (pathname === '/api/me/feishu/link' && req.method === 'POST') { send(200, { url: startFeishu(store, { kind: 'link', user: auth.user }, { origin }) }); return; }
      if (pathname === '/api/me/feishu/unlink' && req.method === 'POST') { send(200, unlinkFeishu(store, auth.user)); return; }
      // Feishu group alerts (feishu.mjs; admin only).
      if (pathname === '/api/integrations/feishu' && req.method === 'GET') { send(200, feishuStatus(store, auth.user)); return; }
      if (pathname === '/api/integrations/feishu' && req.method === 'POST') { send(200, saveFeishu(store, auth.user, await readBody(req))); return; }
      if (pathname === '/api/integrations/feishu/test' && req.method === 'POST') { const result = await sendFeishuTest(store, auth.user); send(200, { ...result, status: feishuStatus(store, auth.user) }); return; }
      // Feishu integration (notifications, sign-in email match, attendance, mail). Each switch is off until an administrator turns it on.
      if (pathname === '/api/integrations/feishu-hub' && req.method === 'GET') { send(200, feishuHubStatus(store, auth.user, { origin })); return; }
      if (pathname === '/api/integrations/feishu-hub/allowlist' && req.method === 'GET') { send(200, feishuAllowlist(store, auth.user)); return; }
      if (pathname === '/api/integrations/feishu-hub/allowlist' && req.method === 'POST') { send(200, await lookupFeishuEgressIp(store, auth.user, { fetchImpl })); return; }
      if (pathname === '/api/integrations/feishu-hub' && req.method === 'POST') { send(200, saveFeishuHub(store, auth.user, await readBody(req), { origin })); return; }
      if (pathname === '/api/integrations/feishu-hub/notify/test' && req.method === 'POST') { send(200, await sendFeishuNotifyTest(store, auth.user, await readBody(req))); return; }
      if (pathname === '/api/integrations/feishu-hub/app/test' && req.method === 'POST') { send(200, await testFeishuApp(store, auth.user)); return; }
      if (pathname === '/api/integrations/feishu-hub/employees' && req.method === 'GET') { send(200, feishuEmployeeMap(store, auth.user)); return; }
      if (pathname === '/api/integrations/feishu-hub/employees' && req.method === 'POST') { send(200, saveFeishuEmployee(store, auth.user, await readBody(req))); return; }
      if (pathname === '/api/integrations/feishu-hub/attendance/sync' && req.method === 'POST') {
        const result = await syncFeishuAttendance(store, { fetchImpl, manual: true });
        if (result.skipped) throw new AppError(result.reason || 'Attendance sync is off.', 400);
        if (!result.ok) throw new AppError(result.error || 'Feishu attendance sync failed.', 502);
        send(200, result); return;
      }
      if (pathname === '/api/integrations/feishu-hub/attendance/test' && req.method === 'POST') { send(200, await testFeishuAttendance(store, auth.user, { fetchImpl })); return; }
      if (pathname === '/api/integrations/feishu-hub/attendance/conflicts' && req.method === 'GET') { send(200, feishuConflictList(store, auth.user)); return; }
      const feishuConflict = pathname.match(/^\/api\/integrations\/feishu-hub\/attendance\/conflicts\/([A-Za-z0-9-]+)$/);
      if (feishuConflict && req.method === 'POST') { send(200, resolveFeishuConflict(store, auth.user, feishuConflict[1], await readBody(req))); return; }
      if (pathname === '/api/integrations/feishu-hub/leave/sync' && req.method === 'POST') {
        const result = await syncFeishuLeave(store, { fetchImpl, manual: true });
        if (result.skipped) throw new AppError(result.reason || 'Leave sync is off.', 400);
        if (!result.ok) throw new AppError(result.error || 'Feishu leave sync failed.', 502);
        send(200, result); return;
      }
      if (pathname === '/api/integrations/feishu-hub/leave/test' && req.method === 'POST') { send(200, await testFeishuLeave(store, auth.user, { fetchImpl })); return; }
      if (pathname === '/api/integrations/feishu-hub/leave/reviews' && req.method === 'GET') { send(200, feishuLeaveReviewList(store, auth.user)); return; }
      const feishuLeaveReview = pathname.match(/^\/api\/integrations\/feishu-hub\/leave\/reviews\/([A-Za-z0-9-]+)$/);
      if (feishuLeaveReview && req.method === 'POST') { send(200, resolveFeishuLeaveReview(store, auth.user, feishuLeaveReview[1], await readBody(req))); return; }
      if (pathname === '/api/integrations/feishu-hub/leave/types' && req.method === 'GET') { send(200, feishuLeaveTypes(store, auth.user)); return; }
      if (pathname === '/api/integrations/feishu-hub/leave/types' && req.method === 'POST') { send(200, saveFeishuLeaveType(store, auth.user, await readBody(req))); return; }
      if (pathname === '/api/integrations/feishu-hub/mail/test' && req.method === 'POST') {
        const body = z.object({ to: z.string().trim().max(254) }).strict().parse(await readBody(req));
        send(200, await sendFeishuMailTest(store, auth.user, { to: body.to, fallback: mailer })); return;
      }
      // Phones and fingerprint sign-in (devices.mjs). The check is off until an administrator turns it on.
      // The phone in use is remembered when the employee opens the list or sets up a fingerprint (rememberDevice).
      const thisPhone = () => {
        const existing = deviceTokenFromCookie(req.headers.cookie), token = existing || newDeviceToken();
        if (!existing) res.setHeader('Set-Cookie', `hr_device=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=157680000${secure ? '; Secure' : ''}`);
        rememberDevice(store, auth.user, deviceHash(token), String(req.headers['user-agent'] || ''));
      };
      if (pathname === '/api/devices/settings' && req.method === 'GET') { permit(auth.user, ['admin']); send(200, phoneCheck(store)); return; }
      if (pathname === '/api/devices/settings' && req.method === 'POST') { const v = z.object({ enforce: z.boolean() }).strict().parse(await readBody(req)); send(200, setPhoneCheck(store, auth.user, v.enforce)); return; }
      if (pathname === '/api/me/devices' && req.method === 'GET') { thisPhone(); send(200, myDevices(store, auth.user)); return; }
      if (pathname === '/api/me/passkeys/options' && req.method === 'POST') { send(200, passkeyOptions(store, auth.user, webauthn)); return; }
      if (pathname === '/api/me/passkeys' && req.method === 'POST') {
        const body = z.object({ credential: z.object({ id: z.string().max(1400), rawId: z.string().max(1400).optional(), type: z.string().max(40).optional(), response: z.record(z.string(), z.string().max(40000)) }).passthrough() }).strict().parse(await readBody(req));
        const enrolled = registerPasskey(store, auth.user, body.credential, webauthn); thisPhone(); send(201, enrolled); return;
      }
      const removeKey = pathname.match(/^\/api\/me\/passkeys\/([A-Za-z0-9_-]{1,1400})\/remove$/);
      if (removeKey && req.method === 'POST') { send(200, removePasskey(store, auth.user, removeKey[1])); return; }
      if (pathname === '/api/mfa' && req.method === 'POST') {
        checkLimit(store, `mfa:${auth.user.id}`);
        const body = z.object({ action: z.enum(['begin', 'confirm', 'disable']), password: z.string().max(200), code: z.string().max(6).default('') }).strict().parse(await readBody(req));
        send(200, await configureMfa(store, auth.user, body)); return;
      }
      const addressRoute = pathname.match(/^\/api\/location-address\/([a-f0-9-]+)$/);
      if (addressRoute && req.method === 'POST') { checkLimit(store, `geocoding:${auth.user.id}`); send(200, await locationAddress(store, auth.user, addressRoute[1])); return; }
      // Day-by-day attendance history (every date of the month, gaps highlighted): HR / Admin / Payroll for anyone, an
      // employee for themself. Incomplete-attendance cases: HR list and actions; the employee's own list.
      if (pathname === '/api/attendance-days' && req.method === 'GET') {
        const month = url.searchParams.get('month') || '', id = auth.user.role === 'employee' ? auth.user.employeeId : url.searchParams.get('employeeId') || '';
        if (auth.user.role !== 'employee') permit(auth.user, ['admin', 'hr', 'payroll']);
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new AppError('Choose a month.');
        const state = store.read(), employee = state.employees.find(e => e.id === id);
        if (!employee) throw new AppError('Employee not found.', 404);
        const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
        const cases = new Map(store.db.prepare('SELECT date, data FROM attendance_cases WHERE employee_id=?').all(id).map(r => [r.date, JSON.parse(r.data)]));
        send(200, dayStatuses(store, state, employee, `${month}-01`, last).map(d => ({ ...d, case: cases.get(d.date) ? { id: cases.get(d.date).id, status: cases.get(d.date).status, due: cases.get(d.date).due, treatment: cases.get(d.date).treatment, adjustment: cases.get(d.date).adjustment, resolution: cases.get(d.date).resolution || "" } : null }))); return;
      }
      if (pathname === '/api/attendance-cases' && req.method === 'GET') { send(200, listCases(store, auth.user)); return; }
      if (pathname === '/api/me/attendance-cases' && req.method === 'GET') { send(200, myCases(store, auth.user)); return; }
      const caseAction = pathname.match(/^\/api\/attendance-cases\/([a-f0-9-]+)\/(treatment|overpayment)$/);
      if (caseAction && req.method === 'POST') { const body = await readBody(req); send(200, caseAction[2] === 'treatment' ? setTreatment(store, auth.user, caseAction[1], body) : decideOverpayment(store, auth.user, caseAction[1], body)); return; }
      if (await handleComplianceRoutes({ req, res, pathname, url, auth, store, send, readBody })) return;
      if (await handleHrRoutes({ req, res, pathname, url, auth, store, send, readBody })) return;
      if (pathname.startsWith('/api/me/')) {
        permit(auth.user, ['employee']);
        if (pathname === '/api/me/dashboard' && req.method === 'GET') { send(200, { ...employeeDashboard(store, auth.user), network: networkStatus(store, visitorIp) }); return; }
        if (pathname === '/api/me/locate' && req.method === 'POST') { checkLimit(store, `locate:${auth.user.id}`, 30); send(200, await locateAddress(store, auth.user, await readBody(req))); return; }
        if (pathname === '/api/me/attendance-requests' && req.method === 'GET') { send(200, ownAttendanceRequests(store, auth.user)); return; }
        if (pathname === '/api/me/attendance-requests' && req.method === 'POST') { checkLimit(store, `ar:${auth.user.id}`, 20); send(201, submitAttendanceRequest(store, auth.user, await readBody(req))); return; }
        const ownRequest = pathname.match(/^\/api\/me\/attendance-requests\/([a-f0-9-]+)\/(cancel|reply)$/);
        if (ownRequest && req.method === 'POST') { send(200, ownRequest[2] === 'cancel' ? cancelAttendanceRequest(store, auth.user, ownRequest[1]) : replyAttendanceRequest(store, auth.user, ownRequest[1], await readBody(req))); return; }
        if (pathname === '/api/me/attendance-summary' && req.method === 'GET') { send(200, myAttendanceSummary(store, auth.user, url.searchParams.get('month') || '')); return; }
        if (pathname === '/api/me/employment' && req.method === 'GET') { send(200, myEmployment(store, auth.user)); return; }
        if (pathname === '/api/me/benefits' && req.method === 'GET') { send(200, myBenefits(store, auth.user)); return; }
        const myProof = pathname.match(/^\/api\/me\/benefits\/files\/([a-f0-9-]+)$/);
        if (myProof && req.method === 'GET') { const f = proofFile(store, auth.user, myProof[1]); res.writeHead(200, { 'Content-Type': f.mime, 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'X-Content-Type-Options': 'nosniff' }); res.end(f.content); return; }
        if (pathname === '/api/me/history' && req.method === 'GET') { send(200, earlierHistory(store, auth.user, url.searchParams.get('before') || '')); return; }
        if (pathname === '/api/me/clock' && req.method === 'POST') { checkLimit(store, `clock:${auth.user.id}`); const event = punch(store, auth.user, await readBody(req), new Date(), { ip: visitorIp, userAgent: req.headers['user-agent'] || '' }); send(200, event); if (event.latitude !== null && !event.address && !event.onOfficeNetwork && !event.inOfficeArea) locationAddress(store, auth.user, event.id).catch(() => {}); return; }
        if (pathname === '/api/me/leaves' && req.method === 'POST') { send(201, applyLeave(store, auth.user, await readBody(req))); return; }
        const cancellation = pathname.match(/^\/api\/me\/leaves\/([a-zA-Z0-9_-]+)\/cancel$/);
        if (cancellation && req.method === 'POST') { send(200, cancelLeave(store, auth.user, cancellation[1])); return; }
        const proofUpload = pathname.match(/^\/api\/me\/leaves\/([a-zA-Z0-9_-]+)\/proof$/);
        if (proofUpload && req.method === 'POST') { send(200, attachLeaveProof(store, auth.user, proofUpload[1], await readBody(req))); return; }
        if (pathname === '/api/me/explanations' && req.method === 'POST') { send(201, submitExplanation(store, auth.user, await readBody(req))); return; }
        const explanationReply = pathname.match(/^\/api\/me\/explanations\/([a-f0-9-]+)\/reply$/);
        if (explanationReply && req.method === 'POST') { send(200, replyExplanation(store, auth.user, explanationReply[1], await readBody(req))); return; }
        if (pathname === '/api/me/documents' && req.method === 'POST') { checkLimit(store, `upload:${auth.user.id}`); send(201, uploadDocument(store, auth.user, auth.user.employeeId, await readBody(req, 7100000))); return; }
        const document = pathname.match(/^\/api\/me\/documents\/([a-f0-9-]+)\/content$/);
        if (document && req.method === 'GET') { const doc = getDocument(store, auth.user, document[1]); res.writeHead(200, { 'Content-Type': doc.mime, 'Content-Disposition': `attachment; filename="supporting-document"; filename*=UTF-8''${encodeURIComponent(doc.name)}` }); res.end(Buffer.from(doc.content)); return; }
        const payslip = pathname.match(/^\/api\/me\/payslips\/([a-f0-9-]+)(\.pdf)?$/);
        if (payslip && req.method === 'GET') {
          const data = ownPayslip(store, auth.user, payslip[1]);
          if (payslip[2]) { store.log(auth.user, 'download-payslip', 'payslip', data.id, null, { employeeId: auth.user.employeeId }); res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `${url.searchParams.get('view') ? 'inline' : 'attachment'}; filename="payslip-${data.start}-${data.end}.pdf"` }); res.end(payslipPdf(data)); return; }
          send(200, data); return;
        }
        throw new AppError('Not found.', 404);
      }
      // Reports: each report checks the role itself; employees can only reach their own "my-" reports.
      if (pathname === '/api/reports' && req.method === 'GET') { send(200, availableReports(auth.user)); return; }
      const reportFile = pathname.match(/^\/api\/reports\/([a-z0-9-]+)\.(xlsx|pdf)$/);
      if (reportFile && req.method === 'GET') {
        const file = buildReport(store, auth.user, reportFile[1], reportFile[2], Object.fromEntries(url.searchParams));
        res.writeHead(200, { 'Content-Type': file.type, 'Content-Disposition': `${url.searchParams.get('view') && file.type === 'application/pdf' ? 'inline' : 'attachment'}; filename="${file.filename}"` });
        res.end(file.body); return;
      }
      if (pathname === '/api/audit' && req.method === 'GET' && auth.user.role === 'maker') { send(200, visibleAudit(store, auth.user)); return; }
      // Messages between users (one-to-one) and display names: open to every signed-in user, employees included.
      if (pathname === '/api/messages' && req.method === 'GET') { send(200, messageContacts(store, auth.user)); return; }
      if (pathname === '/api/messages/unread' && req.method === 'GET') { send(200, unreadMessages(store, auth.user)); return; }
      const chat = pathname.match(/^\/api\/messages\/([a-f0-9-]{36}|everyone)$/);
      if (chat && req.method === 'GET') { send(200, conversation(store, auth.user, chat[1])); return; }
      if (chat && req.method === 'POST') { send(201, sendMessage(store, auth.user, chat[1], await readBody(req))); return; }
      if (pathname === '/api/staff-names' && req.method === 'GET') { send(200, staffNames(store, { staffOnly: auth.user.role === 'employee' })); return; }
      // Fail closed: employee sessions can never reach staff records, audits, exports or account management.
      if (!LEGACY_WORKSPACE.includes(auth.user.role)) throw new AppError('This area is restricted to authorized staff.', 403);
      // One leave request as a formal leave application PDF (Leave Management: click the employee's name).
      const leavePdf = pathname.match(/^\/api\/leaves\/([a-f0-9-]+)\.pdf$/);
      if (leavePdf && req.method === 'GET') {
        const s = store.read(), leave = s.leaves.find(l => l.id === leavePdf[1]);
        if (!leave) throw new AppError('Leave request not found.', 404);
        const employee = s.employees.find(e => e.id === leave.employeeId), type = s.leaveTypes.find(t => t.id === leave.typeId);
        let available = '';
        try { const b = employee && type && leaveBalance(s, employee, type, leave.startDate); if (b) available = b.perOccasion ? 'Per occasion' : `${b.available} day${b.available === 1 ? '' : 's'}`; } catch { /* not every leave type keeps a balance */ }
        store.log(auth.user, 'export', 'leaves', leave.id, null, { format: 'pdf' });
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="leave-${leave.employeeId}-${leave.startDate}.pdf"` });
        res.end(renderLeavePdf(leave, { employee, typeName: type?.name || '', designation: designationOf(store, leave.employeeId), available, decidedBy: leave.decidedBy ? fullNameOf(store, leave.decidedBy) : '', ...(c => ({ verified: { name: c.leaveVerifiedName, title: c.leaveVerifiedTitle }, approved: { name: c.leaveApprovedName, title: c.leaveApprovedTitle } }))(readSettings(store).company) })); return;
      }
      if (pathname === '/api/live' && req.method === 'GET') { send(200, liveDashboard(store, auth.user)); return; }
      if (pathname === '/api/live/correct' && req.method === 'POST') { send(200, correctClock(store, auth.user, await readBody(req))); return; }
      const explanationReview = pathname.match(/^\/api\/explanations\/([a-f0-9-]+)\/review$/);
      if (explanationReview && req.method === 'POST') { send(200, reviewExplanation(store, auth.user, explanationReview[1], await readBody(req))); return; }
      const explanationReturn = pathname.match(/^\/api\/explanations\/([a-f0-9-]+)\/return$/);
      if (explanationReturn && req.method === 'POST') { send(200, returnExplanation(store, auth.user, explanationReturn[1], await readBody(req))); return; }
      if (pathname === '/api/overtime-requests' && req.method === 'GET') { send(200, overtimeQueue(store, auth.user)); return; }
      if (pathname === '/api/overtime-requests' && req.method === 'POST') { send(201, fileOvertime(store, auth.user, await readBody(req))); return; }
      const otDecision = pathname.match(/^\/api\/overtime-requests\/([a-f0-9-]+)\/decision$/);
      if (otDecision && req.method === 'POST') { send(200, decideOvertime(store, auth.user, otDecision[1], await readBody(req))); return; }
      if (pathname === '/api/benefits' && req.method === 'GET') { send(200, benefitsOverview(store, auth.user, url.searchParams.get('month') || '')); return; }
      const benefitEmployee = pathname.match(/^\/api\/benefits\/employees\/([^/]+)$/);
      if (benefitEmployee && req.method === 'GET') { send(200, employeeBenefits(store, auth.user, decodeURIComponent(benefitEmployee[1]))); return; }
      if (pathname === '/api/benefits/remittances' && req.method === 'POST') { send(200, recordRemittance(store, auth.user, await readBody(req, 7100000))); return; }
      if (pathname === '/api/benefits/hmo' && req.method === 'POST') { send(200, saveHmo(store, auth.user, await readBody(req))); return; }
      if (pathname === '/api/benefits/allowances' && req.method === 'POST') { send(200, saveAllowance(store, auth.user, await readBody(req))); return; }
      const allowancePay = pathname.match(/^\/api\/benefits\/allowances\/([a-f0-9-]+)\/payments$/);
      if (allowancePay && req.method === 'POST') { send(200, recordAllowancePayment(store, auth.user, allowancePay[1], await readBody(req))); return; }
      const benefitProof = pathname.match(/^\/api\/benefits\/files\/([a-f0-9-]+)$/);
      if (benefitProof && req.method === 'GET') { const f = proofFile(store, auth.user, benefitProof[1]); res.writeHead(200, { 'Content-Type': f.mime, 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'X-Content-Type-Options': 'nosniff' }); res.end(f.content); return; }
      if (pathname === '/api/contributions/confirm' && req.method === 'POST') { send(200, confirmContributionMonth(store, auth.user, await readBody(req))); return; }
      if (pathname === '/api/contributions/reopen' && req.method === 'POST') { send(200, reopenContributionMonth(store, auth.user, await readBody(req))); return; }
      if (pathname === '/api/contributions/month-edit' && req.method === 'POST') { send(200, saveMonthEdit(store, auth.user, await readBody(req))); return; }
      if (pathname === '/api/contributions/employees' && req.method === 'POST') { send(200, addContributionEmployee(store, auth.user, await readBody(req))); return; }
      if (pathname === '/api/contributions' && req.method === 'GET') { send(200, contributionOverview(store, auth.user, url.searchParams.get('month') || '', readSettings(store).company.egovFee ?? 15)); return; }
      if (pathname === '/api/thirteenth' && req.method === 'GET') {
        const year = url.searchParams.get('year') || '', overview = thirteenthOverview(store, auth.user, year), staff = ['admin', 'payroll', 'hr'].includes(auth.user.role);
        send(200, { ...overview, payslips: staff ? thirteenthPayslips(store, auth.user, year) : [], adjustments: staff ? thirteenthAdjustments(store, auth.user, year) : [], canPayslip: staff, canFinalize: ['admin', 'payroll'].includes(auth.user.role), canApprove: auth.user.role === 'admin' }); return;
      }
      // Separate 13th month payslip: draft (live from the saved records) and finalized (frozen snapshot) PDFs.
      const pdfOut = (pdf, name, download) => { res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${name.replace(/[^A-Za-z0-9._-]+/g, '-')}"` }); res.end(pdf); };
      if (pathname === '/api/thirteenth/payslip' && req.method === 'GET') { send(200, thirteenthStatement(store, auth.user, url.searchParams.get('employeeId') || '', url.searchParams.get('year'))); return; }
      if (pathname === '/api/thirteenth/payslip.pdf' && req.method === 'GET') {
        const draft = thirteenthStatement(store, auth.user, url.searchParams.get('employeeId') || '', url.searchParams.get('year'));
        store.log(auth.user, 'export', 'thirteenth-payslip', `${draft.employeeId}:${draft.year}`, null, { format: 'pdf', draft: true });
        pdfOut(renderThirteenthPdf(draft, { preparedBy: fullNameOf(store, auth.user.username) }), `DRAFT-13th-month-${draft.year}-${draft.employeeId}.pdf`, url.searchParams.get('download')); return;
      }
      if (pathname === '/api/thirteenth/payslips' && req.method === 'POST') { send(201, finalizeThirteenthPayslip(store, auth.user, await readBody(req))); return; }
      const slip13 = pathname.match(/^\/api\/thirteenth\/payslips\/([a-f0-9-]+)(\.pdf|\/void)$/);
      if (slip13 && slip13[2] === '.pdf' && req.method === 'GET') {
        const slip = thirteenthPayslip(store, auth.user, slip13[1]);
        store.log(auth.user, 'export', 'thirteenth-payslip', slip.id, null, { format: 'pdf' });
        pdfOut(renderThirteenthPdf(slip, { preparedBy: fullNameOf(store, slip.finalizedBy) }), `13th-month-${slip.year}-${slip.employeeId}${slip.status === 'void' ? '-CANCELLED' : ''}.pdf`, url.searchParams.get('download')); return;
      }
      if (slip13 && slip13[2] === '/void' && req.method === 'POST') { send(200, voidThirteenthPayslip(store, auth.user, slip13[1], await readBody(req))); return; }
      if (pathname === '/api/thirteenth/adjustments' && req.method === 'POST') { send(201, addThirteenthAdjustment(store, auth.user, await readBody(req))); return; }
      const adj13 = pathname.match(/^\/api\/thirteenth\/adjustments\/([a-f0-9-]+)\/review$/);
      if (adj13 && req.method === 'POST') { send(200, reviewThirteenthAdjustment(store, auth.user, adj13[1], await readBody(req))); return; }
      if (pathname === '/api/holidays/year' && req.method === 'POST') { const b = await readBody(req); send(200, ensureHolidayYear(store, auth.user, b?.year)); return; }
      if (pathname === '/api/holidays/add-year' && req.method === 'POST') { send(200, addNextHolidayYear(store, auth.user)); return; }
      if (pathname === '/api/thirteenth/years' && req.method === 'POST') { send(200, addThirteenthYear(store, auth.user)); return; }
      if (pathname === '/api/thirteenth/prior' && req.method === 'POST') { send(200, savePriorEarnings(store, auth.user, await readBody(req))); return; }
      if (pathname === '/api/thirteenth/overrides' && req.method === 'POST') { send(200, saveThirteenthOverrides(store, auth.user, await readBody(req))); return; }
      if (pathname === '/api/final-pay' && req.method === 'GET') { send(200, finalPayOverview(store, auth.user)); return; }
      const finalPdf = pathname.match(/^\/api\/final-pay\/([a-f0-9-]+)\.pdf$/);
      if (finalPdf && req.method === 'GET') {
        const record = finalPayRecord(store, auth.user, finalPdf[1]), employee = store.read().employees.find(x => x.id === record.employeeId);
        store.log(auth.user, 'export', 'final-pay', record.id, null, { format: 'pdf' });
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="final-pay-${record.employeeId}-${record.separationDate}.pdf"` });
        res.end(renderFinalPayPdf(record, { designation: designationOf(store, record.employeeId), startDate: employee?.startDate || '', preparedBy: fullNameOf(store, record.computedBy) })); return;
      }
      const fpRelease = pathname.match(/^\/api\/final-pay\/([a-f0-9-]+)\/release$/);
      const fpApprove = pathname.match(/^\/api\/final-pay\/([a-f0-9-]+)\/approve$/);
      if (fpApprove && req.method === 'POST') { send(200, approveFinalPay(store, auth.user, fpApprove[1], await readBody(req))); return; }
      if (fpRelease && req.method === 'POST') { send(200, setFinalPayRelease(store, auth.user, fpRelease[1], await readBody(req))); return; }
      if (pathname === '/api/final-pay/compute' && req.method === 'POST') { send(200, computeFinalPay(store, auth.user, await readBody(req))); return; }
      if (pathname === '/api/loans/dashboard' && req.method === 'GET') { send(200, loanDashboard(store, auth.user)); return; }
      // Printable loan application form (HR: any; employee: own).
      const loanPdf = pathname.match(/^\/api\/loan-applications\/([a-f0-9-]+)\.pdf$/);
      if (loanPdf && req.method === 'GET') {
        const { application, employee, loan } = loanApplicationRecord(store, auth.user, loanPdf[1]), c = readSettings(store).company;
        store.log(auth.user, 'export', 'loan-applications', application.id, null, { format: 'pdf' });
        const name = `loan-application-${application.employeeId}-${String(application.appliedAt || '').slice(0, 10)}.pdf`;
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `${new URL(req.url, 'http://x').searchParams.has('download') ? 'attachment' : 'inline'}; filename="${name}"` });
        res.end(renderLoanApplicationPdf(application, { employee, loan, designation: designationOf(store, application.employeeId), decidedBy: application.decidedBy ? fullNameOf(store, application.decidedBy) : '', company: c.name || 'GDS CAPITAL INC.', verified: { name: c.leaveVerifiedName, title: c.leaveVerifiedTitle }, approved: { name: c.leaveApprovedName, title: c.leaveApprovedTitle } })); return;
      }
      const loanDecision = pathname.match(/^\/api\/loan-applications\/([a-f0-9-]+)\/decision$/);
      const payConfirm = pathname.match(/^\/api\/(runs|loans)\/([a-zA-Z0-9_-]+)\/confirm$/);
      if (payConfirm && req.method === 'POST') { const body = await readBody(req); send(200, payConfirm[1] === 'runs' ? confirmRunPayment(store, auth.user, payConfirm[2], body) : confirmLoanPayment(store, auth.user, payConfirm[2], body)); return; }
      const loanRelease = pathname.match(/^\/api\/loans\/([a-zA-Z0-9_-]+)\/release$/);
      if (loanRelease && req.method === 'POST') { send(200, releaseLoan(store, auth.user, loanRelease[1], await readBody(req))); return; }
      if (loanDecision && req.method === 'POST') { send(200, decideLoanApplication(store, auth.user, loanDecision[1], await readBody(req))); return; }
      if (pathname === '/api/office-networks/suggestions' && req.method === 'GET') { send(200, suggestedOfficeAddresses(store, auth.user)); return; }
      { const m = pathname.match(/^\/api\/clock\/([A-Za-z0-9-]+)\/resolve-flag$/); if (m && req.method === 'POST') { send(200, resolveClockFlag(store, auth.user, m[1], await readBody(req))); return; } }
      if (pathname === '/api/office-networks' && req.method === 'GET') { permit(auth.user, ['admin', 'hr']); send(200, { networks: officeNetworks(store), current: visitorIp.replace(/^::ffff:/, '') }); return; }
      if (pathname === '/api/office-networks' && req.method === 'POST') { send(200, changeOfficeNetworks(store, auth.user, await readBody(req), visitorIp)); return; }
      const loanSkips = pathname.match(/^\/api\/loans\/([A-Za-z0-9_-]+)\/skips$/);
      if (loanSkips && req.method === 'POST') { send(200, setLoanSkips(store, auth.user, loanSkips[1], await readBody(req))); return; }
      const loanSchedule = pathname.match(/^\/api\/loans\/([A-Za-z0-9_-]+)\/schedule$/);
      if (loanSchedule && req.method === 'POST') { send(200, setLoanSchedule(store, auth.user, loanSchedule[1], await readBody(req))); return; }
      const releaseRun = pathname.match(/^\/api\/runs\/([a-f0-9-]+)\/release$/);
      if (releaseRun && req.method === 'POST') { send(200, releasePayslips(store, auth.user, releaseRun[1], await readBody(req))); return; }
      const withheldRun = pathname.match(/^\/api\/runs\/([a-f0-9-]+)\/withheld$/);
      if (withheldRun && req.method === 'POST') { send(200, withholdFromRelease(store, auth.user, withheldRun[1], await readBody(req))); return; }
      const reverseRun = pathname.match(/^\/api\/runs\/([a-f0-9-]+)\/reverse$/);
      if (reverseRun && req.method === 'POST') { send(200, reversePayroll(store, auth.user, reverseRun[1], await readBody(req))); return; }
      if (pathname === '/api/backups/status' && req.method === 'GET') { permit(auth.user, ['admin']); send(200, backupStatus(store)); return; }
      if (pathname === '/api/approvals/summary' && req.method === 'GET') { permit(auth.user, ['admin', 'hr', 'hr_staff', 'maker', 'dept_manager']); send(200, myDecisions(store, auth.user)); return; }
      if (pathname === '/api/approvals/inbox' && req.method === 'GET') { permit(auth.user, ['admin', 'hr', 'hr_staff', 'maker', 'dept_manager']); send(200, approvalInbox(store, auth.user)); return; }
      const leaveDecision = pathname.match(/^\/api\/leaves\/([a-zA-Z0-9_-]+)\/decision$/);
      if (leaveDecision && req.method === 'POST') { send(200, reviewLeave(store, auth.user, leaveDecision[1], await readBody(req))); return; }
      if (pathname === '/api/explanations' && req.method === 'GET') { send(200, explanationsOverview(store, auth.user)); return; }
      if (pathname === '/api/attendance-requests' && req.method === 'GET') { send(200, attendanceRequestsOverview(store, auth.user)); return; }
      const requestAction = pathname.match(/^\/api\/attendance-requests\/([a-f0-9-]+)\/(review|info|remark|reject|approve)$/);
      if (requestAction && req.method === 'POST') {
        const [, rid, action] = requestAction, body = action === 'review' ? {} : await readBody(req);
        send(200, { review: () => startReview(store, auth.user, rid), info: () => requestInformation(store, auth.user, rid, body), remark: () => addRemark(store, auth.user, rid, body), reject: () => rejectAttendanceRequest(store, auth.user, rid, body), approve: () => { const done = approveAttendanceRequest(store, auth.user, rid, body); try { refreshCases(store); } catch (error) { console.error('attendance cases:', error.message); } return done; } }[action]());
        return;
      }
      if (pathname === '/api/clock-events' && req.method === 'GET') { send(200, employeeClockEvents(store, auth.user, url.searchParams.get('employeeId') || '', url.searchParams.get('month') || '')); return; }
      const proofReview = pathname.match(/^\/api\/leaves\/([a-zA-Z0-9_-]+)\/proof-review$/);
      if (proofReview && req.method === 'POST') { send(200, reviewLeaveProof(store, auth.user, proofReview[1], await readBody(req))); return; }
      const proofRequest = pathname.match(/^\/api\/leaves\/([a-zA-Z0-9_-]+)\/request-proof$/);
      if (proofRequest && req.method === 'POST') { send(200, requestLeaveProof(store, auth.user, proofRequest[1], await readBody(req))); return; }
      const userAction = pathname.match(/^\/api\/users\/([a-f0-9-]+)\/(reset|access|email|delete|scope|name)$/);
      if (userAction && req.method === 'POST') {
        permit(auth.user, ['admin']); const body = await readBody(req);
        if (userAction[2] === 'reset') { const v = z.object({ resetMfa: z.boolean().default(false) }).strict().parse(body); const r = issuePasswordReset(store, auth.user, userAction[1], v.resetMfa, { mailer: activeMailer(store, mailer), origin }); const emailed = await r.delivery; send(200, { token: r.token, expires: r.expires, message: r.message, sentTo: emailed ? r.sentTo : null, emailFailed: !!r.sentTo && !emailed }); }
        else if (userAction[2] === 'delete') { const v = z.object({ confirm: z.string().max(80) }).strict().parse(body); send(200, deleteUser(store, auth.user, userAction[1], v.confirm)); }
        else if (userAction[2] === 'name') { const v = z.object({ name: z.string().max(200) }).strict().parse(body); send(200, setDisplayName(store, auth.user, userAction[1], v.name)); }
        else if (userAction[2] === 'scope') { const companies = [...new Set([...readSettings(store).departments, ...store.read().employees.map(e => e.department).filter(Boolean)])]; send(200, setAccountScope(store, auth.user, userAction[1], body, companies)); }
        else if (userAction[2] === 'email') { const v = z.object({ email: z.string().max(254) }).strict().parse(body); send(200, setUserEmail(store, auth.user, userAction[1], v.email)); }
        else { const v = z.object({ disabled: z.boolean() }).strict().parse(body); setDisabled(store, auth.user, userAction[1], v.disabled); send(200, { ok: true }); } return;
      }
      const contributionCalc = pathname.match(/^\/api\/employees\/([^/]+)\/contributions\/calculate$/);
      if (contributionCalc && req.method === 'POST') { send(200, calculateContributions(store, auth.user, decodeURIComponent(contributionCalc[1]), await readBody(req))); return; }
      const contributionRoute = pathname.match(/^\/api\/employees\/([^/]+)\/contributions$/);
      if (contributionRoute) {
        const id = decodeURIComponent(contributionRoute[1]);
        if (req.method === 'GET') { send(200, contributionReview(store, auth.user, id)); return; }
        if (req.method === 'POST') { send(201, submitContributionChange(store, auth.user, id, await readBody(req))); return; }
      }
      const contributionDecision = pathname.match(/^\/api\/contribution-changes\/([a-f0-9-]+)\/review$/);
      if (contributionDecision && req.method === 'POST') { send(200, reviewContributionChange(store, auth.user, contributionDecision[1], await readBody(req))); return; }
      const manualInput = pathname.match(/^\/api\/payroll\/inputs\/([^/]+)$/);
      if (manualInput && req.method === 'POST') { send(200, savePayrollInput(store, auth.user, decodeURIComponent(manualInput[1]), await readBody(req))); return; }
      if (manualInput && req.method === 'DELETE') { send(200, deletePayrollInput(store, auth.user, decodeURIComponent(manualInput[1]), url.searchParams.get('start') || '', url.searchParams.get('end') || '')); return; }
      const attendanceImport = pathname.match(/^\/api\/attendance-import\/(inspect|preview|commit)$/);
      if (attendanceImport && req.method === 'POST') {
        const body = await readBody(req, 7100000), step = attendanceImport[1];
        send(200, step === 'inspect' ? inspectImport(store, auth.user, body) : step === 'preview' ? previewImport(store, auth.user, body) : commitImport(store, auth.user, body)); return;
      }
      if (pathname === '/api/recovery/requests' && req.method === 'GET') { permit(auth.user, ['admin']); send(200, store.db.prepare('SELECT r.id,r.user_id AS userId,r.created_at AS createdAt,u.username,u.employee_id AS employeeId FROM recovery_requests r JOIN users u ON u.id=r.user_id WHERE resolved=0 ORDER BY r.created_at DESC').all()); return; }
      if (pathname === '/api/state' && req.method === 'GET') {
        const state = store.read();
        // Posted source snapshots are loaded only on demand, not on every navigation.
        state.runs = state.runs.map(run => { const copy = { ...run }; delete copy.sources; return copy; });
        const asOf = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
        const balances = state.employees.flatMap(e => state.leaveTypes.map(t => ({ employeeId: e.id, typeId: t.id, ...leaveBalance(state, e, t, asOf) })));
        state.anniversaries = state.employees.map(e => ({ employeeId: e.id, name: e.name, ...derivedInformation(e, {}, asOf) })).filter(e => e.nextAnniversary && (Date.parse(e.nextAnniversary) - Date.parse(asOf)) / 86400000 <= 60);
        send(200, { state, balances, asOf }); return;
      }
      if (pathname === '/api/audit' && req.method === 'GET') { send(200, visibleAudit(store, auth.user)); return; }
      const profileRoute = pathname.match(/^\/api\/employees\/([^/]+)\/(profile|profiles\/([a-z]+)|documents)$/);
      if (profileRoute) {
        const id = decodeURIComponent(profileRoute[1]);
        if (req.method === 'GET' && profileRoute[2] === 'profile') { send(200, getProfile(store, auth.user, id)); return; }
        if (req.method === 'POST' && profileRoute[3]) { send(200, saveProfile(store, auth.user, id, profileRoute[3], await readBody(req))); return; }
        if (req.method === 'POST' && profileRoute[2] === 'documents') { permit(auth.user, ['admin', 'hr']); send(201, uploadDocument(store, auth.user, id, await readBody(req, 7100000))); return; }
      }
      const documentRoute = pathname.match(/^\/api\/documents\/([a-f0-9-]+)(\/content)?$/);
      if (documentRoute) {
        if (req.method === 'GET' && documentRoute[2]) {
          const doc = getDocument(store, auth.user, documentRoute[1]);
          res.writeHead(200, { 'Content-Type': doc.mime, 'Content-Disposition': `${doc.type === 'Photo' ? 'inline' : 'attachment'}; filename="employee-document"; filename*=UTF-8''${encodeURIComponent(doc.name)}` }); res.end(Buffer.from(doc.content)); return;
        }
        if (req.method === 'POST' && !documentRoute[2]) { send(200, updateDocument(store, auth.user, documentRoute[1], await readBody(req))); return; }
      }
      if (pathname === '/api/users/employee-accounts' && req.method === 'POST') { permit(auth.user, ['admin']); const v = z.object({ password: z.string().max(200) }).strict().parse(await readBody(req)); send(200, await createEmployeeAccounts(store, auth.user, v.password)); return; }
      const signOutUser = pathname.match(/^\/api\/users\/([A-Za-z0-9-]+)\/sign-out$/);
      if (signOutUser && req.method === 'POST') { send(200, signOutEverywhere(store, auth.user, signOutUser[1])); return; }
      const resetUser = pathname.match(/^\/api\/users\/([A-Za-z0-9-]+)\/reset-devices$/);
      if (resetUser && req.method === 'POST') { send(200, resetDevices(store, auth.user, resetUser[1])); return; }
      if (pathname === '/api/users') {
        permit(auth.user, ['admin']);
        if (req.method === 'GET') { const people = new Map(store.read().employees.map(e => [e.id, e])); send(200, store.db.prepare('SELECT * FROM users ORDER BY username').all().map(u => ({ id: u.id, username: u.username, role: u.role, scope: scopeOf(u), signedIn: activeSessionUsers(store).has(u.id), employeeId: u.employee_id, name: people.get(u.employee_id)?.name || u.display_name || null, displayName: u.display_name || null, employeeNumber: people.get(u.employee_id) ? people.get(u.employee_id).employeeNumber || u.employee_id : null, disabled: u.disabled, mfaEnabled: u.mfa_secret ? 1 : 0, email: u.email || null, resetEmail: registeredEmail(store, u) }))); return; }
        if (req.method === 'POST') { send(201, { user: await addUser(store, await readBody(req), auth.user) }); return; }
      }
      if (pathname.startsWith('/api/records/')) {
        const kind = pathname.split('/')[3];
        if (!entityRoles[kind]) throw new AppError('Not found.', 404);
        permit(auth.user, entityRoles[kind]);
        if (req.method === 'POST') { send(200, saveRecord(store, auth.user, kind, await readBody(req))); return; }
        if (req.method === 'DELETE') { deleteRecord(store, auth.user, kind, url.searchParams.get('id')); send(200, { ok: true }); return; }
      }
      // Draft payslip for one employee's current (unposted) computation: same builder as the final payslip.
      if (pathname === '/api/payroll/payslip-preview' && req.method === 'POST') {
        permit(auth.user, ['admin', 'hr', 'payroll']);
        const p = previewSchema.parse(await readBody(req));
        if (p.employeeIds?.length !== 1) throw new AppError('Choose one employee to preview a payslip.');
        const run = preview(store, p.start, p.end, p.pay13th, p.employeeIds), row = run.rows[0];
        if (!row) throw new AppError('This employee is not included in payroll for that cutoff.', 404);
        store.log(auth.user, 'preview-payslip', 'payslip', 'preview', null, { employeeId: row.employeeId, start: p.start, end: p.end });
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="draft-payslip-${row.employeeId}-${p.start}-${p.end}.pdf"` });
        res.end(payslipPdf(payslipFromRow({ ...run, id: 'preview', status: 'preview' }, row, { designation: designationOf(store, row.employeeId), company: employeeCompany(store, row.employeeId) }), { draft: true })); return;
      }
      const staffSlip = pathname.match(/^\/api\/runs\/([a-f0-9-]+)\/payslips\/([A-Za-z0-9_-]+)\.pdf$/);
      if (staffSlip && req.method === 'GET') {
        const slip = staffPayslip(store, auth.user, staffSlip[1], staffSlip[2]);
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="payslip-${slip.employeeId}-${slip.start}-${slip.end}.pdf"` });
        res.end(payslipPdf(slip)); return;
      }
      if (pathname === '/api/payroll/preview' && req.method === 'POST') {
        const p = previewSchema.parse(await readBody(req)); send(200, preview(store, p.start, p.end, p.pay13th, p.employeeIds)); return;
      }
      if (pathname === '/api/salary-changes' && req.method === 'GET') { send(200, salaryHistory(store, auth.user, url.searchParams.get('employeeId') || '')); return; }
      if (pathname === '/api/salary-changes' && req.method === 'POST') { send(201, requestSalaryChange(store, auth.user, await readBody(req))); return; }
      { const m = pathname.match(/^\/api\/salary-changes\/([a-f0-9-]+)\/decision$/); if (m && req.method === 'POST') { send(200, decideSalaryChange(store, auth.user, m[1], await readBody(req))); return; } }
      if (pathname === '/api/movements' && req.method === 'GET') { send(200, listMovements(store, auth.user, url.searchParams.get('employeeId') || '')); return; }
      if (pathname === '/api/movements' && req.method === 'POST') { send(201, requestMovement(store, auth.user, await readBody(req))); return; }
      { const m = pathname.match(/^\/api\/movements\/([a-f0-9-]+)\/(decision|clearance)$/); if (m && req.method === 'POST') { const body = await readBody(req); send(200, m[2] === 'decision' ? decideMovement(store, auth.user, m[1], body) : clearItem(store, auth.user, m[1], body)); return; } }
      if (pathname === '/api/approval-matrix' && req.method === 'GET') { send(200, approvalMatrix(store, auth.user)); return; }
      if (pathname === '/api/users-roles' && req.method === 'GET') { send(200, usersAndRoles(store, auth.user)); return; }
      if (pathname === '/api/payroll/decisions' && req.method === 'POST') { send(200, recordPayrollDecision(store, auth.user, await readBody(req))); return; }
      if (pathname === '/api/payroll/post' && req.method === 'POST') {
        permit(auth.user, ['admin', 'hr']); send(200, postPayroll(store, auth.user, postSchema.parse(await readBody(req)))); return;
      }
      if (pathname.startsWith('/api/runs/') && req.method === 'GET') {
        const id = pathname.split('/')[3].replace(/\.(xlsx|pdf)$/, ''), run = store.read().runs.find(r => r.id === id);
        if (!run) throw new AppError('Payroll not found.', 404);
        if (pathname.endsWith('.xlsx')) {
          store.log(auth.user, 'export', 'runs', run.id, null, { format: 'xlsx' });
          res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="payroll-${run.start}-${run.end}.xlsx"` });
          res.end(payrollWorkbook({ ...run, postedBy: fullNameOf(store, run.postedBy) })); return;
        }
        if (pathname.endsWith('.pdf')) {
          store.log(auth.user, 'export', 'runs', run.id, null, { format: 'pdf' });
          res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `${url.searchParams.get('view') ? 'inline' : 'attachment'}; filename="payroll-${run.start}-${run.end}.pdf"` });   // ?view=1 opens it in the browser for printing
          res.end(payrollRunPdf({ ...run, postedBy: fullNameOf(store, run.postedBy) })); return;
        }
        send(200, run); return;
      }
      throw new AppError('Not found.', 404);
    } catch (error) {
      if (res.headersSent) { res.end(); return; }
      if (error instanceof z.ZodError) { send(400, { error: error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') }); return; }
      const status = error instanceof AppError ? error.status : 500;
      if (status === 500) console.error('HR request failed:', error.name, String(error.message || '').slice(0, 200), req.method, String(req.url || '').split('?')[0]);
      send(status, { error: status === 500 ? 'The request could not be completed. Check the server and try again.' : error.message });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const envFile = path.join(directory, '../.env');   // private settings such as SMTP; git-ignored
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const host = process.env.HR_HOST || '127.0.0.1', port = Number(process.env.HR_PORT || 3400);
  const origin = process.env.HR_ORIGIN || `http://127.0.0.1:${port}`;
  if (!['127.0.0.1', '::1', 'localhost'].includes(host) && !origin.startsWith('https://')) throw new Error('Remote hosting requires an HTTPS HR_ORIGIN and TLS reverse proxy.');
  const data = path.resolve(process.env.HR_DATA_DIR || path.join(directory, '../data'));
  await mkdir(data, { recursive: true });
  const store = new Store(path.join(data, 'hr.sqlite'));
  const migrated = runMigrations(store);
  if (Object.values(migrated).some(Boolean)) console.log(`One-time updates applied: ${JSON.stringify(migrated)} (see the audit trail).`);
  // Holiday calendar: this year and next year are filled in automatically (checked at start and twice a day).
  const holidayCheck = () => { try { const added = ensureHolidayYears(store); if (added.length) console.log(`Holidays added automatically for ${added.join(', ')}.`); } catch (error) { console.error('Automatic holiday calendar:', error.message); } };
  holidayCheck(); setInterval(holidayCheck, 12 * 3600000).unref();
  // Payslips: released and announced at 9:00 AM on the 8th and 22nd (checked every minute).
  const payslipCheck = () => { try { announceDuePayslips(store); } catch (error) { console.error('payslip release check failed:', error.message); } };
  payslipCheck(); setInterval(payslipCheck, 60000).unref();
  // Monthly tardiness memos: on or after the 5th (Philippine Time) for the previous month; checked every hour.
  const tardinessCheck = () => { try { const sent = runTardinessMemos(store); if (sent.length) console.log(`Monthly tardiness memos sent: ${sent.map(s => `${s.employeeId} (${s.occurrences})`).join(', ')}.`); } catch (error) { console.error('tardiness memo check failed:', error.message); } };
  tardinessCheck(); setInterval(tardinessCheck, 3600000).unref();
  // Attendance requests waiting for HR longer than 48 hours: one HR reminder per request per day; checked every hour.
  const requestCheck = () => { try { remindOverdueRequests(store); } catch (error) { console.error('attendance request reminder failed:', error.message); } try { refreshCases(store); } catch (error) { console.error('incomplete attendance check failed:', error.message); } try { endOfDayCheck(store); } catch (error) { console.error('end-of-day check failed:', error.message); } try { sendDailyReminders(store, new Date(), id => dpReminderLines(store, id)); } catch (error) { console.error('daily memo / notice reminder failed:', error.message); } try { applyDueSalaryChanges(store); } catch (error) { console.error('salary change apply failed:', error.message); } try { applyDueMovements(store); } catch (error) { console.error('movement apply failed:', error.message); } syncFeishuAttendance(store).then(sync => { if (sync.imported || sync.updated || sync.conflicts) console.log(`Feishu attendance: ${sync.imported || 0} imported, ${sync.updated || 0} updated, ${sync.conflicts || 0} to review.`); }).catch(error => console.error('Feishu attendance sync failed:', error.message)); syncFeishuLeave(store).then(sync => { if (sync.imported || sync.pending || sync.conflicts) console.log(`Feishu leave: ${sync.imported || 0} approved, ${sync.pending || 0} pending, ${sync.conflicts || 0} to review.`); }).catch(error => console.error('Feishu leave sync failed:', error.message)); };
  requestCheck(); setInterval(requestCheck, 3600000).unref();
  // Attendance reminders (5 minutes before the scheduled start / after the scheduled end, Philippine Time), every minute.
  const reminderCheck = () => runReminders(store, new Date(), { subject: origin }).catch(error => console.error('attendance reminder check failed:', error.message));
  setInterval(reminderCheck, 60000).unref();
  // Daily encrypted off-site backup to Cloudflare R2 (only once npm run backup:setup has saved the keys).
  startBackupSchedule(data);
  // Daily local backup with an immediate restore test, and an alert when the last good backup is too old (every 10 min).
  const localBackup = () => { try { const r = runLocalBackup(store, path.join(data, 'backups')); if (r) console.log(r.ok ? `Daily backup saved and restore-tested: ${r.file}` : `Daily backup failed: ${r.error || 'restore test failed'}`); checkBackupHealth(store); } catch (error) { console.error('local backup check failed:', error.message); } };
  localBackup(); setInterval(localBackup, 600000).unref();
  const setupToken = process.env.HR_SETUP_TOKEN || randomBytes(24).toString('hex');
  const mailer = mailerFromEnv();
  const app = createApp({ store, origin, setupToken, mailer });
  // Headers must arrive within 10 s (slow-header protection); the whole request, uploads included, within 2 minutes:
  // a 5 MB scan over a slow mobile or office upload through the tunnel can take well over 15 s (error 408).
  app.requestTimeout = 120000; app.headersTimeout = 10000;
  app.listen(port, host, () => {
    console.log(`GDS CAPITAL INC. HR is running at ${origin}`);
    console.log(mailer ? `Password reset emails are sent from ${mailer.from}.` : 'Password reset email is not configured (set HR_SMTP_* in .env); recovery goes to HR.');
    mailer?.verify?.().then(() => console.log('Mail server sign-in OK.'), error => {
      console.error(`Mail server sign-in failed: ${error.message}. Forgot password requests go to HR until HR_SMTP_* in .env is fixed.`);
      try { store.notify(null, `Password reset emails cannot be sent: ${error.message.replace(/\.$/, '')}. Fix HR_SMTP_USER / HR_SMTP_PASS in .env and restart; until then use Reset password → Copy link in Account & access.`); } catch { /* notice only */ }
    });
    if (!store.db.prepare('SELECT COUNT(*) AS n FROM users').get().n) console.log(`One-time setup code: ${setupToken}\nOpen the app to create your administrator account.`);
  });
  const close = () => { app.closeAllConnections(); app.close(() => { store.close(); process.exit(0); }); };
  process.on('SIGINT', close); process.on('SIGTERM', close);
}
