# Feishu setup for GDS TimeHub

TimeHub (https://hr.blkstone.site) can use Feishu for four separate jobs. Each one is **off** until an administrator turns it on under **Settings → Feishu**. Nothing here approves a request inside Feishu. The card or the sign-in page only opens TimeHub.

Do this in the Feishu tenant **feilong-consult.feishu.cn** (Feishu China, not Lark international). The person who does it needs permission to create custom apps and to publish them.

Secrets never go in the repository, in chat, or in a screenshot. Put them in the server environment file on the HR PC (`.env`, already git-ignored) or paste them once into Settings. Pasted secrets are encrypted only when `HR_SETTINGS_KEY` is set. TimeHub never shows a secret again.

## 1. Create the app

1. Open [Feishu Open Platform](https://open.feishu.cn/app) and sign in to the company tenant.
2. **Create Custom App** (企业自建应用). Do not create a store app.
3. Name: `GDS TimeHub`. Description: HR attendance, leave and payroll for GDS Capital Inc.
4. Add an icon if you want. Enable **Bot** capability (机器人) so TimeHub can send direct messages.

Copy from **Credentials & Basic Info**:

| Feishu shows | Put it in |
| --- | --- |
| App ID (`cli_…`) | `FEISHU_APP_ID` |
| App Secret | `FEISHU_APP_SECRET` |

If Feishu shows an **Encrypt Key** and a **Verification Token** under event subscriptions, copy them too (`FEISHU_ENCRYPT_KEY`, `FEISHU_VERIFICATION_TOKEN`). This version of TimeHub does **not** receive event callbacks. Leave the request URL empty. Do not subscribe to events. The keys are stored so a later version can use them.

## 2. Redirect URL (sign-in)

**Security Settings → Redirect URLs**, add exactly:

`https://hr.blkstone.site/api/login/feishu/callback`

No trailing slash. The same address is shown on the TimeHub Feishu settings page.

## 3. Permission scopes

**Permissions & Scopes → Add permission scopes.** Add these. User-identity scopes are for sign-in. App-identity scopes are for messages and attendance.

| Scope | Why |
| --- | --- |
| `contact:user.base:readonly` | Name and open_id at sign-in |
| `contact:user.email:readonly` | Email the person authorizes at sign-in |
| `contact:user.employee:readonly` | Verified company mailbox (`enterprise_email`) and employee number |
| `contact:user.id:readonly` | Turn a company email into a Feishu user ID for attendance |
| `im:message:send_as_bot` | Direct messages from the app bot |
| `attendance:task:readonly` | Read clock-in / clock-out results, and approved leave (the `user_approvals` query) |

The same `attendance:task:readonly` scope covers both the clock results and the leave sync. Then set **availability** (who can use the app) to the employees who will sign in or be synced.

Set **data permissions** (通讯录权限范围) to those same people. Attendance also needs a data range in **Feishu Attendance admin → app data permission**. Without it, sync fails with error 1220005.

## IP allowlist

Feishu rejects attendance, messages, and sign-in token calls from an address that is not on the app allowlist (error 99991672). Turn it on before relying on TimeHub.

1. In TimeHub, open **Settings → Feishu** and press **Look up this server’s address**. Also add every office Wi-Fi address listed there (the office has more than one public line).
2. In the Feishu developer console, open the **GDS TimeHub** app.
3. **Security Settings → IP allowlist** (安全设置 → IP 白名单).
4. Turn the allowlist **on**.
5. Add each address from step 1. Save.

You can pin the address instead of a live lookup by setting `FEISHU_SERVER_IP` (several addresses separated by commas) in `.env` and restarting TimeHub. If the office changes internet line, look the address up again and add the new one in Feishu. TimeHub cannot change this list inside Feishu; it only shows the addresses Feishu must allow.

## 4. Publish

**Version Management & Release → Create Version → Submit for release.** A tenant administrator must approve it. Permission or availability changes need a new version and approval before they work.

## 5. Group chat webhook (notifications)

In the HR group chat: **Settings → Bots → Add Bot → Custom Bot**.

1. Name it `TimeHub`.
2. Turn on **Signature verification** and copy the secret.
3. Copy the webhook address. It looks like `https://open.feishu.cn/open-apis/bot/v2/hook/…`.
4. If the bot requires a keyword, use `TimeHub` (the card title starts with that word).

| Feishu shows | Put it in |
| --- | --- |
| Webhook address | `FEISHU_WEBHOOK_URL` |
| Signature secret | `FEISHU_WEBHOOK_SECRET` |

The older **Settings → Feishu Alerts** switch still sends plain text to this webhook. **Settings → Feishu → Notifications** sends an interactive card instead, with a button back to TimeHub. Turn on only what you want. Direct messages also need the app from step 1 and a Feishu account on each employee (step 7).

## 6. Feishu Mail (system email)

TimeHub already sends password-reset mail through SMTP (`HR_SMTP_*`). Feishu Mail uses the same kind of connection.

1. In Feishu Mail, open the mailbox that should send HR mail (a shared HR mailbox is appropriate).
2. **Settings → Third-party email client** and create an **app password** (client-specific password). This is not the person’s Feishu login password.
3. Server: `smtp.feishu.cn`, port **465**, SSL.

| Value | Environment variable |
| --- | --- |
| `smtp.feishu.cn` | `FEISHU_SMTP_HOST` (this is the default) |
| `465` | `FEISHU_SMTP_PORT` (this is the default) |
| Full mailbox address | `FEISHU_SMTP_USER` |
| App password | `FEISHU_SMTP_PASS` |
| Same mailbox address | `FEISHU_MAIL_FROM` |

Turn on **System email through Feishu Mail** only after **Send test email** succeeds. If Feishu later refuses a message, TimeHub sends it with the existing `HR_SMTP_*` settings instead.

## 7. Map each employee

**Settings → Feishu → Employee Feishu accounts.** For each person, save one or more of:

- **Feishu email** — the company mailbox. Sign-in matches this only when Feishu says it is the verified company email. A personal address is not enough, so a stranger cannot attach themselves to an employee.
- **Feishu user ID** — Feishu Admin → Organization → member details → User ID. Attendance import uses this.
- **open_id** — starts with `ou_`. Direct messages use this. It is also filled in when that person links Feishu or signs in with a matching email.

One Feishu account maps to one employee. TimeHub does not create a login for someone who is not already an employee with an account.

## 8. Turn the parts on

All four are off by default.

| Switch | What starts happening |
| --- | --- |
| Notifications | Cards to the HR group for leave, overtime, attendance corrections, late explanations, memos, notices to explain, payroll and overdue items. The button opens TimeHub. |
| Direct messages | The same kinds of employee notices (memo, notice to explain, payroll, acknowledgement reminder, overdue item) go to the mapped person. |
| Sign in with Feishu | The sign-in page shows **Sign in with Feishu**. The company email must already be on exactly one TimeHub account. If that account has an authenticator, TimeHub still asks for the code. Administrator accounts cannot sign in with Feishu. Password sign-in is unchanged. |
| Attendance sync | About once an hour, and whenever you press **Sync attendance now**. New days are saved as Feishu, not approved. A day that is already approved, clocked in TimeHub, or corrected by a person is not changed. The difference is listed under **Attendance to review**. |
| Leave sync | About once an hour, and whenever you press **Sync leave now**. Leave that is **already approved** in Feishu Attendance is recorded in TimeHub as an approved leave, so the employee does not file it again. Each Feishu leave type is matched to a TimeHub leave type under **Leave types** (guessed by name; set it where the guess is wrong). A leave that cannot be matched or applied — unmapped type, the employee is not eligible, not enough credits, it overlaps an existing leave or a posted payroll — waits under **Leave to review** (Retry after you fix it, or Dismiss). A leave later withdrawn in Feishu is flagged there, never cancelled: an approved TimeHub leave is final. |
| Feishu Mail | Password-reset and other system mail goes out through Feishu, then falls back to `HR_SMTP_*`. |

Use **Test app connection**, **Test notification**, **Test attendance connection**, **Sync attendance now**, **Test leave connection**, **Sync leave now** and **Send test email** before relying on a switch.

## 9. Environment variables

Put these in the HR PC `.env`. Restart TimeHub after changing them. An environment variable wins over a value pasted in Settings.

```
HR_SETTINGS_KEY=            # 16+ random characters. Encrypts secrets pasted in Settings.
FEISHU_DOMAIN=feishu        # feishu (this tenant) or lark
FEISHU_APP_ID=
FEISHU_APP_SECRET=
FEISHU_ENCRYPT_KEY=         # optional; events are not subscribed in this version
FEISHU_VERIFICATION_TOKEN=  # optional; events are not subscribed in this version
FEISHU_WEBHOOK_URL=
FEISHU_WEBHOOK_SECRET=
FEISHU_SMTP_HOST=smtp.feishu.cn
FEISHU_SMTP_PORT=465
FEISHU_SMTP_USER=
FEISHU_SMTP_PASS=
FEISHU_MAIL_FROM=
```

Existing mail stays as it is:

```
HR_SMTP_HOST=
HR_SMTP_PORT=
HR_SMTP_USER=
HR_SMTP_PASS=
HR_MAIL_FROM=
```

## 10. What this version does not do

- Approve, reject or acknowledge inside Feishu. The card only links to TimeHub.
- Create a TimeHub account from a Feishu user.
- Let an administrator skip the TimeHub authenticator. Administrators keep password sign-in. Anyone else who already turned on the authenticator must still enter that code after Feishu.
- Subscribe to Feishu events. Attendance and leave are pulled on a schedule.
- Overwrite an approved attendance record, a TimeHub clock record, or a record a person corrected.
- Import leave that is still pending in Feishu, or cancel an approved TimeHub leave when Feishu withdraws it (it is flagged for HR instead). Only leave that is approved in Feishu is imported.
- Send mail through the Feishu Mail HTTP API. It uses SMTP, which matches the mail TimeHub already sends.
