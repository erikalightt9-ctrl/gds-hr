# Connect R2 - a small dialog to paste the Cloudflare R2 keys and save the off-site backup settings on this PC.
# Run it from the project folder:  npm run backup:connect   (or right-click -> Run with PowerShell)
# The keys are typed here only. They are passed to Node through environment variables (never the command line) and saved
# in data\backup-r2.json. Nothing is written to the screen or to any log. The endpoint and bucket already saved are kept.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$root   = Split-Path -Parent $PSScriptRoot
$script = Join-Path $PSScriptRoot 'backup-r2.mjs'

function New-Label($text, $x, $y) {
  $l = New-Object System.Windows.Forms.Label
  $l.Text = $text; $l.AutoSize = $true
  $l.Location = New-Object System.Drawing.Point($x, $y)
  $l.Font = New-Object System.Drawing.Font('Segoe UI', 9)
  return $l
}

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Connect R2 - paste your Cloudflare keys'
$form.ClientSize = New-Object System.Drawing.Size(560, 260)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.Font = New-Object System.Drawing.Font('Segoe UI', 9)

$form.Controls.Add((New-Label 'Access Key ID' 24 24))
$idBox = New-Object System.Windows.Forms.TextBox
$idBox.Location = New-Object System.Drawing.Point(24, 48)
$idBox.Size = New-Object System.Drawing.Size(512, 26)
$form.Controls.Add($idBox)

$form.Controls.Add((New-Label 'Secret Access Key' 24 92))
$secretBox = New-Object System.Windows.Forms.TextBox
$secretBox.Location = New-Object System.Drawing.Point(24, 116)
$secretBox.Size = New-Object System.Drawing.Size(512, 26)
$secretBox.UseSystemPasswordChar = $true
$form.Controls.Add($secretBox)

$status = New-Label '' 24 168
$status.MaximumSize = New-Object System.Drawing.Size(512, 60)
$status.ForeColor = [System.Drawing.Color]::DimGray
$form.Controls.Add($status)

$save = New-Object System.Windows.Forms.Button
$save.Text = 'Save'
$save.Size = New-Object System.Drawing.Size(110, 36)
$save.Location = New-Object System.Drawing.Point(426, 208)
$save.Anchor = 'Bottom','Right'
$form.Controls.Add($save)
$form.AcceptButton = $save

function Show-EncryptionKey($key, $isNew) {
  $dlg = New-Object System.Windows.Forms.Form
  $dlg.Text = 'Backup encryption key - save this now'
  $dlg.ClientSize = New-Object System.Drawing.Size(560, 220)
  $dlg.StartPosition = 'CenterParent'
  $dlg.FormBorderStyle = 'FixedDialog'; $dlg.MaximizeBox = $false; $dlg.MinimizeBox = $false
  $dlg.Font = New-Object System.Drawing.Font('Segoe UI', 9)
  $note = New-Object System.Windows.Forms.Label
  if ($isNew) {
    $note.Text = "This is your NEW backup encryption key. Save it now in a password manager or on paper kept OUTSIDE this PC. Without it the backups cannot be opened if this PC is lost or its disk fails. Do not paste it into any chat or email."
  } else {
    $note.Text = "This is your backup encryption key. Make sure a copy is saved OUTSIDE this PC (password manager or paper). Without it the backups cannot be opened if this PC is lost or its disk fails. Do not paste it into any chat or email."
  }
  $note.Location = New-Object System.Drawing.Point(20, 16)
  $note.Size = New-Object System.Drawing.Size(520, 72)
  $dlg.Controls.Add($note)
  $box = New-Object System.Windows.Forms.TextBox
  $box.Text = $key; $box.ReadOnly = $true
  $box.Location = New-Object System.Drawing.Point(20, 96)
  $box.Size = New-Object System.Drawing.Size(520, 26)
  $box.Font = New-Object System.Drawing.Font('Consolas', 10)
  $dlg.Controls.Add($box)
  $copy = New-Object System.Windows.Forms.Button
  $copy.Text = 'Copy'; $copy.Size = New-Object System.Drawing.Size(100, 32)
  $copy.Location = New-Object System.Drawing.Point(320, 150)
  $copy.Add_Click({ [System.Windows.Forms.Clipboard]::SetText($key); $copy.Text = 'Copied' })
  $dlg.Controls.Add($copy)
  $ok = New-Object System.Windows.Forms.Button
  $ok.Text = 'Done'; $ok.Size = New-Object System.Drawing.Size(100, 32)
  $ok.Location = New-Object System.Drawing.Point(440, 150)
  $ok.DialogResult = [System.Windows.Forms.DialogResult]::OK
  $dlg.Controls.Add($ok); $dlg.AcceptButton = $ok
  [void]$dlg.ShowDialog($form)
}

$save.Add_Click({
  $id = $idBox.Text.Trim()
  $secret = $secretBox.Text.Trim()
  if (-not $id -or -not $secret) {
    [System.Windows.Forms.MessageBox]::Show('Paste both the Access Key ID and the Secret Access Key.', 'Connect R2', 'OK', 'Warning') | Out-Null
    return
  }
  $save.Enabled = $false
  $status.ForeColor = [System.Drawing.Color]::DimGray
  $status.Text = 'Saving and testing the connection...'
  $form.Refresh()

  # Node prints an "SQLite is experimental" notice to stderr; PowerShell 5.1 would otherwise treat that as a fatal error.
  # Silence the notice and keep going on stderr, then read the exit code to tell success from failure.
  $errFile = [System.IO.Path]::GetTempFileName()
  $out = $null; $code = 1
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $env:NODE_NO_WARNINGS = '1'
    $env:R2_ACCESS_KEY_ID = $id
    $env:R2_SECRET_ACCESS_KEY = $secret
    $out = & node $script connect 2> $errFile
    $code = $LASTEXITCODE
  } catch {
    $code = 1
    Set-Content -Path $errFile -Value $_.Exception.Message
  } finally {
    Remove-Item Env:\R2_ACCESS_KEY_ID -ErrorAction SilentlyContinue
    Remove-Item Env:\R2_SECRET_ACCESS_KEY -ErrorAction SilentlyContinue
    Remove-Item Env:\NODE_NO_WARNINGS -ErrorAction SilentlyContinue
    $ErrorActionPreference = $prev
  }
  $err = (Get-Content $errFile -Raw -ErrorAction SilentlyContinue)
  Remove-Item $errFile -Force -ErrorAction SilentlyContinue

  $line = ($out | Where-Object { $_ -match '^\s*\{.*"ok"' } | Select-Object -Last 1)
  $info = $null
  if ($line) { try { $info = $line | ConvertFrom-Json } catch { } }

  if ($code -eq 0 -and $info -and $info.ok) {
    $secretBox.Clear()
    Show-EncryptionKey $info.encryptionKey ([bool]$info.newKey)
    $status.ForeColor = [System.Drawing.Color]::ForestGreen
    $status.Text = "Connected. A backup was uploaded to $($info.bucket) ($($info.megabytes) MB). The daily backup now runs on its own."
    [System.Windows.Forms.MessageBox]::Show('R2 off-site backup is connected. A backup uploaded successfully.', 'Connect R2', 'OK', 'Information') | Out-Null
  } else {
    $msg = if ($err -and $err.Trim()) { ($err -replace '(?m)^Error:\s*', '').Trim() } else { 'The keys could not be saved. Check the keys and try again.' }
    $status.ForeColor = [System.Drawing.Color]::Firebrick
    $status.Text = $msg
    [System.Windows.Forms.MessageBox]::Show($msg, 'Connect R2 - not connected', 'OK', 'Error') | Out-Null
  }
  $save.Enabled = $true
})

[void]$form.ShowDialog()
$form.Dispose()
