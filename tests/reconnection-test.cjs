const { chromium } = require('playwright');
const fs = require('fs');

async function testRealtimeReconnection() {
  const browser = await chromium.launch({ headless: true });
  
  const context = await browser.newContext({ offline: false });
  const page = await context.newPage();
  
  const client = await page.context().newCDPSession(page);
  await client.send('Network.enable');
  
  // Track realtime connection state
  let realtimeConnected = false;
  let reconnectAttempts = 0;
  
  page.on('console', msg => {
    if (msg.text().includes('[Realtime:')) {
      console.log(`  [Console] ${msg.text()}`);
    }
  });
  
  page.on('pageerror', error => {
    console.log(`  [Error] ${error.message}`);
  });
  
  console.log('Testing /screen (public big screen)...');
  
  // Start with normal connection
  const startTime = Date.now();
  await page.goto('http://localhost:5173/screen', { waitUntil: 'networkidle', timeout: 60000 });
  const elapsed = Date.now() - startTime;
  console.log(`  ✓ Initial load: ${elapsed}ms`);
  
  // Wait for realtime to connect
  await page.waitForTimeout(3000);
  
  // Now cut the network
  console.log('  → Cutting network (offline)...');
  await client.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  
  // Wait and check if polling starts
  await page.waitForTimeout(5000);
  
  const offlineStatus = await page.evaluate(() => {
    // Check the connection status indicator
    const statusEl = document.querySelector('[class*="LIVE"], [class*="OFFLINE"], [class*="RECONNECTING"]');
    return statusEl ? statusEl.textContent : 'unknown';
  });
  console.log(`  Status during offline: "${offlineStatus}"`);
  
  // Restore network
  console.log('  → Restoring network (online)...');
  await client.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 400,
    downloadThroughput: 1.6 * 1024 * 1024 / 8,
    uploadThroughput: 768 * 1024 / 8,
    connectionType: 'cellular3g'
  });
  
  // Wait for reconnection
  await page.waitForTimeout(5000);
  
  const onlineStatus = await page.evaluate(() => {
    const statusEl = document.querySelector('[class*="LIVE"], [class*="OFFLINE"], [class*="RECONNECTING"]');
    return statusEl ? statusEl.textContent : 'unknown';
  });
  console.log(`  Status after restore: "${onlineStatus}"`);
  
  // Check channel count
  const channelCount = await page.evaluate(() => {
    if (window.__SUPABASE_CHANNELS__) {
      return window.__SUPABASE_CHANNELS__.length;
    }
    return 'unknown';
  });
  console.log(`  Supabase channels: ${channelCount}`);
  
  await browser.close();
  console.log('\n✅ Reconnection test complete');
}

testRealtimeReconnection().catch(console.error);