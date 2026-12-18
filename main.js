// MyTunes — оболочка Electron для Windows.
// Загружает тот же index.html; данные (IndexedDB, localStorage) хранятся в %APPDATA%\MyTunes.
const { app, BrowserWindow, Menu, Tray, shell, ipcMain, net, powerSaveBlocker, globalShortcut, clipboard, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const nodeNet = require('net');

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

function stopShare() { partyTok = null; liveStop(); if (share) { for (const s of [share.srv, share.srv2]) if (s) { s.close(); s.closeAllConnections?.(); } share = null; } }
let shareStarting = null;
// порт, на котором MyTunes ищут в сети; в тестах с отдельным профилем 47800 не трогаем — там может работать настоящий MyTunes
const FIND_PORT = +process.env.MYTUNES_FIND_PORT || (process.env.MYTUNES_PROFILE ? 0 : 47800);
function startShare(opt = {}) {
  const token = /^[\w-]{16,64}$/.test(opt.token || '') ? opt.token : null; // постоянный ключ привязанных устройств
  if (share) { setToken(token); return Promise.resolve({ ips: lanIPs(), port: share.port, code: share.code }); }
  if (shareStarting) return shareStarting.then(() => startShare(opt), () => startShare(opt)); // второй запуск, пока первый ещё открывает порт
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
    if (u.pathname.startsWith('/party/')) return party(req, res, u); // гости вечеринки — по своей ссылке, без кода синхронизации
    if (!u.pathname.startsWith('/mt/')) { res.writeHead(404); return res.end(); }
    // поиск в сети (телевизор): отвечаем, что здесь MyTunes, — без кода и без данных медиатеки
    if (u.pathname === '/mt/hello') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ app: 'MyTunes', name: os.hostname(), version: app.getVersion(), sec: 2 })); }
    if (!share) { res.writeHead(503); return res.end(); }
    if (u.pathname.startsWith('/mt/live/')) return liveServe(req, res, u); // готовый звук вечеринки для телевизора — по ключу в ссылке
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
  const want = +opt.port > 0 && +opt.port < 65536 ? +opt.port : 47800; // тот же порт, что в прошлый раз — адрес в QR остаётся верным
  const p = new Promise((resolve, reject) => {
    let tries = 0;
    const ok = () => {
      srv.removeListener('error', onErr); const port = srv.address().port;
      share = { srv, code, codeKey, port }; setToken(token); resolve({ ips: lanIPs(), port, code });
      // сервер не на обычном порту — отвечаем и на 47800: его ищут телевизор и телефоны («Найти компьютер в сети»)
      if (FIND_PORT && port !== FIND_PORT) { const s2 = http.createServer(srv.listeners('request')[0]); s2.requestTimeout = 0; s2.headersTimeout = 20e3;
        s2.once('error', () => {}); s2.listen(FIND_PORT, '0.0.0.0', () => { if (share && share.srv === srv) share.srv2 = s2; else s2.close(); }); }
    };
    // порт занят — обычно это прежний MyTunes, который ещё закрывается (перезапуск после обновления): ждём до 6 с, потом — любой свободный
    const onErr = e => { if (e.code !== 'EADDRINUSE') return reject(e); if (++tries <= 4) return setTimeout(() => srv.listen(want, '0.0.0.0'), 1500); srv.listen(0, '0.0.0.0'); };
    srv.on('error', onErr); srv.once('listening', ok);
    srv.listen(want, '0.0.0.0');
  });
  shareStarting = p; p.then(() => {}, () => {}).then(() => { if (shareStarting === p) shareStarting = null; });
  return p;
}

/* ---------- Вечеринка ----------
   Гости в той же Wi‑Fi открывают по QR-коду страницу в браузере телефона — ничего не устанавливая: видят, что играет,
   ищут треки в медиатеке, ставят их в очередь и голосуют, а в «тихой дискотеке» слушают ту же музыку в своих наушниках
   синхронно с колонкой. Пускаем только по одноразовому ключу в ссылке и только пока вечеринка идёт. Гостю доступны
   поиск, очередь, обложки и звук отдельных треков — медиатеку не изменить и целиком не скачать. Браузер гостя
   открывает страницу по http в локальной сети, поэтому здесь нет шифрования синхронизации: ключ — сама ссылка. */
let partyTok = null, partyState = '{}';
/* ---------- Прямой эфир «Звука вечеринки» для телевизора ----------
   Окно пишет готовый звук (webm/opus) кусками по 0,25 с — каждому слушателю свою запись с начала. Пускаем по ключу
   в ссылке (его знают только привязанные устройства) и только пока эфир включён. Медленный слушатель отключается. */
let liveTok = null, liveSeq = 0; const liveClients = new Map();
function liveServe(req, res, u) {
  if (!liveTok || u.pathname !== '/mt/live/' + liveTok || !win || win.isDestroyed()) { res.writeHead(404); return res.end(); }
  if (liveClients.size >= 6) { res.writeHead(429); return res.end(); }
  const id = ++liveSeq; liveClients.set(id, res);
  res.writeHead(200, { 'Content-Type': 'audio/webm', 'Cache-Control': 'no-store' });
  const bye = () => { if (liveClients.delete(id) && win && !win.isDestroyed()) win.webContents.send('live-leave', id); };
  req.on('close', bye); res.on('error', bye);
  win.webContents.send('live-join', id);
}
function liveStop() { liveTok = null; for (const [id, r] of liveClients) { try { r.end(); } catch {} if (win && !win.isDestroyed()) win.webContents.send('live-leave', id); } liveClients.clear(); }
/* ---------- Язык (Настройки → Язык в окне): трей, мини-плеер, ошибки Discord, страницы гостей вечеринки ---------- */
const LANG_FILE = () => path.join(app.getPath('userData'), 'lang.json');
let LANG = 'ru'; // у кого файла нет — русский, как раньше; окно присылает выбранный язык при запуске
const T_EN = {"Discord не запущен":"Discord is not running","Неверный ID приложения Discord":"Wrong Discord application ID","Discord закрыл соединение":"Discord closed the connection","ошибка Discord":"Discord error","MyTunes — работает в фоне":"MyTunes — running in the background","Открыть MyTunes":"Open MyTunes","Мини-плеер":"Mini player","Выход":"Quit","MyTunes — мини-плеер":"MyTunes — mini player"};
const T = s => LANG === 'en' ? (T_EN[s] || s) : s;
const L_PAIRS = [["Хозяин завершил её или ссылка устарела. Попросите показать новый QR-код.","The host ended it or the link is out of date. Ask them to show a new QR code."],
  ["Вечеринка закончилась","The party is over"],
  ["Вечеринка MyTunes","MyTunes Party"],
  ["Сейчас играет","Now playing"],
  ["Добавьте первый трек — он заиграет следующим","Add the first track — it will play next"],
  ["Добавьте первый трек","Add the first track"],
  ["Пока тихо","Quiet for now"],
  ["Тихая дискотека: та же музыка в ваших наушниках, синхронно с колонкой","Silent disco: the same music in your headphones, in sync with the speaker"],
  ["Слушать в наушниках","Listen in headphones"],
  ["Слушаете в наушниках","Listening in headphones"],
  ["Очередь пуста. Нажмите «Добавить трек» — он заиграет следующим","The queue is empty. Tap “Add track” and it will play next"],
  ["Дальше играют — голосуйте 🔥, чтобы трек заиграл раньше","Up next — vote 🔥 to make a track play sooner"],
  ["Добавить в очередь","Add to queue"],
  ["Добавить трек","Add track"],
  ["Трек, исполнитель или альбом","Track, artist or album"],
  ["aria-label=\"Поиск\"","aria-label=\"Search\""],
  [">Очередь<",">Queue<"],
  ["Привет! Как вас зовут?","Hi! What’s your name?"],
  ["Имя увидят другие гости рядом с треками, которые вы добавите.","Other guests will see your name next to the tracks you add."],
  ["placeholder=\"Имя\"","placeholder=\"Name\""],
  ["На вечеринку","Join the party"],
  ["'заказ: '","'requested by '"],
  ["'Заказ: '","'Requested by '"],
  ["Убрать голос","Remove vote"],
  ["Голосовать за трек","Vote for the track"],
  ["Не получилось — попробуйте ещё раз","That didn’t work — try again"],
  ["Ничего не нашлось","Nothing found"],
  ["В медиатеке пока пусто","The library is empty for now"],
  ["Любимое у хозяина — или найдите своё","The host’s favorites — or find your own"],
  ["Отправлено хозяину — трек заиграет после одобрения","Sent to the host — the track will play once approved"],
  ["Этот трек уже в очереди — ваш голос засчитан 🔥","This track is already in the queue — your vote counts 🔥"],
  ["'Добавлено! В очереди: ' + r.place + '-й'","'Added! Place in queue: ' + r.place"],
  ["Добавлено!","Added!"],
  ["У вас уже 3 трека в очереди — дождитесь, пока они заиграют","You already have 3 tracks in the queue — wait until they play"],
  ["Этот трек хозяин не открыл для заказа","The host hasn’t opened this track for requests"],
  ["На колонке пауза","The speaker is paused"],
  ["Пока ничего не играет","Nothing is playing yet"],
  ["Нажмите ещё раз, чтобы включить звук","Tap again to turn on the sound"],
  ["Подключаемся…","Connecting…"],
  ["Синхронно с колонкой — можно танцевать","In sync with the speaker — time to dance"],
  ["Подстраиваемся под колонку…","Syncing with the speaker…"],
  ["'🔊 Раскалбас · басы +' + s.bass + ' дБ'","'🔊 Bass Blast · bass +' + s.bass + ' dB'"],
  ["'гостей: '","'guests: '"],
  ["MyTunes — мини-плеер","MyTunes — mini player"],
  ["Ничего не играет","Nothing playing"],
  ["title=\"Предыдущий\"","title=\"Previous\""],
  ["title=\"Пауза / играть\"","title=\"Pause / play\""],
  ["title=\"Следующий\"","title=\"Next\""],
  ["title=\"В любимые\"","title=\"Like\""],
  ["title=\"Развернуть MyTunes\"","title=\"Open MyTunes\""],
  ["title=\"Закрыть мини-плеер\"","title=\"Close mini player\""],
  ["title=\"Перемотка\"","title=\"Seek\""],
  ["lang=\"ru\"","lang=\"en\""]];
const L_CACHE = new Map();
/* русская страница → на текущем языке (замена готовых фраз, длинные раньше коротких) */
function loc(html) {
  if (LANG !== 'en') return html; const k = html.length + ':' + html.slice(0, 40); if (L_CACHE.has(k)) return L_CACHE.get(k);
  let r = html; for (const [a, b] of [...L_PAIRS].sort((x, y) => y[0].length - x[0].length)) r = r.split(a).join(b);
  L_CACHE.set(k, r); return r;
}
function setLang(l) {
  if (l !== 'ru' && l !== 'en') return; const changed = l !== LANG; LANG = l;
  try { fs.writeFileSync(LANG_FILE(), JSON.stringify({ lang: l })); } catch {}
  if (!changed) return;
  if (tray) { tray.destroy(); tray = null; applyBackground(); }
  if (mini && !mini.isDestroyed()) { mini.setTitle(T('MyTunes — мини-плеер')); mini.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(loc(MINI_HTML))); }
}
const PARTY_OVER = '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MyTunes</title></head><body style="font:16px system-ui,sans-serif;background:#121212;color:#fff;display:grid;place-items:center;min-height:90vh;text-align:center;padding:24px"><div><div style="font-size:48px">🎉</div><h2>Вечеринка закончилась</h2><p style="color:#ffffff99">Хозяин завершил её или ссылка устарела. Попросите показать новый QR-код.</p></div></body></html>';
const PARTY_HTML = String.raw`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#121212"><title>Вечеринка MyTunes</title><style>
:root{--ac:#1db954;--p2:#2a2a2a;--mu:#ffffff99}
*{box-sizing:border-box;margin:0;-webkit-tap-highlight-color:transparent}
body{font:15px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#121212;color:#fff;min-height:100vh;padding-bottom:60px}
header{display:flex;align-items:center;gap:10px;padding:14px 16px;position:sticky;top:0;background:#121212ee;backdrop-filter:blur(10px);z-index:5}
header b{font-size:17px}#gs{margin-left:auto;color:var(--mu);font-size:13px}
.logo{width:30px;height:30px;border-radius:50%;background:var(--ac);display:grid;place-items:center;flex:none}.logo svg{width:18px;height:18px}
#now{margin:4px 16px 0;padding:16px;border-radius:18px;background:linear-gradient(160deg,var(--c,#2f2f2f),#181818 75%);display:flex;gap:14px;align-items:center}
#cv{width:88px;height:88px;border-radius:10px;background:#333 center/cover;flex:none;box-shadow:0 6px 20px #0008}
#nt{min-width:0;flex:1}#nt small{color:var(--mu);font-size:11px;text-transform:uppercase;letter-spacing:.08em}
#ti{font-weight:700;font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}#ar{color:var(--mu);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#by{font-size:12px;color:var(--ac);margin-top:4px;min-height:16px}
#pb{height:4px;border-radius:2px;background:#ffffff26;margin-top:8px;overflow:hidden}#pb i{display:block;height:100%;background:#fff;width:0}
#disco{display:flex;align-items:center;gap:12px;margin:12px 16px 0;width:calc(100% - 32px);padding:14px 16px;border-radius:14px;border:0;background:var(--p2);color:#fff;font:inherit;font-weight:700;text-align:left;cursor:pointer}
#disco[hidden]{display:none}#disco .em{font-size:26px}#disco small{display:block;font-weight:400;opacity:.75;font-size:12px;margin-top:2px}
#disco.on{background:var(--ac);color:#000}
nav{display:flex;gap:8px;margin:18px 16px 10px}nav button{flex:1;padding:11px;border-radius:999px;border:0;background:var(--p2);color:#fff;font:inherit;font-weight:700;cursor:pointer}nav button.on{background:#fff;color:#000}
#q{display:block;width:calc(100% - 32px);margin:0 16px 8px;padding:13px 14px;border-radius:12px;border:0;background:var(--p2);color:#fff;font:inherit;font-size:16px;outline:none}#q[hidden]{display:none}
.list{padding:0 8px}.hd{color:var(--mu);font-size:13px;padding:6px 8px}
.it{display:flex;align-items:center;gap:12px;padding:8px;border-radius:10px}
.it img,.it .ph{width:46px;height:46px;border-radius:6px;flex:none;background:#333;object-fit:cover}
.it div{min-width:0;flex:1}.it b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}.it span{display:block;color:var(--mu);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.it em{font-style:normal;color:var(--ac)}
.bt{border:0;border-radius:999px;min-width:48px;height:38px;padding:0 12px;background:var(--p2);color:#fff;font:inherit;font-weight:700;flex:none;cursor:pointer}
.bt.on{background:#ff6a3d}.bt.add{background:var(--ac);color:#000;font-size:22px;line-height:1}.bt.done{background:transparent;color:var(--ac)}
.empty{color:var(--mu);text-align:center;padding:28px 16px}
#sheet{position:fixed;inset:0;background:#000c;display:flex;align-items:flex-end;justify-content:center;z-index:10}#sheet[hidden]{display:none}
#sheet>div{background:#1e1e1e;width:100%;max-width:520px;border-radius:18px 18px 0 0;padding:22px 18px calc(22px + env(safe-area-inset-bottom))}
#sheet h2{font-size:20px;margin-bottom:6px}#sheet p{color:var(--mu);margin-bottom:14px}
#sheet input{width:100%;padding:14px;border-radius:12px;border:0;background:#2a2a2a;color:#fff;font:inherit;font-size:17px;margin-bottom:12px;outline:none}
#sheet button{width:100%;padding:14px;border-radius:999px;border:0;background:var(--ac);color:#000;font:inherit;font-weight:700;font-size:16px;cursor:pointer}
#toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:#fff;color:#000;padding:11px 16px;border-radius:12px;font-weight:600;width:max-content;max-width:90vw;opacity:0;transition:opacity .2s;pointer-events:none;z-index:20}#toast.show{opacity:1}
</style></head><body>
<header><div class="logo"><svg viewBox="0 0 24 24"><path fill="#000" d="M7 9h2v6H7zm4-3h2v12h-2zm4 4h2v4h-2z"/></svg></div><b>Вечеринка MyTunes</b><span id="gs"></span></header>
<section id="now"><div id="cv"></div><div id="nt"><small>Сейчас играет</small><div id="ti">Пока тихо</div><div id="ar">Добавьте первый трек</div><div id="by"></div><div id="pb"><i></i></div></div></section>
<button id="disco" hidden><span class="em">🎧</span><span><span id="dt">Слушать в наушниках</span><small id="ds">Тихая дискотека: та же музыка в ваших наушниках, синхронно с колонкой</small></span></button>
<nav><button id="tq" class="on">Очередь</button><button id="ta">Добавить трек</button></nav>
<input id="q" type="search" placeholder="Трек, исполнитель или альбом" hidden autocomplete="off" enterkeyhint="search" aria-label="Поиск">
<div class="list" id="list"></div>
<div id="sheet" hidden><div><h2>Привет! Как вас зовут?</h2><p>Имя увидят другие гости рядом с треками, которые вы добавите.</p><input id="nm" maxlength="24" autocomplete="nickname" placeholder="Имя"><button id="go">На вечеринку</button></div></div>
<div id="toast" role="status"></div>
<audio id="au" preload="auto"></audio>
<script>
var B = location.pathname.replace(/[/]+$/, ''), $ = function (id) { return document.getElementById(id); };
function sget(k, d) { try { var v = JSON.parse(localStorage.getItem('mtp-' + k)); return v == null ? d : v; } catch (e) { return d; } }
function sset(k, v) { try { localStorage.setItem('mtp-' + k, JSON.stringify(v)); } catch (e) {} }
var G = sget('g', '');
if (!G) { G = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(12)), function (b) { return (b + 256).toString(16).slice(1); }).join(''); sset('g', G); }
var name = sget('name', ''), S = null, tab = 'q', off = 0, voted = sget('voted', []), added = {}, disco = false, coverId = null, upKey = '';
function api(p, body) {
  var o = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ g: G, n: name }, body)) } : {};
  return fetch(B + '/' + p, o).then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); });
}
function toast(t) { var e = $('toast'); e.textContent = t; e.classList.add('show'); clearTimeout(e._t); e._t = setTimeout(function () { e.classList.remove('show'); }, 2800); }
function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function cover(id) { return B + '/cover/' + encodeURIComponent(id); }
function row(t, btn) {
  var r = el('div', 'it');
  if (t.cover) { var i = el('img'); i.loading = 'lazy'; i.alt = ''; i.src = cover(t.id); r.appendChild(i); } else r.appendChild(el('div', 'ph'));
  var d = el('div'); d.appendChild(el('b', '', t.title)); var s = el('span', '', t.artist);
  if (t.by) { s.appendChild(document.createTextNode(' · ')); s.appendChild(el('em', '', 'заказ: ' + t.by)); }
  d.appendChild(s); r.appendChild(d); if (btn) r.appendChild(btn); return r;
}
/* часы компьютера: позиция трека приходит с его временем — пересчитываем в своё */
function clock() {
  var best = 1e9, k = 0;
  function one() { var a = Date.now(); return api('time').then(function (j) { var b = Date.now(); if (b - a < best) { best = b - a; off = j.t + (b - a) / 2 - b; } }).catch(function () {}); }
  function loop() { return k++ < 6 ? one().then(loop) : null; }
  return loop();
}
function now() { return Date.now() + off; }
function hostPos() { var n = S && S.now; return n ? n.pos + (n.playing ? (now() - n.at) / 1000 : 0) : 0; }
function drawNow() {
  var n = S && S.now;
  $('ti').textContent = n ? n.title : 'Пока тихо'; $('ar').textContent = n ? n.artist : 'Добавьте первый трек — он заиграет следующим';
  $('by').textContent = n && n.by ? 'Заказ: ' + n.by : '';
  var id = n && n.cover ? n.id : null;
  if (id !== coverId) { coverId = id; $('cv').style.backgroundImage = id ? 'url("' + cover(id) + '")' : ''; }
  document.body.style.setProperty('--c', n && n.color ? n.color : '#2f2f2f');
}
function drawQueue() {
  if (tab !== 'q') return; var L = $('list'); L.textContent = ''; var up = S ? S.up : [];
  if (!up.length) { L.appendChild(el('div', 'empty', 'Очередь пуста. Нажмите «Добавить трек» — он заиграет следующим')); return; }
  L.appendChild(el('div', 'hd', 'Дальше играют — голосуйте 🔥, чтобы трек заиграл раньше'));
  up.forEach(function (t) {
    var on = voted.indexOf(t.id) >= 0, b = el('button', 'bt' + (on ? ' on' : ''), '🔥 ' + (t.votes || 0));
    b.setAttribute('aria-label', on ? 'Убрать голос' : 'Голосовать за трек');
    b.onclick = function () { vote(t.id); }; L.appendChild(row(t, b));
  });
}
function vote(id) {
  if (!name) return ask();
  api('vote', { id: id }).then(function (r) {
    voted = voted.filter(function (x) { return x !== id; }); if (r.on) voted.push(id); sset('voted', voted.slice(-200));
    if (r.state) S = r.state; upKey = ''; drawQueue();
  }).catch(function () { toast('Не получилось — попробуйте ещё раз'); });
}
var st = null;
function search() {
  var q = $('q').value.trim();
  api('search?q=' + encodeURIComponent(q)).then(function (r) {
    if (tab !== 'a') return; var L = $('list'); L.textContent = '';
    if (!r.tracks.length) { L.appendChild(el('div', 'empty', q ? 'Ничего не нашлось' : 'В медиатеке пока пусто')); return; }
    if (!q) L.appendChild(el('div', 'hd', 'Любимое у хозяина — или найдите своё'));
    r.tracks.forEach(function (t) {
      var b = el('button', 'bt add' + (added[t.id] ? ' done' : ''), added[t.id] ? '✓' : '+'); b.setAttribute('aria-label', 'Добавить в очередь');
      b.onclick = function () { add(t.id, b); }; L.appendChild(row(t, b));
    });
  }).catch(function () {});
}
function add(id, b) {
  if (!name) return ask();
  api('add', { id: id }).then(function (r) {
    added[id] = 1; b.className = 'bt add done'; b.textContent = '✓'; if (r.state) { S = r.state; drawNow(); }
    toast(r.pending ? 'Отправлено хозяину — трек заиграет после одобрения' : r.dup ? 'Этот трек уже в очереди — ваш голос засчитан 🔥' : r.place ? 'Добавлено! В очереди: ' + r.place + '-й' : 'Добавлено!');
  }).catch(function (e) { toast(e === 429 ? 'У вас уже 3 трека в очереди — дождитесь, пока они заиграют' : e === 403 ? 'Этот трек хозяин не открыл для заказа' : 'Не получилось — попробуйте ещё раз'); });
}
function setTab(t) {
  tab = t; $('tq').className = t === 'q' ? 'on' : ''; $('ta').className = t === 'a' ? 'on' : ''; $('q').hidden = t !== 'a';
  if (t === 'q') { upKey = ''; drawQueue(); } else { search(); }
}
$('tq').onclick = function () { setTab('q'); }; $('ta').onclick = function () { setTab('a'); if (!name) ask(); };
$('q').oninput = function () { clearTimeout(st); st = setTimeout(search, 250); };
function ask() { $('sheet').hidden = false; $('nm').value = name; setTimeout(function () { $('nm').focus(); }, 50); }
function saveName() { var v = $('nm').value.trim().slice(0, 24); if (!v) return $('nm').focus(); name = v; sset('name', v); $('sheet').hidden = true; api('hello', {}).catch(function () {}); }
$('go').onclick = saveName; $('nm').onkeydown = function (e) { if (e.key === 'Enter') saveName(); };
/* тихая дискотека: свой плеер держится в такт с компьютером — большие расхождения перематываем, малые выравниваем скоростью */
var au = $('au');
function dstat(t) { $('ds').textContent = t; }
function sync() {
  if (!disco) return; var n = S && S.now;
  if (!n || !n.playing) { if (!au.paused) au.pause(); au.playbackRate = 1; return dstat(n ? 'На колонке пауза' : 'Пока ничего не играет'); }
  var target = hostPos();
  if (au.getAttribute('data-id') !== n.id) {
    au.setAttribute('data-id', n.id); au.playbackRate = 1;
    au.src = B + '/audio/' + encodeURIComponent(n.id) + '#t=' + Math.max(0, target + 0.4).toFixed(2);
    au.play().catch(function () { dstat('Нажмите ещё раз, чтобы включить звук'); }); return dstat('Подключаемся…');
  }
  if (au.paused) au.play().catch(function () {});
  if (au.readyState < 3 || au.seeking) return;
  var d = au.currentTime - target, a = Math.abs(d);
  if (a > 0.35) { au.currentTime = target + 0.25; au.playbackRate = 1; }
  else if (a > 0.03) au.playbackRate = 1 - Math.max(-0.06, Math.min(0.06, d * 0.6));
  else au.playbackRate = 1;
  dstat(a < 0.08 ? 'Синхронно с колонкой — можно танцевать' : 'Подстраиваемся под колонку…');
}
$('disco').onclick = function () {
  disco = !disco; $('disco').classList.toggle('on', disco); $('dt').textContent = disco ? 'Слушаете в наушниках' : 'Слушать в наушниках';
  if (disco) { au.removeAttribute('data-id'); sync(); } else { au.pause(); dstat('Тихая дискотека: та же музыка в ваших наушниках, синхронно с колонкой'); }
};
function poll() {
  return api('state').then(function (s) {
    var nid = S && S.now ? S.now.id : null; S = s;
    var k = JSON.stringify(s.up); if (k !== upKey) { upKey = k; drawQueue(); }
    drawNow(); $('gs').textContent = (s.bass ? '🔊 Раскалбас · басы +' + s.bass + ' дБ' + (s.guests ? ' · ' : '') : '') + (s.guests ? 'гостей: ' + s.guests : '');
    $('disco').hidden = !s.disco; if (!s.disco && disco) $('disco').onclick();
    if (s.now && s.now.id !== nid) sync();
  }).catch(function (e) { if (e === 404) location.reload(); });
}
setInterval(function () { var n = S && S.now; $('pb').firstChild.style.width = n && n.dur ? Math.min(100, hostPos() / n.dur * 100) + '%' : '0'; }, 250);
setInterval(sync, 400); setInterval(poll, 1500); setInterval(function () { if (name) api('hello', {}).catch(function () {}); }, 30000);
clock().then(poll); if (name) api('hello', {}).catch(function () {}); else ask();
document.addEventListener('visibilitychange', function () { if (!document.hidden) clock().then(poll); });
</script></body></html>`;
async function party(req, res, u) {
  const [, , tok, what = '', arg = ''] = u.pathname.split('/');
  const hdr = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
  if (!partyTok || tok !== partyTok) { res.writeHead(404, { ...hdr, 'Content-Type': 'text/html; charset=utf-8' }); return res.end(loc(PARTY_OVER)); }
  if (!what) { res.writeHead(200, { ...hdr, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'" }); return res.end(loc(PARTY_HTML)); }
  const J = (s, o) => { res.writeHead(s, { ...hdr, 'Content-Type': 'application/json; charset=utf-8' }); res.end(typeof o === 'string' ? o : JSON.stringify(o)); };
  if (what === 'time') return J(200, { t: Date.now() });
  if (what === 'state') return J(200, partyState);
  if (!['search', 'cover', 'audio', 'add', 'vote', 'hello'].includes(what)) return J(404, {});
  let body = null;
  if (req.method === 'POST') { const ch = []; let n = 0; for await (const c of req) { if ((n += c.length) > 4096) return J(413, {}); ch.push(c); } body = Buffer.concat(ch); }
  if (!win || win.isDestroyed() || !rendererReady) return J(503, {});
  const rid = ++ridSeq;
  const r = await new Promise(resolve => {
    waiting.set(rid, resolve);
    win.webContents.send('share-req', { rid, party: true, method: req.method === 'POST' ? 'POST' : 'GET', path: '/party/' + what + '/' + arg,
      q: (u.searchParams.get('q') || '').slice(0, 80), range: String(req.headers.range || '').slice(0, 60), body: body && body.length ? body : null });
    setTimeout(() => { if (waiting.delete(rid)) resolve({ status: 504 }); }, 30e3);
  });
  const data = r.data ? Buffer.from(r.data) : Buffer.alloc(0), h = { ...hdr, 'Content-Type': r.type || 'application/octet-stream', 'Content-Length': data.length };
  if (r.total != null) { h['Accept-Ranges'] = 'bytes'; if (r.status === 206) h['Content-Range'] = `bytes ${r.start}-${r.start + data.length - 1}/${r.total}`; else if (r.status === 416) h['Content-Range'] = `bytes */${r.total}`; }
  res.writeHead(r.status || 200, h); res.end(data);
}

/* ---------- Глобальные горячие клавиши ----------
   Работают поверх других окон (игра, браузер). Сочетания задаются в настройках MyTunes, хранятся на странице. */
/* «Сейчас играет» для игр (мод MyTunes для Minecraft и другие оверлеи): только чтение и только с этого компьютера.
   GET http://127.0.0.1:47811/now-playing — трек, пауза, позиция; GET /lyrics — строки текста с временем (сдвиг уже учтён).
   Слушает только 127.0.0.1. Запросы браузерных страниц (заголовки Origin / Sec-Fetch-Site) и чужой Host отклоняются —
   сайт в браузере не узнает, что вы слушаете. Выключается в настройках («Для игр: что сейчас играет»). */
const NP_PORT = +process.env.MYTUNES_NP_PORT || (process.env.MYTUNES_PROFILE ? 0 : 47811); // в тестах с отдельным профилем — только по явному порту
const GameNP = {
  srv: null, st: null, at: 0, lyr: null, lyrId: '',
  set(d) {
    if (!d || typeof d !== 'object') return;
    if ('lyrics' in d) { this.lyr = d.lyrics && Array.isArray(d.lyrics.lines) ? { synced: !!d.lyrics.synced, lines: d.lyrics.lines.slice(0, 2000) } : null; this.lyrId = String(d.lyrKey || ''); }
    const { lyrics, ...st } = d; this.st = st; this.at = Date.now();
  },
  now() {
    const s = this.st, ver = app.getVersion();
    if (!s || !s.id) return { app: 'MyTunes', version: ver, state: 'stopped', track: null };
    const pos = s.playing ? Math.min(s.dur || Infinity, (s.pos || 0) + (Date.now() - this.at) / 1000 * (s.rate || 1)) : (s.pos || 0);
    return { app: 'MyTunes', version: ver, state: s.playing ? 'playing' : 'paused', pos: Math.round(pos * 1000) / 1000, rate: s.rate || 1,
      track: { id: s.id, title: s.title || '', artist: s.artist || '', album: s.album || '', duration: s.dur || 0 },
      lyrics: this.lyr ? { key: this.lyrId, synced: this.lyr.synced, count: this.lyr.lines.length } : null };
  },
  enable(on) {
    if (on && !this.srv && NP_PORT) {
      const srv = http.createServer((req, res) => {
        const host = String(req.headers.host || '');
        if (req.headers.origin || req.headers['sec-fetch-site'] || !/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host)) { res.writeHead(403); return res.end(); }
        if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
        const p = new URL(req.url, 'http://127.0.0.1').pathname;
        const body = p === '/now-playing' ? this.now() : p === '/lyrics' ? { key: this.lyrId, ...(this.lyr || { synced: false, lines: [] }) } : null;
        if (!body) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body));
      });
      srv.on('error', e => { console.warn('now-playing:', e.message); if (this.srv === srv) this.srv = null; });
      srv.listen(NP_PORT, '127.0.0.1'); this.srv = srv;
    } else if (!on && this.srv) { this.srv.close(); this.srv = null; }
    return !!this.srv;
  },
};
/* Discord: «Слушает MyTunes» — Rich Presence через локальный канал запущенного Discord (discord-ipc-0…9), без библиотек.
   Кадр: код операции (int32 LE) + длина (int32 LE) + JSON. 0 — знакомство, 1 — команда/событие, 2 — закрыть, 3/4 — ping/pong. */
const Discord = {
  id: '', st: null, sock: null, busy: false, ready: false, buf: Buffer.alloc(0), timer: null, sendT: null, sentAt: 0, sent: '', sentStart: 0, err: '', nonce: 0,
  pipe(n) { if (process.env.MYTUNES_DISCORD_PIPE) return process.env.MYTUNES_DISCORD_PIPE + n; // для тестов — свой канал, не настоящий Discord
    return process.platform === 'win32' ? '\\\\?\\pipe\\discord-ipc-' + n : path.join(process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || '/tmp', 'discord-ipc-' + n); },
  frame(op, o) { const j = Buffer.from(JSON.stringify(o)), h = Buffer.alloc(8); h.writeInt32LE(op, 0); h.writeInt32LE(j.length, 4); return Buffer.concat([h, j]); },
  status() { return { on: !!this.id, ready: this.ready, err: this.err }; },
  set(st) {
    const id = st && /^\d{15,22}$/.test(String(st.id || '')) ? String(st.id) : '';
    if (id !== this.id) { this.close(); this.id = id; this.err = ''; this.sent = ''; }
    this.st = st || null; if (!this.id) return;
    if (this.ready) this.queue(); else this.connect();
  },
  connect(n = 0) {
    if (!this.id || this.sock || (this.busy && !n)) return; this.busy = true;
    if (n > 9) { this.busy = false; this.err = T('Discord не запущен'); return this.later(); }
    const s = nodeNet.createConnection(this.pipe(n)); let ok = false;
    s.on('connect', () => { ok = true; this.busy = false; this.sock = s; this.buf = Buffer.alloc(0); s.write(this.frame(0, { v: 1, client_id: this.id })); });
    s.on('data', d => this.read(d));
    s.on('error', () => {});
    s.on('close', () => { if (!ok) return this.connect(n + 1); if (this.sock === s) { this.sock = null; this.ready = false; this.sent = ''; this.later(); } });
  },
  later() { clearTimeout(this.timer); if (this.id) this.timer = setTimeout(() => this.connect(), 20e3); },
  close() { clearTimeout(this.timer); clearTimeout(this.sendT); const s = this.sock; this.sock = null; this.ready = false; this.sent = '';
    if (s) { try { s.write(this.frame(2, {})); } catch {} s.destroy(); } },
  read(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 8) { const op = this.buf.readInt32LE(0), len = this.buf.readInt32LE(4); if (this.buf.length < 8 + len) break;
      const body = this.buf.subarray(8, 8 + len); this.buf = this.buf.subarray(8 + len); let m = {}; try { m = JSON.parse(body.toString('utf8')); } catch {}
      if (op === 3) { try { this.sock.write(this.frame(4, m)); } catch {} continue; }
      if (op === 2) { this.err = m.code === 4000 || /client/i.test(m.message || '') ? T('Неверный ID приложения Discord') : (m.message || T('Discord закрыл соединение')); const s = this.sock; this.sock = null; this.ready = false; s?.destroy(); if (!/ID/.test(this.err)) this.later(); return; }
      if (m.evt === 'READY') { this.ready = true; this.err = ''; this.queue(); }
      else if (m.evt === 'ERROR') this.err = m.data?.message || T('ошибка Discord'); }
  },
  // Discord разрешает ~5 обновлений за 20 с: собираем изменения и шлём не чаще раза в 4 с
  queue() { clearTimeout(this.sendT); this.sendT = setTimeout(() => this.push(), Math.max(300, 4000 - (Date.now() - this.sentAt))); },
  push() {
    if (!this.ready || !this.sock) return; const t = this.st, cut = (v, n = 128) => { v = String(v || '').trim(); return v.length < 2 ? (v + '  ').slice(0, 2) : v.slice(0, n); };
    let act = null;
    if (t && t.playing && t.title) { const now = Date.now(), rate = t.rate > 0 ? t.rate : 1, start = Math.round(now - (t.pos || 0) * 1000 / rate);
      act = { type: 2, details: cut(t.title), ...(t.artist ? { state: cut(t.artist) } : {}), assets: { large_image: t.img || 'https://raw.githubusercontent.com/KnpSrb/mytunes/feature/v1.2-lyrics-smart-updates/build/icon.png', large_text: cut(t.album || 'MyTunes') },
        timestamps: t.time === false ? undefined : t.dur > 0 && isFinite(t.dur) ? { start, end: Math.round(start + t.dur * 1000 / rate) } : { start } }; }
    // не слать то же самое: сравниваем без времени, а время — с допуском 3 с (перемотка сдвигает начало)
    const key = JSON.stringify(act && { ...act, timestamps: undefined }), st0 = act?.timestamps ? act.timestamps.start : 0;
    if (key === this.sent && Math.abs(st0 - this.sentStart) < 2500) return; this.sent = key; this.sentStart = st0; this.sentAt = Date.now();
    try { this.sock.write(this.frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: act }, nonce: String(++this.nonce) })); } catch {}
  },
};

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
    backgroundColor: '#181818', title: T('MyTunes — мини-плеер'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') },
  });
  mini.setAlwaysOnTop(true, 'floating');
  mini.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mini.webContents.on('will-navigate', e => e.preventDefault());
  mini.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(loc(MINI_HTML)));
  mini.once('ready-to-show', () => { mini.showInactive(); mini.webContents.send('mini-state', miniState); });
  mini.webContents.on('did-finish-load', () => { if (mini && !mini.isDestroyed()) mini.webContents.send('mini-state', miniState); }); // после смены языка страница перезагружается
  mini.on('moved', () => { try { const [x, y] = mini.getPosition(); fs.writeFileSync(MINI_FILE(), JSON.stringify({ x, y })); } catch {} });
  mini.on('closed', () => { mini = null; if (win && !win.isDestroyed()) win.webContents.send('mini', false); });
  if (win && !win.isDestroyed()) { win.webContents.send('mini', true); if (win.isVisible() && !win.isMinimized()) win.minimize(); }
  return true;
}
app.on('will-quit', () => { globalShortcut.unregisterAll(); Discord.close(); GameNP.enable(false); });

/* ---------- Фоновый режим (домашний сервер на мини-ПК) ----------
   Запуск вместе с Windows без окна, значок в трее, закрытие окна сворачивает в трей.
   Синхронизация (если включена) работает всё время — телефон, ТВ и другие компьютеры
   синхронизируются через этот компьютер. Настройка хранится в userData/background.json. */
const BG_FILE = () => path.join(app.getPath('userData'), 'background.json');
const exePath = () => process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
let bgOn = false, tray = null, quitting = false, psb = null;
try { bgOn = !!JSON.parse(fs.readFileSync(BG_FILE(), 'utf8')).on; } catch {}
try { const l = JSON.parse(fs.readFileSync(LANG_FILE(), 'utf8')).lang; if (l === 'en' || l === 'ru') LANG = l; } catch {}
const startHidden = process.argv.includes('--background');

async function applyBackground() {
  if (app.isPackaged && !DEMO) app.setLoginItemSettings({ openAtLogin: bgOn, path: exePath(), args: ['--background'] });
  if (bgOn && psb === null) psb = powerSaveBlocker.start('prevent-app-suspension');
  if (!bgOn && psb !== null) { powerSaveBlocker.stop(psb); psb = null; }
  if (bgOn && !tray) {
    let icon; try { icon = await app.getFileIcon(exePath(), { size: 'small' }); } catch {}
    tray = new Tray(icon || require('electron').nativeImage.createEmpty());
    tray.setToolTip(T('MyTunes — работает в фоне'));
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: T('Открыть MyTunes'), click: showWindow },
      { label: T('Мини-плеер'), click: () => toggleMini() },
      { type: 'separator' },
      { label: T('Выход'), click: () => { quitting = true; app.quit(); } },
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
  ipcMain.on('lang', (e, l) => { if (win && e.sender === win.webContents) setLang(l); });
  ipcMain.handle('host', () => os.hostname()); // имя компьютера — для списка устройств (пульт)
  ipcMain.handle('ready', () => { rendererReady = true; const p = pending; pending = []; return readFiles(p); });
  ipcMain.handle('update-check', () => checkUpdates());
  ipcMain.handle('update-install', () => { if (updater) updater.quitAndInstall(); });
  ipcMain.handle('share-start', (_e, opt) => startShare(opt || {}));
  ipcMain.handle('share-stop', () => stopShare());
  // вечеринка: ключ ссылки и состояние для гостей задаёт только главное окно
  ipcMain.handle('party-set', (e, tok) => { if (!win || e.sender !== win.webContents) return false; partyTok = /^[0-9a-f]{32}$/.test(tok || '') ? tok : null; if (!partyTok) partyState = '{}'; return true; });
  ipcMain.handle('live-set', (e, tok) => { if (!win || e.sender !== win.webContents) return false; const t = /^[0-9a-f]{32}$/.test(tok || '') ? tok : null; if (!t) liveStop(); liveTok = t; return true; });
  ipcMain.on('live-chunk', (e, id, buf) => {
    if (!win || e.sender !== win.webContents) return; const r = liveClients.get(id); if (!r || !buf) return;
    if (r.writableLength > 4e6) { liveClients.delete(id); r.destroy(); win.webContents.send('live-leave', id); return; } // телевизор не успевает — отключаем
    r.write(Buffer.from(buf));
  });
  ipcMain.on('party-state', (e, s) => { if (win && e.sender === win.webContents && typeof s === 'string' && s.length < 3e5) partyState = s; });
  ipcMain.on('share-res', (_e, rid, r) => { const f = waiting.get(rid); if (f) { waiting.delete(rid); f(r); } });
  ipcMain.handle('open-url', (_e, url) => { if (/^https:\/\/(github\.com|knpsrb\.github\.io)\//.test(url)) shell.openExternal(url); });
  ipcMain.handle('hotkeys', (_e, map) => setHotkeys(map));
  ipcMain.on('discord', (e, st) => { if (win && e.sender === win.webContents && (!st || typeof st === 'object')) Discord.set(st); });
  ipcMain.handle('discord-status', () => Discord.status());
  ipcMain.on('np-state', (e, d) => { if (win && e.sender === win.webContents) GameNP.set(d); });
  ipcMain.handle('np-enable', (e, on) => win && e.sender === win.webContents ? GameNP.enable(!!on) : false);
  // картинка итогов в буфер обмена (не зависит от фокуса окна, в отличие от navigator.clipboard)
  ipcMain.handle('copy-image', (e, buf) => { if (!win || e.sender !== win.webContents || !buf || buf.byteLength > 2e7) return false; const im = nativeImage.createFromBuffer(Buffer.from(buf)); if (im.isEmpty()) return false; clipboard.writeImage(im); return true; });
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
