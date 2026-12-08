const express = require('express');
const { chromium } = require('playwright');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static('public'));

let browser = null;
let page = null;
let busy = false;
let lastError = '';

async function startBrowser() {
  try {
    if (browser) {
      await browser.close().catch(() => {});
    }
    browser = await chromium.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-blink-features=AutomationControlled'
      ]
    });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      ignoreHTTPSErrors: true,
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    });
    page = await context.newPage();
    page.setDefaultTimeout(20000);

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        console.log('[PAGE CONSOLE ERROR]:', msg.text());
      }
    });
    page.on('pageerror', (err) => {
      console.log('[PAGE ERROR]:', err.message);
    });
    page.on('requestfailed', (req) => {
      console.log('[REQUEST FAILED]:', req.url(), req.failure()?.errorText);
    });

    await page.goto('https://example.com', { waitUntil: 'networkidle' });
    lastError = '';
  } catch (err) {
    lastError = err.message;
  }
}

startBrowser();

app.get('/health', (req, res) => {
  res.json({
    ok: Boolean(page && !page.isClosed()),
    lastError
  });
});

app.get('/frame', async (req, res) => {
  if (!page || page.isClosed()) {
    return res.status(503).send('Browser not ready');
  }
  if (busy) {
    return res.status(204).end();
  }
  busy = true;
  try {
    const buffer = await page.screenshot({ type: 'jpeg', quality: 50 });
    res.setHeader('Cache-Control', 'no-store');
    res.type('image/jpeg').send(buffer);
  } catch (err) {
    res.status(500).send(err.message);
  } finally {
    busy = false;
  }
});

app.post('/action', async (req, res) => {
  if (!page || page.isClosed()) {
    await startBrowser();
  }
  if (!page || page.isClosed()) {
    return res.status(500).json({ ok: false, error: lastError || 'Page unavailable' });
  }

  const { type, x, y, text, key, url } = req.body || {};
  busy = true;
  try {
    if (type === 'click' && typeof x === 'number' && typeof y === 'number') {
      await page.mouse.click(x, y);
    } else if (type === 'type' && typeof text === 'string') {
      await page.keyboard.type(text, { delay: 20 });
    } else if (type === 'press' && typeof key === 'string') {
      await page.keyboard.press(key);
    } else if (type === 'goto' && typeof url === 'string') {
      const target = url.startsWith('http') ? url : `https://${url}`;
      await page.goto(target, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1500);
    } else if (type === 'restart') {
      await startBrowser();
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  } finally {
    busy = false;
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});