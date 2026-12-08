const express = require('express');
const { chromium } = require('playwright');

const app = express();
app.use(express.json({ limit: '2mb' }));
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

    const launchOptions = {
      headless: !process.env.DISPLAY,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-blink-features=AutomationControlled',
        '--window-size=1280,720'
      ]
    };

    if (process.env.PROXY_SERVER) {
      launchOptions.proxy = { server: process.env.PROXY_SERVER };
    }

    browser = await chromium.launch(launchOptions);

    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      ignoreHTTPSErrors: true,
      locale: 'ar-EG',
      timezoneId: 'Africa/Cairo',
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      extraHTTPHeaders: {
        'Accept-Language': 'ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7',
        'Upgrade-Insecure-Requests': '1'
      }
    });

    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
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
  const q = Math.min(95, Math.max(30, Number(req.query.q) || 80));
  busy = true;
  try {
    const buffer = await page.screenshot({ type: 'jpeg', quality: q });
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

  const cmd = req.body || {};
  busy = true;
  try {
    if (cmd.type === 'click' && typeof cmd.x === 'number' && typeof cmd.y === 'number') {
      await page.mouse.click(cmd.x, cmd.y);
    } else if (cmd.type === 'scroll') {
      const dx = Number(cmd.dx) || 0;
      const dy = Number(cmd.dy) || 0;
      await page.mouse.wheel(dx, dy);
    } else if (cmd.type === 'swipe') {
      const steps = Number(cmd.steps) || 10;
      await page.mouse.move(cmd.x1, cmd.y1);
      await page.mouse.down();
      await page.mouse.move(cmd.x2, cmd.y2, { steps });
      await page.mouse.up();
    } else if (cmd.type === 'type' && typeof cmd.text === 'string') {
      await page.keyboard.type(cmd.text, { delay: 15 });
    } else if (cmd.type === 'press' && typeof cmd.key === 'string') {
      await page.keyboard.press(cmd.key);
    } else if (cmd.type === 'goto' && typeof cmd.url === 'string') {
      const target = cmd.url.startsWith('http') ? cmd.url : `https://${cmd.url}`;
      await page.goto(target, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1200);
    } else if (cmd.type === 'restart') {
      await startBrowser();
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  } finally {
    busy = false;
  }
});

async function getPageContext() {
  return await page.evaluate(() => {
    const items = [];
    const els = document.querySelectorAll('a, button, input, textarea, select, [role="button"]');
    els.forEach((el, idx) => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.bottom >= 0 && r.top <= window.innerHeight) {
        items.push({
          id: idx,
          tag: el.tagName.toLowerCase(),
          text: (el.innerText || el.placeholder || el.getAttribute('aria-label') || '').trim().slice(0, 60),
          x: Math.round(r.left + r.width / 2),
          y: Math.round(r.top + r.height / 2)
        });
      }
    });
    return {
      title: document.title,
      url: location.href,
      elements: items.slice(0, 35)
    };
  });
}

async function decideNextStep(goal, ctx, apiKey) {
  if (!apiKey) {
    const urlMatch = goal.match(/https?:\/\/[^\s]+/i);
    if (urlMatch && !ctx.url.includes(urlMatch[0])) {
      return { action: 'goto', url: urlMatch[0], reason: 'فتح الرابط المذكور في الأمر' };
    }
    if (/انزل|اسفل|تحت|scroll down/i.test(goal)) {
      return { action: 'scroll', dy: 500, reason: 'تمرير الصفحة للأسفل' };
    }
    if (/اطلع|اعلى|فوق|scroll up/i.test(goal)) {
      return { action: 'scroll', dy: -500, reason: 'تمرير الصفحة للأعلى' };
    }
    return { action: 'done', reason: 'تم إنهاء الخطوة المباشرة بدون مفتاح AI' };
  }

  const prompt = `أنت وكيل متصفح ذكي. الهدف: "${goal}".
الصفحة الحالية: ${JSON.stringify(ctx)}.
أعد كائن JSON فقط بدون أي شرح إضافي بأحد الأشكال:
{"action":"goto","url":"https://...","reason":"..."}
أو {"action":"click","x":100,"y":200,"reason":"..."}
أو {"action":"type","text":"...","reason":"..."}
أو {"action":"press","key":"Enter","reason":"..."}
أو {"action":"scroll","dy":450,"reason":"..."}
أو {"action":"done","reason":"..."}`;

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      })
    }
  );
  const data = await resp.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const match = rawText.match(/\{[\s\S]*\}/);
  if (!match) return { action: 'done', reason: 'لم يتم استخراج خطوة صالحة' };
  return JSON.parse(match[0]);
}

app.post('/ai-run', async (req, res) => {
  if (!page || page.isClosed()) {
    return res.status(503).json({ ok: false, error: 'المتصفح غير جاهز' });
  }
  const { goal, apiKey, maxSteps = 5 } = req.body || {};
  if (!goal) return res.status(400).json({ ok: false, error: 'اكتب أمراً للذكاء الاصطناعي' });

  const logs = [];
  busy = true;
  try {
    for (let step = 1; step <= Math.min(10, Number(maxSteps) || 5); step++) {
      const ctx = await getPageContext();
      const decision = await decideNextStep(goal, ctx, apiKey);
      logs.push(`خطوة ${step}: ${decision.reason || decision.action}`);

      if (decision.action === 'done') break;
      if (decision.action === 'goto' && decision.url) {
        const target = decision.url.startsWith('http') ? decision.url : `https://${decision.url}`;
        await page.goto(target, { waitUntil: 'networkidle' });
        await page.waitForTimeout(1000);
      } else if (decision.action === 'click' && typeof decision.x === 'number' && typeof decision.y === 'number') {
        await page.mouse.click(decision.x, decision.y);
        await page.waitForTimeout(800);
      } else if (decision.action === 'type' && typeof decision.text === 'string') {
        await page.keyboard.type(decision.text, { delay: 20 });
      } else if (decision.action === 'press' && typeof decision.key === 'string') {
        await page.keyboard.press(decision.key);
        await page.waitForTimeout(800);
      } else if (decision.action === 'scroll') {
        await page.mouse.wheel(0, Number(decision.dy) || 450);
        await page.waitForTimeout(600);
      }
    }
    res.json({ ok: true, logs });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message, logs });
  } finally {
    busy = false;
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Zoma AI Browser running on http://0.0.0.0:${PORT}`);
});