// =====================================================================
//  ZMultiplex PC – quản lý nhiều tài khoản Zalo PC trên một máy
//  Mỗi tài khoản phụ = 1 user Windows ẩn (zalo2, zalo3...) chạy Zalo PC riêng
// =====================================================================
const { app, BrowserWindow, ipcMain, shell, safeStorage, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

app.setName('ZMultiplex PC');
app.setPath('userData', path.join(app.getPath('appData'), 'ZMultiplex PC'));
app.setAppUserModelId('vn.ndcsemi.zmultiplex.pc');

let win = null;
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

// ---------------- Đường dẫn ----------------
const ICON = path.join(__dirname, 'assets', 'icon-small.png');
const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const ZROOT = path.join(LOCAL, 'Programs', 'Zalo');          // Zalo PC gốc của user hiện tại
const ZMAIN = path.join(ZROOT, 'Zalo.exe');
const SYS = process.env.SystemDrive || 'C:';
const BASE = path.join(SYS + '\\', 'ZMultiplexPC');            // thư mục dùng chung cho các user phụ
const APPDIR = path.join(BASE, 'Zalo');
const APPEXE = path.join(APPDIR, 'Zalo.exe');
const VERFILE = path.join(APPDIR, '.zmp-version');
const USERS_DIR = path.join(SYS + '\\', 'Users');
const HIDE_KEY = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon\\SpecialAccounts\\UserList';
const USER_RE = /^zalo\d{1,4}$/;                                 // chỉ đụng tới user do app tạo
const COLORS = ['#7c3aed', '#059669', '#ea580c', '#db2777', '#0891b2', '#ca8a04', '#4f46e5', '#dc2626'];

// ---------------- Lưu trữ tài khoản ----------------
const storeFile = () => path.join(app.getPath('userData'), 'accounts.json');
let accounts = [];
function loadStore() {
  try { accounts = JSON.parse(fs.readFileSync(storeFile(), 'utf8')) || []; } catch { accounts = []; }
  accounts = accounts.filter((a) => a && USER_RE.test(a.user));
}
function saveStore() {
  try {
    fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
    fs.writeFileSync(storeFile(), JSON.stringify(accounts, null, 2));
  } catch (e) { console.error('saveStore:', e); }
}
function enc(s) {
  if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(s).toString('base64');
  return 'raw:' + Buffer.from(s, 'utf8').toString('base64');
}
function dec(s) {
  try {
    if (s.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(s.slice(4), 'base64'));
    if (s.startsWith('raw:')) return Buffer.from(s.slice(4), 'base64').toString('utf8');
  } catch (e) { console.error('dec:', e); }
  return '';
}
function newPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (const b of crypto.randomBytes(10)) s += chars[b % chars.length];
  return 'Zm' + s + '7a';   // đủ chữ hoa, chữ thường, số; 14 ký tự (net user hỏi lại nếu > 14)
}
const byId = (id) => accounts.find((a) => a.id === id);

// ---------------- Chạy PowerShell (ẩn hoàn toàn) ----------------
const psq = (s) => "'" + String(s).replace(/'/g, "''") + "'";

function writeTemp(script) {
  const f = path.join(os.tmpdir(), 'zmp_' + crypto.randomBytes(8).toString('hex') + '.ps1');
  fs.writeFileSync(f, '\ufeff' + script, 'utf8');
  return f;
}

function runPS(script, env = {}, timeoutMs = 120000) {
  const file = writeTemp(script);
  return new Promise((resolve) => {
    const ps = spawn('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file],
      { windowsHide: true, env: { ...process.env, ...env } });
    let out = '', err = '';
    ps.stdout.on('data', (d) => { out += d; });
    ps.stderr.on('data', (d) => { err += d; });
    const timer = setTimeout(() => { try { ps.kill(); } catch {} }, timeoutMs);
    const done = (code) => {
      clearTimeout(timer);
      fs.rm(file, { force: true }, () => {});
      resolve({ code, out: out.trim(), err: err.trim() });
    };
    ps.on('close', done);
    ps.on('error', (e) => { err += String(e); done(-1); });
  });
}

// Chạy script với quyền Admin (Windows hiện hộp thoại hỏi quyền). Trả về mã thoát:
// 0 = thành công, 1223 = người dùng bấm "Không"
async function runAdmin(script) {
  const file = writeTemp(script);
  const r = await runPS(
    'try {\r\n' +
    `  $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -WindowStyle Hidden -Wait -PassThru ` +
    `-ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',${psq('"' + file + '"')}\r\n` +
    '  exit $p.ExitCode\r\n' +
    '} catch { exit 1223 }\r\n',
    {}, 15 * 60 * 1000);
  fs.rm(file, { force: true }, () => {});
  return r.code;
}

// ---------------- Script cần quyền Admin ----------------
function setupUsersScript(list, src, ver) {
  // list: [{user, pw}] – tạo mới hoặc đặt lại mật khẩu, ẩn khỏi màn hình đăng nhập
  const lines = list.map((x) => `  @{ u = ${psq(x.user)}; p = ${psq(x.pw)} }`).join(",\r\n");
  return `$ErrorActionPreference = 'Stop'
try {
  $key = ${psq(HIDE_KEY)}
  $app = ${psq(APPDIR)}
  $src = ${psq(src || '')}
  $users = @(
${lines}
  )
  foreach ($x in $users) {
    if (-not (Get-LocalUser -Name $x.u -ErrorAction SilentlyContinue)) {
      net user $x.u $x.p /add | Out-Null
      if ($LASTEXITCODE -ne 0) { exit 2 }
    } else {
      net user $x.u $x.p | Out-Null
    }
    Set-LocalUser -Name $x.u -PasswordNeverExpires $true
    if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
    New-ItemProperty -Path $key -Name $x.u -Value 0 -PropertyType DWord -Force | Out-Null
  }
  if ($src -and -not (Test-Path (Join-Path $app 'Zalo.exe'))) {
    New-Item -ItemType Directory -Path $app -Force | Out-Null
    Copy-Item -Path (Join-Path $src '*') -Destination $app -Recurse -Force
    Set-Content -Path (Join-Path $app '.zmp-version') -Value ${psq(ver || '')}
  }
  exit 0
} catch { exit 1 }
`;
}

function deleteUserScript(user) {
  return `try {
  $u = ${psq(user)}
  $key = ${psq(HIDE_KEY)}
  taskkill /F /FI "USERNAME eq $u" /IM Zalo.exe 2>$null | Out-Null
  Start-Sleep -Seconds 2
  net user $u /delete | Out-Null
  Get-CimInstance Win32_UserProfile |
    Where-Object { $_.LocalPath -like "*\\$u" -or $_.LocalPath -like "*\\$u.*" } |
    Remove-CimInstance -ErrorAction SilentlyContinue
  Remove-ItemProperty -Path $key -Name $u -ErrorAction SilentlyContinue
  exit 0
} catch { exit 1 }
`;
}

function updateScript(users, src, ver) {
  return `$ErrorActionPreference = 'Stop'
try {
  $app = ${psq(APPDIR)}
  $src = ${psq(src)}
  foreach ($u in @(${users.map(psq).join(', ')})) {
    taskkill /F /FI "USERNAME eq $u" /IM Zalo.exe 2>$null | Out-Null
  }
  Start-Sleep -Seconds 2
  New-Item -ItemType Directory -Path $app -Force | Out-Null
  Copy-Item -Path (Join-Path $src '*') -Destination $app -Recurse -Force
  Set-Content -Path (Join-Path $app '.zmp-version') -Value ${psq(ver)}
  exit 0
} catch { exit 1 }
`;
}

// ---------------- Thông tin Zalo ----------------
function zaloSource() {
  try {
    const dirs = fs.readdirSync(ZROOT, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^Zalo-\d+(\.\d+)*$/.test(d.name))
      .map((d) => d.name);
    if (!dirs.length) return null;
    const v = (n) => n.slice(5).split('.').map(Number);
    dirs.sort((a, b) => {
      const x = v(a), y = v(b);
      for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
      return 0;
    });
    const name = dirs[dirs.length - 1];
    return { dir: path.join(ZROOT, name), version: name.slice(5) };
  } catch { return null; }
}
function appVersion() {
  try { return fs.readFileSync(VERFILE, 'utf8').trim(); } catch { return fs.existsSync(APPEXE) ? '?' : null; }
}
// Có hồ sơ C:\Users\zaloN chưa? (liệt kê thư mục Users – không cần quyền vào bên trong)
function profileListed(user) {
  try {
    const u = user.toLowerCase();
    return fs.readdirSync(USERS_DIR).some((n) => { n = n.toLowerCase(); return n === u || n.startsWith(u + '.'); });
  } catch { return false; }
}

// ---------------- Theo dõi Zalo đang mở ----------------
// Theo dõi tiến trình Zalo được mở từ app + mọi tiến trình con của nó
// (Zalo có thể tự mở lại chính nó rồi thoát tiến trình đầu tiên)
const trackFile = () => path.join(app.getPath('userData'), 'running.json');
const tracked = new Map();      // user -> Map(pid -> thời điểm tạo)
const fresh = new Map();        // user -> [{ pid, t }] vừa mở, chờ lần quét kế tiếp
const runningState = {};        // user -> true/false

function loadTracked() {
  try {
    const o = JSON.parse(fs.readFileSync(trackFile(), 'utf8'));
    for (const [u, list] of Object.entries(o)) if (USER_RE.test(u)) tracked.set(u, new Map(list));
  } catch {}
}
function saveTracked() {
  try { fs.writeFileSync(trackFile(), JSON.stringify(Object.fromEntries([...tracked].map(([u, m]) => [u, [...m]])))); } catch {}
}
function addFresh(user, pid) {
  const list = (fresh.get(user) || []).filter((f) => Date.now() - f.t < 30000);
  list.push({ pid, t: Date.now() });
  fresh.set(user, list);
  runningState[user] = true;
}
const isRunning = (user) => !!runningState[user];

let polling = false;
async function pollRunning() {
  if (polling) return;
  polling = true;
  try {
    const r = await runPS(
      `Get-CimInstance Win32_Process -Filter "Name='Zalo.exe'" | ForEach-Object { '{0}|{1}|{2}' -f $_.ProcessId, $_.ParentProcessId, $_.CreationDate.ToString('o') }`,
      {}, 20000);
    if (r.code !== 0) return;
    const procs = r.out.split(/\r?\n/).map((l) => l.trim().split('|'))
      .filter((p) => p.length === 3)
      .map(([pid, ppid, c]) => ({ pid: Number(pid), ppid: Number(ppid), created: c }));

    for (const acc of accounts) {
      const u = acc.user;
      const m = new Map(tracked.get(u) || []);
      const recent = (fresh.get(u) || []).filter((f) => Date.now() - f.t < 30000);
      fresh.set(u, recent);
      recent.forEach((f) => { if (!m.has(f.pid)) m.set(f.pid, ''); });

      const live = new Map();
      for (const p of procs) {                 // tiến trình đã biết (đúng thời điểm tạo → không nhầm PID tái sử dụng)
        if (m.has(p.pid) && (!m.get(p.pid) || m.get(p.pid) === p.created)) live.set(p.pid, p.created);
      }
      const known = new Set(m.keys());
      let grew = true;
      while (grew) {                           // + tiến trình con / cháu của chúng
        grew = false;
        for (const p of procs) {
          if (!live.has(p.pid) && known.has(p.ppid)) { live.set(p.pid, p.created); known.add(p.pid); grew = true; }
        }
      }
      recent.forEach((f) => { if (!live.has(f.pid)) live.set(f.pid, ''); });   // vừa mở, chưa kịp thấy

      if (live.size) tracked.set(u, live); else tracked.delete(u);
      runningState[u] = [...live.values()].some((c) => c) || recent.length > 0;
    }
    saveTracked();
  } finally { polling = false; }
}
setInterval(() => { if (win && !win.isDestroyed()) pollRunning(); }, 3000);

async function launch(acc) {
  if (!fs.existsSync(APPEXE)) return { ok: false, error: 'noapp' };
  const pw = dec(acc.pass || '');
  if (!pw) return { ok: false, error: 'nopass' };
  const r = await runPS(`$ErrorActionPreference = 'Stop'
try {
  $sec  = ConvertTo-SecureString $env:ZMP_PW -AsPlainText -Force
  $cred = New-Object System.Management.Automation.PSCredential($env:ZMP_USER, $sec)
  $p = Start-Process -FilePath $env:ZMP_EXE -WorkingDirectory $env:ZMP_DIR -Credential $cred -LoadUserProfile -PassThru
  Write-Output $p.Id
  exit 0
} catch { Write-Output $_.Exception.Message; exit 1 }
`, { ZMP_PW: pw, ZMP_USER: acc.user, ZMP_EXE: APPEXE, ZMP_DIR: APPDIR }, 60000);
  if (r.code !== 0) return { ok: false, error: 'launch', detail: r.out || r.err };
  const pid = parseInt(r.out, 10);
  if (pid) addFresh(acc.user, pid);
  if (!acc.launched) { acc.launched = true; saveStore(); }
  return { ok: true };
}

async function listLocalUsers() {
  const r = await runPS('Get-LocalUser | ForEach-Object { $_.Name }');
  return r.code === 0 ? r.out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
}

// Tên đã đặt trong công cụ PowerShell cũ (C:\MultiZalo\accounts.json)
function oldToolNames() {
  try {
    const raw = fs.readFileSync(path.join(SYS + '\\', 'MultiZalo', 'accounts.json'), 'utf8').replace(/^\ufeff/, '');
    const list = [].concat(JSON.parse(raw));
    const map = {};
    list.forEach((a) => { if (a && a.User && a.Name) map[a.User] = a.Name; });
    return map;
  } catch { return {}; }
}

// ---------------- Ảnh đại diện tự chọn ----------------
const avatarDir = () => path.join(app.getPath('userData'), 'avatars');
const avatarFile = (id) => path.join(avatarDir(), id + '.png');
const IMG_EXT = /\.(png|jpe?g|webp|bmp|gif)$/i;

function avatarData(id) {
  try { return 'data:image/png;base64,' + fs.readFileSync(avatarFile(id)).toString('base64'); }
  catch { return null; }
}

// Cắt giữa thành hình vuông, thu về 256x256, lưu PNG
function saveAvatarFrom(id, file) {
  if (!IMG_EXT.test(file) || !fs.existsSync(file)) return false;
  let img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return false;
  const { width: w, height: h } = img.getSize();
  const side = Math.min(w, h);
  img = img.crop({ x: Math.floor((w - side) / 2), y: Math.floor((h - side) / 2), width: side, height: side })
           .resize({ width: 256, height: 256, quality: 'best' });
  fs.mkdirSync(avatarDir(), { recursive: true });
  fs.writeFileSync(avatarFile(id), img.toPNG());
  return true;
}

const publicAccounts = () => accounts.map((a) => ({
  id: a.id, user: a.user, name: a.name, color: a.color,
  avatar: avatarData(a.id),
  running: isRunning(a.user), firstRun: !a.launched && !profileListed(a.user)
}));

// ---------------- IPC ----------------
ipcMain.handle('info', async () => {
  const src = zaloSource();
  const known = new Set(accounts.map((a) => a.user));
  const names = oldToolNames();
  const old = (await listLocalUsers())
    .filter((u) => USER_RE.test(u) && !known.has(u))
    .map((u) => ({ user: u, name: names[u] || '' }));
  return {
    zaloInstalled: fs.existsSync(ZMAIN),
    mainVersion: src ? src.version : null,
    appVersion: appVersion(),
    oldUsers: old
  };
});

ipcMain.handle('list', () => publicAccounts());
ipcMain.handle('status', () => Object.fromEntries(accounts.map((a) => [a.id, isRunning(a.user)])));

ipcMain.handle('add', async (_e, name) => {
  const src = zaloSource();
  if (!src && !fs.existsSync(APPEXE)) return { ok: false, error: 'nozalo' };
  const users = new Set([...(await listLocalUsers()).map((u) => u.toLowerCase()), ...accounts.map((a) => a.user)]);
  let n = 2;
  while (users.has('zalo' + n)) n++;
  const user = 'zalo' + n;
  const pw = newPassword();
  const code = await runAdmin(setupUsersScript([{ user, pw }], src && src.dir, src && src.version));
  if (code !== 0) return { ok: false, error: code === 1223 ? 'cancel' : 'admin', code };
  const acc = {
    id: crypto.randomBytes(5).toString('hex'),
    user, name: String(name || '').trim().slice(0, 40) || 'Zalo ' + n,
    color: COLORS[accounts.length % COLORS.length], pass: enc(pw)
  };
  accounts.push(acc);
  saveStore();
  return { ok: true, id: acc.id };
});

ipcMain.handle('import-old', async (_e, list) => {
  if (!Array.isArray(list)) return { ok: false };
  const items = list.filter((x) => x && USER_RE.test(x.user) && !accounts.some((a) => a.user === x.user))
    .map((x) => ({ user: x.user, name: String(x.name || '').trim().slice(0, 40), pw: newPassword() }));
  if (!items.length) return { ok: true, count: 0 };
  const src = zaloSource();
  const code = await runAdmin(setupUsersScript(items, src && src.dir, src && src.version));
  if (code !== 0) return { ok: false, error: code === 1223 ? 'cancel' : 'admin' };
  for (const x of items) {
    accounts.push({
      id: crypto.randomBytes(5).toString('hex'), user: x.user,
      name: x.name || 'Zalo ' + x.user.slice(4),
      color: COLORS[accounts.length % COLORS.length], pass: enc(x.pw), launched: true
    });
  }
  saveStore();
  return { ok: true, count: items.length };
});

ipcMain.handle('open', async (_e, id) => {
  const acc = byId(id);
  return acc ? launch(acc) : { ok: false, error: 'notfound' };
});

ipcMain.handle('open-main', () => {
  if (!fs.existsSync(ZMAIN)) return { ok: false };
  spawn(ZMAIN, [], { detached: true, stdio: 'ignore', cwd: ZROOT }).unref();
  return { ok: true };
});

ipcMain.handle('rename', (_e, id, name) => {
  const acc = byId(id);
  const n = String(name || '').trim().slice(0, 40);
  if (!acc || !n) return false;
  acc.name = n;
  saveStore();
  return true;
});

ipcMain.handle('reorder', (_e, ids) => {
  if (!Array.isArray(ids)) return false;
  const pos = new Map(ids.map((id, i) => [id, i]));
  accounts.sort((a, b) => (pos.get(a.id) ?? 999) - (pos.get(b.id) ?? 999));
  saveStore();
  return true;
});

ipcMain.handle('repair', async (_e, id) => {
  const acc = byId(id);
  if (!acc) return { ok: false };
  const src = zaloSource();
  const pw = newPassword();
  const code = await runAdmin(setupUsersScript([{ user: acc.user, pw }], src && src.dir, src && src.version));
  if (code !== 0) return { ok: false, error: code === 1223 ? 'cancel' : 'admin' };
  acc.pass = enc(pw);
  saveStore();
  return { ok: true };
});

ipcMain.handle('remove', async (_e, id) => {
  const acc = byId(id);
  if (!acc || !USER_RE.test(acc.user)) return { ok: false };
  const code = await runAdmin(deleteUserScript(acc.user));
  if (code !== 0) return { ok: false, error: code === 1223 ? 'cancel' : 'admin' };
  tracked.delete(acc.user); delete runningState[acc.user]; saveTracked();
  fs.rmSync(avatarFile(id), { force: true });
  accounts = accounts.filter((a) => a.id !== id);
  saveStore();
  return { ok: true };
});

ipcMain.handle('update-zalo', async () => {
  const src = zaloSource();
  if (!src) return { ok: false, error: 'nozalo' };
  const code = await runAdmin(updateScript(accounts.map((a) => a.user), src.dir, src.version));
  if (code !== 0) return { ok: false, error: code === 1223 ? 'cancel' : 'admin' };
  accounts.forEach((a) => { tracked.delete(a.user); runningState[a.user] = false; });
  saveTracked();
  return { ok: true, version: src.version };
});

ipcMain.handle('pick-avatar', async (_e, id) => {
  if (!byId(id)) return { ok: false };
  const r = await dialog.showOpenDialog(win, {
    title: 'Chọn ảnh đại diện',
    properties: ['openFile'],
    filters: [{ name: 'Ảnh', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }]
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  return saveAvatarFrom(id, r.filePaths[0]) ? { ok: true, avatar: avatarData(id) } : { ok: false };
});

ipcMain.handle('set-avatar-file', (_e, id, file) => {
  if (!byId(id) || typeof file !== 'string') return { ok: false };
  return saveAvatarFrom(id, file) ? { ok: true, avatar: avatarData(id) } : { ok: false };
});

ipcMain.handle('clear-avatar', (_e, id) => {
  if (!byId(id)) return false;
  fs.rmSync(avatarFile(id), { force: true });
  return true;
});

ipcMain.handle('open-external', (_e, url) => {
  if (/^https:\/\/(www\.)?zalo\.me\//.test(url)) shell.openExternal(url);
});

// ---------------- Cửa sổ ----------------
function createWindow() {
  win = new BrowserWindow({
    width: 480,
    height: 760,
    minWidth: 400,
    minHeight: 560,
    title: 'ZMultiplex PC',
    icon: ICON,
    backgroundColor: '#17181b',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#17181b', symbolColor: '#c9cdd3', height: 40 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.removeMenu();
  win.loadFile('index.html');
}

app.whenReady().then(() => {
  loadStore();
  loadTracked();
  createWindow();
  pollRunning();
});
app.on('window-all-closed', () => app.quit());
