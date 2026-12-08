const express = require('express');
const { chromium } = require('playwright');

const app = express();
app.use(express.json());
app.use(express.static('public'));

let browser, page, busy = false;

async function initBrowser() {
  browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  page = await context.newPage();
  await page.goto('https://www.google.com', { waitUntil: 'domcontentloaded' });
}

initBrowser();

app.get('/frame', async (req, res) => {
  if (!page || page.isClosed() || busy) {
    return res.status(204).end();
  }
  busy = true;
  try {
    const img = await page.screenshot({ type: 'jpeg', quality: 45 });
    res.type('image/jpeg').send(img);
  } catch (e) {
    res.status(500).end();
  } finally {
    busy = false;
  }
});

app.post('/action', async (req, res) => {
  if (!page || page.isClosed()) {
    return res.status(500).json({ ok: false });
  }
  const cmd = req.body;
  busy = true;
  try {
    if (cmd.type === 'click') {
      await page.mouse.click(cmd.x, cmd.y);
    } else if (cmd.type === 'type') {
      await page.keyboard.type(cmd.text);
    } else if (cmd.type === 'press') {
      await page.keyboard.press(cmd.key);
    } else if (cmd.type === 'goto') {
      await page.goto(cmd.url, { waitUntil: 'domcontentloaded' });
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  } finally {
    busy = false;
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Running on', PORT));
