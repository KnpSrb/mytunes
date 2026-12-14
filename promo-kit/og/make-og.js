// Перерисовать site/og.png и site/og-en.png: npx electron promo-kit/og/make-og.js (из корня репозитория)
const { app, BrowserWindow } = require('electron');
const path = require('path'), fs = require('fs');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1200, height: 630, show: false, useContentSize: true, webPreferences: { offscreen: false } });
  for (const [src, dst] of [['og.html', 'og.png'], ['og-en.html', 'og-en.png']]) { // русская и английская картинки превью
    await w.loadFile(path.join(__dirname, src));
    await new Promise(r => setTimeout(r, 800));
    const img = await w.webContents.capturePage({ x: 0, y: 0, width: 1200, height: 630 });
    const out = path.join(__dirname, '..', '..', 'site', dst);
    fs.writeFileSync(out, img.resize({ width: 1200, height: 630 }).toPNG());
    console.log('saved', out, img.getSize());
  }
  app.quit();
});
