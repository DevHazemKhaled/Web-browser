const express = require('express');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PROFILE_DIR = path.join(__dirname, 'zoma-profile');
if (!fs.existsSync(PROFILE_DIR)) {
  fs.mkdirSync(PROFILE_DIR, { recursive: true });
}

let context = null;
let page = null;
let busy = false;
let lastError = '';

async function initBrowser() {
  try {
    if (context) {
      await context.close().catch(() => {});
      context = null;
      page = null;
    }

    const launchOptions = {
      headless: !process.env.DISPLAY,
      viewport: { width: 1366, height: 768 },
      ignoreHTTPSErrors: true,
      locale: 'ar-EG',
      timezoneId: 'Africa/Cairo',
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      extraHTTPHeaders: {
        'Accept-Language': 'ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7',
        'Upgrade-Insecure-Requests': '1',
        'sec-ch-ua': '"Not/A)Brand";v="8", "Chromium";v="126", "Google Chrome";v="126"',
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': '"Windows"'
      },
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-blink-features=AutomationControlled',
        '--disable-infobars',
        '--no-first-run',
        '--no-default-browser-check',
        '--window-size=1366,768'
      ]
    };

    if (process.env.PROXY_SERVER) {
      launchOptions.proxy = { server: process.env.PROXY_SERVER };
    }

    context = await chromium.launchPersistentContext(PROFILE_DIR, launchOptions);

    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      Object.defineProperty(navigator, 'languages', { get: () => ['ar-EG', 'ar', 'en-US', 'en'] });
      Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
      window.chrome = window.chrome || { runtime: {} };
    });

    const pages = context.pages();
    page = pages.length ? pages[0] : await context.newPage();
    page.setDefaultTimeout(25000);

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        console.log('[CONSOLE ERR]:', msg.text());
      }
    });

    page.on('pageerror', (err) => {
      console.log('[PAGE ERR]:', err.message);
    });

    page.on('requestfailed', (req) => {
      console.log('[REQ FAIL]:', req.url(), req.failure()?.errorText || '');
    });

    await page.goto('https://www.google.com', { waitUntil: 'domcontentloaded' });
    lastError = '';
  } catch (err) {
    lastError = err.message;
    console.log('[INIT ERR]:', err.message);
  }
}

initBrowser();

app.get('/status', (req, res) => {
  const ready = Boolean(page && !page.isClosed());
  res.json({
    ok: ready,
    url: ready ? page.url() : '',
    title: '',
    lastError
  });
});

app.get('/frame', async (req, res) => {
  if (!page || page.isClosed()) {
    return res.status(503).send('Initializing');
  }
  if (busy) {
    return res.status(204).end();
  }
  const q = Math.min(95, Math.max(40, Number(req.query.q) || 85));
  busy = true;
  try {
    const img = await page.screenshot({ type: 'jpeg', quality: q });
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.type('image/jpeg').send(img);
  } catch (err) {
    res.status(500).send(err.message);
  } finally {
    busy = false;
  }
});

app.post('/action', async (req, res) => {
  if (!page || page.isClosed()) {
    await initBrowser();
  }
  if (!page || page.isClosed()) {
    return res.status(500).json({ ok: false, error: lastError || 'Browser closed' });
  }

  const cmd = req.body || {};
  busy = true;
  try {
    if (cmd.type === 'click' && typeof cmd.x === 'number' && typeof cmd.y === 'number') {
      await page.mouse.move(cmd.x, cmd.y);
      await page.mouse.click(cmd.x, cmd.y);
    } else if (cmd.type === 'scroll') {
      await page.mouse.wheel(Number(cmd.dx) || 0, Number(cmd.dy) || 0);
    } else if (cmd.type === 'swipe') {
      await page.mouse.move(cmd.x1, cmd.y1);
      await page.mouse.down();
      await page.mouse.move(cmd.x2, cmd.y2, { steps: Number(cmd.steps) || 12 });
      await page.mouse.up();
    } else if (cmd.type === 'key' && typeof cmd.key === 'string') {
      if (cmd.key.length === 1) {
        await page.keyboard.type(cmd.key);
      } else {
        await page.keyboard.press(cmd.key);
      }
    } else if (cmd.type === 'type' && typeof cmd.text === 'string') {
      await page.keyboard.type(cmd.text, { delay: 10 });
    } else if (cmd.type === 'goto' && typeof cmd.url === 'string') {
      let target = cmd.url.trim();
      if (!/^https?:\/\//i.test(target)) {
        target = target.includes('.') && !target.includes(' ')
          ? `https://${target}`
          : `https://www.google.com/search?q=${encodeURIComponent(target)}`;
      }
      await page.goto(target, { waitUntil: 'domcontentloaded' });
    } else if (cmd.type === 'back') {
      await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
    } else if (cmd.type === 'forward') {
      await page.goForward({ waitUntil: 'domcontentloaded' }).catch(() => {});
    } else if (cmd.type === 'reload') {
      await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    } else if (cmd.type === 'restart') {
      await initBrowser();
    }

    res.json({ ok: true, url: page.url() });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  } finally {
    busy = false;
  }
});

async function getInteractiveElements() {
  return await page.evaluate(() => {
    const list = [];
    const nodes = document.querySelectorAll('a, button, input, textarea, select, [role="button"], [contenteditable="true"]');
    nodes.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      if (r.width > 4 && r.height > 4 && r.bottom >= 0 && r.top <= window.innerHeight && r.right >= 0 && r.left <= window.innerWidth) {
        list.push({
          id: i,
          tag: el.tagName.toLowerCase(),
          label: (el.innerText || el.value || el.placeholder || el.getAttribute('aria-label') || '').trim().slice(0, 60),
          x: Math.round(r.left + r.width / 2),
          y: Math.round(r.top + r.height / 2)
        });
      }
    });
    return {
      url: location.href,
      title: document.title,
      elements: list.slice(0, 40)
    };
  });
}

async function askAgent(goal, pageInfo, apiKey) {
  if (!apiKey) {
    const urlMatch = goal.match(/https?:\/\/[^\s]+/i);
    if (urlMatch) {
      return { action: 'goto', url: urlMatch[0], note: 'فتح الرابط المطلوب' };
    }
    if (/انزل|تحت|اسفل|down/i.test(goal)) {
      return { action: 'scroll', dy: 550, note: 'تمرير للأسفل' };
    }
    if (/اطلع|فوق|اعلى|up/i.test(goal)) {
      return { action: 'scroll', dy: -550, note: 'تمرير للأعلى' };
    }
    return { action: 'done', note: 'أدخل مفتاح Gemini API لتنفيذ أوامر معقدة تلقائياً' };
  }

  const prompt = `أنت وكيل متصفح ذكي يقرأ الصفحة وينفذ خطوة واحدة فقط.
الهدف: "${goal}"
معلومات الصفحة: ${JSON.stringify(pageInfo)}

أرجع JSON فقط بدون أي نص إضافي بأحد الأشكال التالية:
{"action":"goto","url":"https://...","note":"..."}
{"action":"click","x":120,"y":240,"note":"..."}
{"action":"type","text":"...","note":"..."}
{"action":"press","key":"Enter","note":"..."}
{"action":"scroll","dy":500,"note":"..."}
{"action":"done","note":"..."}`;

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      })
    }
  );

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return { action: 'done', note: 'تعذر تحليل رد النموذج' };
  }
  return JSON.parse(jsonMatch[0]);
}

app.post('/ai-run', async (req, res) => {
  if (!page || page.isClosed()) {
    return res.status(503).json({ ok: false, error: 'المتصفح غير جاهز' });
  }
  const { goal, apiKey, steps = 6 } = req.body || {};
  if (!goal || !String(goal).trim()) {
    return res.status(400).json({ ok: false, error: 'اكتب أمراً أولاً' });
  }

  const trace = [];
  busy = true;
  try {
    const maxLoop = Math.min(10, Math.max(1, Number(steps) || 6));
    for (let i = 1; i <= maxLoop; i++) {
      const info = await getInteractiveElements();
      const step = await askAgent(goal, info, apiKey);
      trace.push(`${i}. ${step.note || step.action}`);

      if (step.action === 'done') break;
      if (step.action === 'goto' && step.url) {
        const target = /^https?:\/\//i.test(step.url) ? step.url : `https://${step.url}`;
        await page.goto(target, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1000);
      } else if (step.action === 'click' && typeof step.x === 'number' && typeof step.y === 'number') {
        await page.mouse.click(step.x, step.y);
        await page.waitForTimeout(700);
      } else if (step.action === 'type' && typeof step.text === 'string') {
        await page.keyboard.type(step.text, { delay: 15 });
      } else if (step.action === 'press' && typeof step.key === 'string') {
        await page.keyboard.press(step.key);
        await page.waitForTimeout(700);
      } else if (step.action === 'scroll') {
        await page.mouse.wheel(0, Number(step.dy) || 500);
        await page.waitForTimeout(500);
      }
    }
    res.json({ ok: true, trace, url: page.url() });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message, trace });
  } finally {
    busy = false;
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Zoma AI Browser running on http://0.0.0.0:${PORT}`);
});