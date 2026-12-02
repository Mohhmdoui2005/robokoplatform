const { chromium } = require('playwright');
const fs = require('fs');

async function testSlow3G() {
  const browser = await chromium.launch({ headless: true });
  
  // Simulate slow 3G: 400ms RTT, 1.6 Mbps down, 768 Kbps up
  const context = await browser.newContext({
    offline: false,
  });
  
  const page = await context.newPage();
  
  // Enable CDP session for network throttling and measuring real transferred bytes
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
  ];

  for (const { name, path, role } of pages) {
    console.log(`Testing ${name} (${path})...`);
    
    let totalBytes = 0;
    let jsBytes = 0;
    let cssBytes = 0;
    let requests = 0;
    let errors = [];
    let loadFinished = false;

    // Track transferred bytes via CDP (encodedDataLength = actual bytes on wire)
    client.on('Network.loadingFinished', (params) => {
      const { requestId, encodedDataLength } = params;
      totalBytes += encodedDataLength;
      requests++;
      // We'll classify by URL later via requestWillBeSent
    });

    const requestTypes = new Map(); // requestId -> {url, type}
    
    client.on('Network.requestWillBeSent', (params) => {
      const { requestId, request } = params;
      const url = request.url;
      let type = 'other';
      if (url.endsWith('.js') || url.includes('.js?')) type = 'js';
      else if (url.endsWith('.css') || url.includes('.css?')) type = 'css';
      requestTypes.set(requestId, { url, type });
    });

    client.on('Network.loadingFinished', (params) => {
      const { requestId, encodedDataLength } = params;
      const info = requestTypes.get(requestId);
      if (info) {
        if (info.type === 'js') jsBytes += encodedDataLength;
        else if (info.type === 'css') cssBytes += encodedDataLength;
        requestTypes.delete(requestId);
      }
    });

    page.on('pageerror', error => {
      errors.push(error.message);
    });

    page.on('console', msg => {
      if (msg.type() === 'error') {
        errors.push(msg.text());
      }
    });

    let startTime;
    try {
      startTime = Date.now();
      const response = await page.goto(`http://localhost:5173${path}`, {
        waitUntil: 'networkidle',
        timeout: 180000 // 3 minutes for slow 3G
      });
      const elapsed = Date.now() - startTime;

      // Get paint timing
      const paintTiming = await page.evaluate(() => {
        const paints = performance.getEntriesByType('paint');
        return paints.map(p => ({ name: p.name, startTime: p.startTime }));
      });

      const fcp = paintTiming.find(p => p.name === 'first-contentful-paint');
      const firstContentfulPaint = fcp ? Math.round(fcp.startTime) : 0;

      const navTiming = await page.evaluate(() => {
        const timing = performance.getEntriesByType('navigation')[0];
        return timing ? {
          domContentLoaded: Math.round(timing.domContentLoadedEventEnd - timing.navigationStart),
          loadEvent: Math.round(timing.loadEventEnd - timing.navigationStart),
        } : { domContentLoaded: 0, loadEvent: 0 };
      });

      results.pages[name] = {
        path,
        role,
        success: true,
        totalTimeMs: elapsed,
        firstContentfulPaintMs: firstContentfulPaint,
        domContentLoadedMs: navTiming.domContentLoaded,
        loadEventMs: navTiming.loadEvent,
        totalBytes,
        jsBytes,
        cssBytes,
        requests,
        errors: errors.length > 0 ? errors : undefined
      };

      console.log(`  ✓ ${name}: ${elapsed}ms total, FCP: ${firstContentfulPaint}ms`);
      console.log(`    DOM: ${navTiming.domContentLoaded}ms, Load: ${navTiming.loadEvent}ms`);
      console.log(`    Transferred: ${totalBytes} bytes (${(totalBytes/1024).toFixed(1)} KB), ${requests} requests`);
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