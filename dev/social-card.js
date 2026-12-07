// Draws site/social.png (1280×640) from dev/social-card.html: the picture shown when a link to the
// website is shared, and the one uploaded in the repo's Settings → Social preview.
// Run: node_modules/.bin/electron dev/social-card.js
const path = require('path'); const fs = require('fs');
const { app, BrowserWindow } = require('electron');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 640, show: false, useContentSize: true, webPreferences: { offscreen: true } });
  await win.loadFile(path.join(__dirname, 'social-card.html'));
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode()))).then(() => 0)');
  await new Promise((r) => setTimeout(r, 500));
  const png = (await win.webContents.capturePage({ x: 0, y: 0, width: 1280, height: 640 })).resize({ width: 1280, height: 640 }).toPNG();
  const root = path.join(__dirname, '..');
  fs.writeFileSync(path.join(root, 'site', 'social.png'), png);
  app.exit(0);
});
