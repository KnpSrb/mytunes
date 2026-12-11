// MyTunes — оболочка Electron для Windows.
// Загружает тот же index.html; данные (IndexedDB, localStorage) хранятся в %APPDATA%\MyTunes.
const { app, BrowserWindow, Menu, Tray, shell, ipcMain, net, powerSaveBlocker, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
const crypto = require('crypto');

// Откуда берутся обновления (публичные релизы на GitHub)
const RELEASES = { owner: 'KnpSrb', repo: 'mytunes' };
const AUDIO = /\.(mp3|wav|ogg|oga|flac|m4a|aac)$/i;

let win, rendererReady = false, pending = [], flushTimer = null;

// Отдельный профиль для разработки и тестов (не трогает настоящую медиатеку)
if (process.env.MYTUNES_PROFILE) app.setPath('userData', process.env.MYTUNES_PROFILE);
// Демо-версия: сборка MyTunes-Demo (поле mytunesDemo в package.json) или запуск с ключом --demo.
// Своя папка данных — настоящая медиатека не видна и не меняется; можно запускать рядом с обычной MyTunes.
const DEMO = !!require('./package.json').mytunesDemo || process.argv.includes('--demo');
if (DEMO && !process.env.MYTUNES_PROFILE) app.setPath('userData', path.join(app.getPath('appData'), 'MyTunes-Demo'));

/* ---------- «Открыть с помощью MyTunes» ---------- */
// Аудиофайлы из аргументов командной строки (двойной клик в проводнике передаёт путь к файлу)
const argFiles = argv => argv.filter(a => AUDIO.test(a) && !a.startsWith('-') && fs.existsSync(a));

// Читаем файлы и прикладываем .lrc с тем же именем, если он лежит рядом
function readFiles(paths) {
  const out = [], seen = new Set();
  const push = p => { const k = p.toLowerCase(); if (seen.has(k)) return; seen.add(k); out.push({ name: path.basename(p), data: fs.readFileSync(p) }); };
  for (const p of paths) {
    try { push(p); const lrc = p.replace(/\.[^.\\/]+$/, '.lrc'); if (fs.existsSync(lrc)) push(lrc); }
    catch (e) { console.error('Не удалось прочитать', p, e); }
  }
  return out;
}

// При выделении нескольких файлов Windows запускает приложение для каждого —
// собираем их за 400 мс в одну пачку, чтобы они встали в очередь вместе
function queueFiles(paths) {
  if (!paths.length) return;
  pending.push(...paths);
  if (!rendererReady) return;
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => { if (!win || win.isDestroyed()) return; const p = pending; pending = []; win.webContents.send('open-files', readFiles(p)); }, 400);
}

/* ---------- Обновления ---------- */
const isPortable = !!process.env.PORTABLE_EXECUTABLE_FILE;
const MAC = process.platform === 'darwin';
let updater = null;
const send = u => { if (win && !win.isDestroyed()) win.webContents.send('update', u); };
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

function setupUpdater() {
  if (DEMO) return;
  // Установленная версия обновляется сама (electron-updater); переносная — только сообщает о новой версии
  // macOS: приложение без подписи Apple обновляться само не может — как переносная версия, только сообщаем о новой
  if (!app.isPackaged || isPortable || MAC) return;
  try { updater = require('electron-updater').autoUpdater; } catch (e) { console.error(e); return; }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update', () => send({ state: 'checking' }));
  updater.on('update-available', i => send({ state: 'available', version: i.version }));
  updater.on('update-not-available', () => send({ state: 'none' }));
  updater.on('download-progress', p => send({ state: 'downloading', percent: p.percent }));
  updater.on('update-downloaded', i => send({ state: 'ready', version: i.version }));
  updater.on('error', e => { console.error(e); send({ state: 'error' }); });
}

async function checkPortable() {
  send({ state: 'checking' });
  try {
    const r = await net.fetch(`https://api.github.com/repos/${RELEASES.owner}/${RELEASES.repo}/releases/latest`,
      { headers: { 'User-Agent': 'MyTunes-App', Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json(), v = String(j.tag_name || '').replace(/^v/, '');
    send(newer(v, app.getVersion()) ? { state: 'portable', version: v, url: j.html_url } : { state: 'none' });
  } catch (e) { console.error(e); send({ state: 'error' }); }
}

function checkUpdates() {
  if (DEMO) return send({ state: 'none' }); // демо не обновляется
  if (!app.isPackaged) return send({ state: 'dev' });
  if (updater) updater.checkForUpdates().catch(() => send({ state: 'error' }));
  else checkPortable();
}

/* ---------- Перенос по Wi‑Fi (зашифрованный) ----------
   HTTP-сервер в локальной сети. Всё, что идёт по сети, зашифровано AES-256-GCM ключом из общего секрета:
   6-значного кода (ручной ввод, привязка ТВ) или постоянного ключа привязанных устройств (QR-код).
   Сам секрет по сети не передаётся: запрос подтверждается зашифрованной меткой ?a= (время + одноразовое число),
   тело и ответ зашифрованы и привязаны к этой метке. Кто перехватит пакеты в той же Wi‑Fi, увидит только шум;
   повторить перехваченный запрос нельзя. Подбор кода с одного адреса — блокировка этого адреса на 15 минут.
   Отвечаем только устройствам домашней сети. Данные отдаёт и принимает страница (IndexedDB). */
let share = null, ridSeq = 0;
const waiting = new Map();
// адреса домашней сети (192.168.x, 10.x, 172.16–31.x) — первыми: телефон пробует их по порядку, VPN-адреса — в конце
const lanIPs = () => Object.values(os.networkInterfaces()).flat()
  .filter(i => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map(i => i.address)
  .sort((a, b) => /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(b) - /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(a));
// кто может подключаться: локальная сеть, сам компьютер и VPN вида Tailscale (100.64/10) — не интернет
const localAddr = ip => /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip) || /^(::1$|fe[89ab][0-9a-f]:|f[cd][0-9a-f]{2}:)/i.test(ip);
// разрешённые страницы: приложение на Android (http://localhost) и Windows (file:// — Origin: null)
const ORIGINS = new Set(['http://localhost', 'https://localhost', 'capacitor://localhost', 'null']);

const SALT = Buffer.from('MyTunes sync v2');
// 6-значный код — 200 000 итераций, чтобы подбор по перехваченному трафику был долгим; постоянный ключ и так длинный
const kdf = s => crypto.pbkdf2Sync(Buffer.from(String(s), 'utf8'), SALT, /^\d{6}$/.test(s) ? 200000 : 1000, 32, 'sha256');
function seal(key, data, aad) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from(aad));
  return Buffer.concat([iv, c.update(data), c.final(), c.getAuthTag()]);
}
function unseal(key, buf, aad) {
  if (!buf || buf.length < 28) return null;
  try { const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12)); d.setAAD(Buffer.from(aad)); d.setAuthTag(buf.subarray(buf.length - 16));
    return Buffer.concat([d.update(buf.subarray(12, buf.length - 16)), d.final()]); } catch { return null; }
}
function setToken(token) { share.token = token; share.keys = [share.codeKey, ...(token ? [kdf(token)] : [])]; }

function stopShare() { if (share) { share.srv.close(); share.srv.closeAllConnections?.(); share = null; } }
function startShare(opt = {}) {
  const token = /^[\w-]{16,64}$/.test(opt.token || '') ? opt.token : null; // постоянный ключ привязанных устройств
  if (share) { setToken(token); return Promise.resolve({ ips: lanIPs(), port: share.port, code: share.code }); }
  const code = String(crypto.randomInt(100000, 1000000)), codeKey = kdf(code);
  const nonces = new Map(), fails = new Map();
  const fail = ip => { const f = fails.get(ip) || { n: 0, until: 0 }; if (++f.n >= 10) { f.until = Date.now() + 15 * 60e3; f.n = 0; send({ state: 'share-guess', ip }); } fails.set(ip, f); };
  const srv = http.createServer(async (req, res) => {
    const ip = String(req.socket.remoteAddress || '').replace(/^::ffff:/i, '');
    if (!localAddr(ip)) { req.socket.destroy(); return; }
    const origin = req.headers.origin;
    if (origin && ORIGINS.has(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    const u = new URL(req.url, 'http://local');
    if (!u.pathname.startsWith('/mt/')) { res.writeHead(404); return res.end(); }
    // поиск в сети (телевизор): отвечаем, что здесь MyTunes, — без кода и без данных медиатеки
    if (u.pathname === '/mt/hello') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ app: 'MyTunes', name: os.hostname(), version: app.getVersion(), sec: 2 })); }
    if (!share) { res.writeHead(503); return res.end(); }
    const bl = fails.get(ip); if (bl && bl.until > Date.now()) { res.writeHead(429); return res.end('blocked'); }
    // старые версии MyTunes присылали код открытым текстом — не принимаем, пусть обновятся
    if (u.searchParams.has('code')) { res.writeHead(426); return res.end('update MyTunes'); }
    let key = null, hdr = null; const a = u.searchParams.get('a');
    if (a && a.length < 400) { const buf = Buffer.from(a, 'base64url');
      for (const k of share.keys) { const p = unseal(k, buf, 'mt2-auth ' + u.pathname); if (p) { key = k; try { hdr = JSON.parse(p.toString('utf8')); } catch {} break; } } }
    const now = Date.now();
    if (!key || !hdr || typeof hdr.n !== 'string' || hdr.n.length > 40 || !(Math.abs(now - hdr.ts) < 12 * 3600e3) || nonces.has(hdr.n)) { fail(ip); res.writeHead(403); return res.end('bad code'); }
    nonces.set(hdr.n, now); if (nonces.size > 50000) for (const [n, t] of nonces) { if (now - t < 12 * 3600e3 && nonces.size < 40000) break; nonces.delete(n); }
    fails.delete(ip);
    const limit = Math.min(2e9, (+hdr.len || 0) + 64), chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > limit) { res.writeHead(413); return res.end(); } chunks.push(c); }
    let body = null;
    if (size) { body = unseal(key, Buffer.concat(chunks), 'mt2-req ' + hdr.n); if (!body) { res.writeHead(400); return res.end(); } }
    if (!win || win.isDestroyed() || !rendererReady) { res.writeHead(503); return res.end('busy'); } // окно перезапускается — клиент повторит
    const rid = ++ridSeq;
    const r = await new Promise(resolve => {
      waiting.set(rid, resolve);
      win.webContents.send('share-req', { rid, method: hdr.m === 'POST' ? 'POST' : 'GET', path: u.pathname, name: os.hostname(), body: body && body.length ? body : null });
      setTimeout(() => { if (waiting.delete(rid)) resolve({ status: 504 }); }, 300e3);
    });
    const head = Buffer.from(JSON.stringify({ s: r.status || 200, t: r.type || 'application/octet-stream' })), hl = Buffer.alloc(4); hl.writeUInt32LE(head.length);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    res.end(seal(key, Buffer.concat([hl, head, r.data ? Buffer.from(r.data) : Buffer.alloc(0)]), 'mt2-res ' + hdr.n));
  });
  srv.requestTimeout = 0; srv.headersTimeout = 20e3;
  return new Promise((resolve, reject) => {
    const ok = () => { share = { srv, code, codeKey, port: srv.address().port }; setToken(token); resolve({ ips: lanIPs(), port: share.port, code }); };
    srv.once('error', e => { if (e.code === 'EADDRINUSE') { srv.removeAllListeners('error'); srv.once('error', reject); srv.listen(0, '0.0.0.0', ok); } else reject(e); });
    srv.listen(+opt.port > 0 && +opt.port < 65536 ? +opt.port : 47800, '0.0.0.0', ok); // тот же порт, что в прошлый раз — адрес в QR остаётся верным
  });
}

/* ---------- Глобальные горячие клавиши ----------
   Работают поверх других окон (игра, браузер). Сочетания задаются в настройках MyTunes, хранятся на странице. */
function setHotkeys(map) {
  globalShortcut.unregisterAll(); const res = {};
  for (const [act, acc] of Object.entries(map || {})) {
    if (!acc || typeof acc !== 'string' || acc.length > 60) continue;
    try { res[act] = globalShortcut.register(acc, () => hotkey(act)); } catch { res[act] = false; }
  }
  return res; // false — сочетание занято другой программой
}
function hotkey(act) {
  if (act === 'mini') return toggleMini();
  if (act === 'show') return showWindow();
  if (win && !win.isDestroyed()) win.webContents.send('hotkey', act);
}

/* ---------- Мини-плеер ----------
   Маленькое окно поверх всех окон: обложка, название, ⏮ ⏯ ⏭, ♥, полоса прогресса (щелчок — перемотка),
   колесо мыши — громкость. Музыка играет в основном окне, мини-плеер только показывает и командует. */
const MINI_FILE = () => path.join(app.getPath('userData'), 'mini.json');
let mini = null, miniState = {};
const MINI_HTML = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>MyTunes — мини-плеер</title><style>
*{box-sizing:border-box;margin:0}html,body{height:100%;overflow:hidden}
body{font:13px/1.25 "Segoe UI",system-ui,sans-serif;color:#fff;background:#181818;-webkit-app-region:drag;user-select:none;display:flex;gap:12px;align-items:center;padding:12px 12px 16px;position:relative;border-radius:10px}
#bg{position:absolute;inset:0;background:var(--c,#1db954);opacity:.28;filter:blur(30px);transform:scale(1.4);z-index:-1}
#cv{width:72px;height:72px;border-radius:8px;flex:none;background:#2a2a2a center/cover;box-shadow:0 4px 14px #0008}
#mid{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
#ti{font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#ar{color:#ffffffa8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#ctl{display:flex;align-items:center;gap:4px}
button{-webkit-app-region:no-drag;background:none;border:0;color:#fff;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;cursor:pointer;opacity:.85}
button:hover{opacity:1;background:#ffffff1a}button svg{width:18px;height:18px;fill:currentColor}
#pp{background:#fff;color:#000;opacity:1;width:34px;height:34px}#pp:hover{transform:scale(1.06);background:#fff}
#lk.on{color:var(--c,#1db954)}
#top{position:absolute;top:4px;right:4px;display:flex}#top button{width:24px;height:24px}#top svg{width:13px;height:13px}
#pr{position:absolute;left:0;right:0;bottom:0;height:10px;-webkit-app-region:no-drag;cursor:pointer}#pr i{position:absolute;left:0;bottom:0;height:3px;background:var(--c,#1db954);width:0}
#pr:hover i{height:5px}#tm{color:#ffffff80;font-size:11px;margin-left:auto;padding-right:26px}
</style></head><body><div id="bg"></div><div id="cv"></div><div id="mid"><div id="ti">Ничего не играет</div><div id="ar"></div>
<div id="ctl"><button id="pv" title="Предыдущий"><svg viewBox="0 0 24 24"><path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/></svg></button>
<button id="pp" title="Пауза / играть"><svg viewBox="0 0 24 24"><path id="ppi" d="M8 5v14l11-7z"/></svg></button>
<button id="nx" title="Следующий"><svg viewBox="0 0 24 24"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg></button>
<button id="lk" title="В любимые"><svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg></button>
<span id="tm"></span></div></div>
<div id="top"><button id="ex" title="Развернуть MyTunes"><svg viewBox="0 0 24 24"><path d="M4 4h7v2H6v5H4zm16 16h-7v-2h5v-5h2z"/></svg></button>
<button id="cl" title="Закрыть мини-плеер"><svg viewBox="0 0 24 24"><path d="M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"/></svg></button></div>
<div id="pr" title="Перемотка"><i></i></div>
<script>
const A = window.mtApp, $ = id => document.getElementById(id); let s = {}, url = null;
const fmt = t => { t = Math.max(0, Math.floor(t || 0)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
function draw() {
  $('ti').textContent = s.title || 'Ничего не играет'; $('ar').textContent = s.artist || ''; document.title = s.title ? s.title + ' — ' + (s.artist || '') : 'MyTunes — мини-плеер';
  $('ppi').setAttribute('d', s.playing ? 'M6 5h4v14H6zm8 0h4v14h-4z' : 'M8 5v14l11-7z');
  $('lk').classList.toggle('on', !!s.liked); $('pr').firstChild.style.width = (s.dur ? Math.min(100, s.pos / s.dur * 100) : 0) + '%';
  $('tm').textContent = s.dur ? fmt(s.pos) + ' / ' + fmt(s.dur) : ''; if (s.color) document.body.style.setProperty('--c', s.color);
}
A.onMini(d => { if ('cover' in d) { if (url) URL.revokeObjectURL(url); url = d.cover ? URL.createObjectURL(new Blob([d.cover], { type: d.coverType || 'image/jpeg' })) : null; $('cv').style.backgroundImage = url ? 'url(' + url + ')' : ''; delete d.cover; }
  Object.assign(s, d); draw(); });
const c = x => A.miniCmd(x);
$('pv').onclick = () => c('prev'); $('pp').onclick = () => c('toggle'); $('nx').onclick = () => c('next'); $('lk').onclick = () => c('like');
$('ex').onclick = () => c('expand'); $('cl').onclick = () => c('close');
$('pr').onclick = e => c({ a: 'seek', p: e.offsetX / $('pr').clientWidth });
addEventListener('wheel', e => c(e.deltaY < 0 ? 'volUp' : 'volDown'));
addEventListener('keydown', e => { if (e.key === ' ') c('toggle'); else if (e.key === 'ArrowRight') c('next'); else if (e.key === 'ArrowLeft') c('prev'); else if (e.key === 'Escape') c('close'); });
draw();
</script></body></html>`;
function toggleMini(on) {
  if (on === undefined) on = !mini;
  if (!on) { if (mini && !mini.isDestroyed()) mini.close(); return false; }
  if (mini) { mini.show(); mini.focus(); return true; }
  let b = {}; try { b = JSON.parse(fs.readFileSync(MINI_FILE(), 'utf8')); } catch {}
  const { screen } = require('electron');
  const wa = screen.getDisplayMatching({ x: +b.x || 0, y: +b.y || 0, width: 380, height: 110 }).workArea;
  const inside = Number.isFinite(b.x) && b.x >= wa.x && b.y >= wa.y && b.x + 380 <= wa.x + wa.width && b.y + 110 <= wa.y + wa.height;
  mini = new BrowserWindow({
    width: 380, height: 110, x: inside ? b.x : wa.x + wa.width - 400, y: inside ? b.y : wa.y + wa.height - 130,
    frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, alwaysOnTop: true, show: false,
    backgroundColor: '#181818', title: 'MyTunes — мини-плеер',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') },
  });
  mini.setAlwaysOnTop(true, 'floating');
  mini.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mini.webContents.on('will-navigate', e => e.preventDefault());
  mini.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(MINI_HTML));
  mini.once('ready-to-show', () => { mini.showInactive(); mini.webContents.send('mini-state', miniState); });
  mini.on('moved', () => { try { const [x, y] = mini.getPosition(); fs.writeFileSync(MINI_FILE(), JSON.stringify({ x, y })); } catch {} });
  mini.on('closed', () => { mini = null; if (win && !win.isDestroyed()) win.webContents.send('mini', false); });
  if (win && !win.isDestroyed()) { win.webContents.send('mini', true); if (win.isVisible() && !win.isMinimized()) win.minimize(); }
  return true;
}
app.on('will-quit', () => globalShortcut.unregisterAll());

/* ---------- Фоновый режим (домашний сервер на мини-ПК) ----------
   Запуск вместе с Windows без окна, значок в трее, закрытие окна сворачивает в трей.
   Синхронизация (если включена) работает всё время — телефон, ТВ и другие компьютеры
   синхронизируются через этот компьютер. Настройка хранится в userData/background.json. */
const BG_FILE = () => path.join(app.getPath('userData'), 'background.json');
const exePath = () => process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
let bgOn = false, tray = null, quitting = false, psb = null;
try { bgOn = !!JSON.parse(fs.readFileSync(BG_FILE(), 'utf8')).on; } catch {}
const startHidden = process.argv.includes('--background');

async function applyBackground() {
  if (app.isPackaged && !DEMO) app.setLoginItemSettings({ openAtLogin: bgOn, path: exePath(), args: ['--background'] });
  if (bgOn && psb === null) psb = powerSaveBlocker.start('prevent-app-suspension');
  if (!bgOn && psb !== null) { powerSaveBlocker.stop(psb); psb = null; }
  if (bgOn && !tray) {
    let icon; try { icon = await app.getFileIcon(exePath(), { size: 'small' }); } catch {}
    tray = new Tray(icon || require('electron').nativeImage.createEmpty());
    tray.setToolTip('MyTunes — работает в фоне');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Открыть MyTunes', click: showWindow },
      { label: 'Мини-плеер', click: () => toggleMini() },
      { type: 'separator' },
      { label: 'Выход', click: () => { quitting = true; app.quit(); } },
    ]));
    tray.on('click', showWindow);
  }
  if (!bgOn && tray) { tray.destroy(); tray = null; }
}
function showWindow() { if (!win || win.isDestroyed()) return createWindow(true); if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

/* ---------- Окно ---------- */
function createWindow(visible = !(startHidden && bgOn)) {
  rendererReady = false;
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 360, minHeight: 500,
    backgroundColor: '#121212',
    title: 'MyTunes',
    autoHideMenuBar: true,
    show: false,
    // backgroundThrottling: false — в свёрнутом/скрытом окне сервер синхронизации отвечает без задержек
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, 'preload.js') },
  });
  // на macOS без меню не работают Cmd+Q и копирование/вставка в полях — оставляем стандартные пункты
  Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  win.loadFile(path.join(__dirname, 'index.html'), DEMO ? { query: { demo: '1' } } : {});
  win.once('ready-to-show', () => { if (visible) win.show(); }); // запуск с Windows — сразу в трей
  // в фоновом режиме крестик прячет окно в трей, а не закрывает MyTunes
  win.on('close', e => { if (bgOn && !quitting) { e.preventDefault(); win.hide(); } });
  // если окно всё же закрылось (например, из самой страницы) — в фоновом режиме создаём его заново скрытым:
  // в нём работает сервер синхронизации
  win.on('closed', () => { win = null; if (bgOn && !quitting) setTimeout(() => createWindow(false), 500); });

  // Внешние ссылки открываем в браузере, а не внутри приложения
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  // Запрещаем уход со страницы (например, если файл бросили мимо зоны загрузки)
  win.webContents.on('will-navigate', e => e.preventDefault());
  // F12 / Ctrl+Shift+I — инструменты разработчика, Ctrl+R — перезагрузка
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return;
    if (i.key === 'F12' || (i.control && i.shift && i.key.toLowerCase() === 'i')) win.webContents.toggleDevTools();
    if (i.control && i.key.toLowerCase() === 'r') { rendererReady = false; win.reload(); }
    if (i.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
}

// Только один экземпляр приложения: повторный запуск фокусирует окно и передаёт ему файлы
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    if (!argv.includes('--background')) showWindow();
    queueFiles(argFiles(argv.slice(1)));
  });
  pending = argFiles(process.argv.slice(1));
  // macOS: «Открыть с помощью MyTunes» и перетаскивание файлов на значок в Dock приходят событием, а не аргументами
  app.on('open-file', (e, p) => { e.preventDefault(); if (AUDIO.test(p)) queueFiles([p]); });
  // macOS: щелчок по значку в Dock, когда окно закрыто или спрятано
  app.on('activate', () => { if (app.isReady()) showWindow(); });

  // Разрешаем звук без жеста пользователя (восстановление воспроизведения и открытие файлов)
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

  ipcMain.handle('version', () => app.getVersion());
  ipcMain.handle('host', () => os.hostname()); // имя компьютера — для списка устройств (пульт)
  ipcMain.handle('ready', () => { rendererReady = true; const p = pending; pending = []; return readFiles(p); });
  ipcMain.handle('update-check', () => checkUpdates());
  ipcMain.handle('update-install', () => { if (updater) updater.quitAndInstall(); });
  ipcMain.handle('share-start', (_e, opt) => startShare(opt || {}));
  ipcMain.handle('share-stop', () => stopShare());
  ipcMain.on('share-res', (_e, rid, r) => { const f = waiting.get(rid); if (f) { waiting.delete(rid); f(r); } });
  ipcMain.handle('open-url', (_e, url) => { if (/^https:\/\/github\.com\//.test(url)) shell.openExternal(url); });
  ipcMain.handle('hotkeys', (_e, map) => setHotkeys(map));
  ipcMain.handle('mini', (_e, on) => toggleMini(on === undefined ? undefined : !!on));
  ipcMain.on('mini-state', (e, d) => { if (!win || e.sender !== win.webContents || !d || typeof d !== 'object') return; Object.assign(miniState, d); if (mini && !mini.isDestroyed()) mini.webContents.send('mini-state', d); });
  ipcMain.on('mini-cmd', (e, c) => {
    if (!mini || e.sender !== mini.webContents) return; // команды — только из окна мини-плеера
    if (c === 'expand') { showWindow(); return toggleMini(false); }
    if (c === 'close') return toggleMini(false);
    if (win && !win.isDestroyed()) win.webContents.send('hotkey', c);
  });
  ipcMain.handle('bg-get', () => ({ on: bgOn, startup: app.isPackaged && !DEMO }));
  ipcMain.handle('bg-set', async (_e, on) => { bgOn = !!on; try { fs.writeFileSync(BG_FILE(), JSON.stringify({ on: bgOn })); } catch (e) { console.error(e); } await applyBackground(); return bgOn; });

  app.on('before-quit', () => { quitting = true; });
  app.whenReady().then(() => {
    createWindow(); setupUpdater(); applyBackground();
    // первая проверка через 10 с после запуска, затем каждые 6 часов
    setTimeout(checkUpdates, 10e3);
    setInterval(checkUpdates, 6 * 3600e3);
  });
  app.on('window-all-closed', () => { if (!bgOn) app.quit(); });
}
