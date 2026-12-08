const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const { chromium } = require('playwright');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static('public'));

let browser, page;

async function initBrowser() {
  browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  page = await context.newPage();
  await page.goto('https://www.google.com');
}

initBrowser();

wss.on('connection', (ws) => {
  const interval = setInterval(async () => {
    if (!page || page.isClosed()) return;
    try {
      const img = await page.screenshot({ type: 'jpeg', quality: 50 });
      ws.send(JSON.stringify({ type: 'frame', data: img.toString('base64') }));
    } catch (e) {}
  }, 500);

  ws.on('message', async (msg) => {
    const cmd = JSON.parse(msg);
    if (!page) return;
    if (cmd.type === 'click') {
      await page.mouse.click(cmd.x, cmd.y);
    } else if (cmd.type === 'type') {
      await page.keyboard.type(cmd.text);
    } else if (cmd.type === 'press') {
      await page.keyboard.press(cmd.key);
    } else if (cmd.type === 'goto') {
      await page.goto(cmd.url, { waitUntil: 'domcontentloaded' });
    }
  });

  ws.on('close', () => clearInterval(interval));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Running on', PORT));
