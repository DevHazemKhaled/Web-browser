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