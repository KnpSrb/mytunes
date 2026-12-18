// Мост между страницей и Electron: только нужные функции, без доступа к Node.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mtApp', {
  version: () => ipcRenderer.invoke('version'),
  // язык интерфейса (Настройки → Язык): трей, мини-плеер, страница гостей вечеринки
  setLang: l => ipcRenderer.send('lang', l),
  host: () => ipcRenderer.invoke('host'),
  // страница готова — вернуть файлы, с которыми приложение было запущено
  ready: () => ipcRenderer.invoke('ready'),
  check: () => ipcRenderer.invoke('update-check'),
  install: () => ipcRenderer.invoke('update-install'),
  openUrl: url => ipcRenderer.invoke('open-url', url),
  onOpenFiles: cb => ipcRenderer.on('open-files', (_e, list) => cb(list)),
  onUpdate: cb => ipcRenderer.on('update', (_e, u) => cb(u)),
  // перенос по Wi‑Fi: сервер в main.js, данные отдаёт страница
  shareStart: opt => ipcRenderer.invoke('share-start', opt),
  shareStop: () => ipcRenderer.invoke('share-stop'),
  onShareReq: cb => ipcRenderer.on('share-req', (_e, q) => cb(q)),
  shareRespond: (rid, res) => ipcRenderer.send('share-res', rid, res),
  // вечеринка: гости открывают страницу по ссылке из QR-кода
  partySet: tok => ipcRenderer.invoke('party-set', tok),
  partyState: s => ipcRenderer.send('party-state', s),
  liveSet: tok => ipcRenderer.invoke('live-set', tok),
  liveChunk: (id, buf) => ipcRenderer.send('live-chunk', id, buf),
  onLive: cb => { ipcRenderer.on('live-join', (_e, id) => cb('join', id)); ipcRenderer.on('live-leave', (_e, id) => cb('leave', id)); },
  // фоновый режим (домашний сервер): запуск с Windows, трей
  bgGet: () => ipcRenderer.invoke('bg-get'),
  bgSet: on => ipcRenderer.invoke('bg-set', on),
  // глобальные горячие клавиши (поверх других окон) и мини-плеер
  hotkeys: map => ipcRenderer.invoke('hotkeys', map),
  // статус «Слушает MyTunes» в Discord
  discord: st => ipcRenderer.send('discord', st),
  discordStatus: () => ipcRenderer.invoke('discord-status'),
  // «Сейчас играет» для игр (127.0.0.1:47811)
  nowPlaying: d => ipcRenderer.send('np-state', d),
  nowPlayingEnable: on => ipcRenderer.invoke('np-enable', on),
  copyImage: buf => ipcRenderer.invoke('copy-image', buf),
  onHotkey: cb => ipcRenderer.on('hotkey', (_e, a) => cb(a)),
  mini: on => ipcRenderer.invoke('mini', on),
  onMiniOpen: cb => ipcRenderer.on('mini', (_e, on) => cb(on)),
  miniPush: d => ipcRenderer.send('mini-state', d),
  onMini: cb => ipcRenderer.on('mini-state', (_e, d) => cb(d)),
  miniCmd: c => ipcRenderer.send('mini-cmd', c),
});
