import { chromium } from 'playwright';
import fs from 'fs';

async function testSlow3G() {
  const browser = await chromium.launch({ headless: true });
  
  // Simulate slow 3G: 400ms RTT, 1.6 Mbps down, 768 Kbps up
  const context = await browser.newContext({
    offline: false,
    // We'll use CDP to throttle
  });
  
  const page = await context.newPage();
  
  // Enable CDP session for network throttling
  const client = await page.context().newCDPSession(page);
  await client.send('Network.enable');
  await client.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 400, // 400ms RTT
    downloadThroughput: 1.6 * 1024 * 1024 / 8, // 1.6 Mbps in bytes/sec
    uploadThroughput: 768 * 1024 / 8, // 768 Kbps in bytes/sec
    connectionType: 'cellular3g'
  });

  const results = {
    timestamp: new Date().toISOString(),
    pages: {}
  };

  // Test pages
  const pages = [
    { name: 'big-screen', path: '/screen', role: 'public' },
    { name: 'login', path: '/login', role: 'public' },
    // Note: protected pages need auth, so we'll test what we can
  ];

  for (const { name, path, role } of pages) {
    console.log(`Testing ${name} (${path})...`);
    
    const startTime = Date.now();
    let firstContentfulPaint = 0;
    let domContentLoaded = 0;
    let loadEvent = 0;
    let totalBytes = 0;
    let jsBytes = 0;
    let cssBytes = 0;
    let requests = 0;
    let errors = [];

    // Listen for performance metrics
    page.on('response', response => {
      const url = response.url();
      const headers = response.headers();
      const contentLength = headers['content-length'] ? parseInt(headers['content-length']) : 0;
      totalBytes += contentLength;
      requests++;
      
      if (url.endsWith('.js') || url.includes('.js?')) jsBytes += contentLength;
      if (url.endsWith('.css') || url.includes('.css?')) cssBytes += contentLength;
    });

    page.on('pageerror', error => {
      errors.push(error.message);
    });

    page.on('console', msg => {
      if (msg.type() === 'error') {
        errors.push(msg.text());
      }
    });

    try {
      const response = await page.goto(`http://localhost:5173${path}`, {
        waitUntil: 'networkidle',
        timeout: 120000 // 2 minutes for slow 3G
      });

      const navTiming = await page.evaluate(() => {
        const timing = performance.getEntriesByType('navigation')[0];
        return {
          domContentLoaded: timing.domContentLoadedEventEnd - timing.navigationStart,
          loadEvent: timing.loadEventEnd - timing.navigationStart,
          responseStart: timing.responseStart - timing.navigationStart,
          domInteractive: timing.domInteractive - timing.navigationStart
        };
      });

      // Get paint timing
      const paintTiming = await page.evaluate(() => {
        const paints = performance.getEntriesByType('paint');
        return paints.map(p => ({ name: p.name, startTime: p.startTime }));
      });

      const fcp = paintTiming.find(p => p.name === 'first-contentful-paint');
      if (fcp) firstContentfulPaint = fcp.startTime;

      domContentLoaded = navTiming.domContentLoaded;
      loadEvent = navTiming.loadEvent;

      const elapsed = Date.now() - startTime;

      results.pages[name] = {
        path,
        role,
        success: true,
        totalTimeMs: elapsed,
        firstContentfulPaintMs: Math.round(firstContentfulPaint),
        domContentLoadedMs: Math.round(domContentLoaded),
        loadEventMs: Math.round(loadEvent),
        totalBytes,
        jsBytes,
        cssBytes,
        requests,
        errors: errors.length > 0 ? errors : undefined
      };

      console.log(`  ✓ ${name}: ${elapsed}ms total, FCP: ${firstContentfulPaint}ms, DOM: ${domContentLoaded}ms, Load: ${loadEvent}ms`);
      console.log(`    ${totalBytes} bytes (${(totalBytes/1024).toFixed(1)} KB), ${requests} requests`);
      console.log(`    JS: ${(jsBytes/1024).toFixed(1)} KB, CSS: ${(cssBytes/1024).toFixed(1)} KB`);

    } catch (error) {
      results.pages[name] = {
        path,
        role,
        success: false,
        error: error.message,
        totalTimeMs: Date.now() - startTime
      };
      console.log(`  ✗ ${name}: ${error.message}`);
    }
  }

  await browser.close();

  // Save results
  fs.writeFileSync('slow-3g-results.json', JSON.stringify(results, null, 2));
  console.log('\nResults saved to slow-3g-results.json');
  
  return results;
}

testSlow3G().catch(console.error);