import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PREVIEW_PORT = 4173;
const CDP_PORT = 9229;
const BASE_URL = `http://127.0.0.1:${PREVIEW_PORT}`;
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PROF_DIR = path.join(process.cwd(), '.cache', 'chrome-e2e-prof');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForHttp(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (msg) => {
      const data = JSON.parse(msg.data.toString());
      if (data.id && this.pending.has(data.id)) {
        const { resolve, reject } = this.pending.get(data.id);
        this.pending.delete(data.id);
        if (data.error) reject(new Error(data.error.message));
        else resolve(data.result);
      } else if (data.method) {
        this.events.push(data);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text ||
          'Evaluation error'
      );
    }
    return res.result?.value;
  }

  close() {
    this.ws.close();
  }
}

async function run() {
  fs.rmSync(PROF_DIR, { recursive: true, force: true });
  fs.mkdirSync(PROF_DIR, { recursive: true });

  const vite = spawn(
    process.platform === 'win32' ? 'cmd.exe' : 'npx',
    process.platform === 'win32'
      ? ['/c', 'npx', 'vite', 'preview', '--port', String(PREVIEW_PORT), '--strictPort', '--host', '127.0.0.1']
      : ['vite', 'preview', '--port', String(PREVIEW_PORT), '--strictPort', '--host', '127.0.0.1'],
    { stdio: 'ignore' }
  );

  let chrome;
  let cdp;

  try {
    await waitForHttp(`${BASE_URL}/login`);

    chrome = spawn(
      CHROME_PATH,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${PROF_DIR}`,
        `${BASE_URL}/login`,
      ],
      { stdio: 'ignore' }
    );

    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/list`);
    let targets = [];
    for (let i = 0; i < 20; i++) {
      targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      if (targets.some((t) => t.type === 'page' && t.webSocketDebuggerUrl)) break;
      await sleep(200);
    }
    const pageTarget = targets.find((t) => t.type === 'page');
    assert.ok(pageTarget, 'No Chrome page target found');

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');

    // Wait for initial load & React render
    await sleep(1500);

    const consoleErrors = [];
    for (const ev of cdp.events) {
      if (ev.method === 'Runtime.exceptionThrown') {
        consoleErrors.push(ev.params?.exceptionDetails?.text || 'Runtime exception');
      }
    }
    assert.equal(consoleErrors.length, 0, `Unexpected runtime errors: ${consoleErrors.join('; ')}`);

    // 1. Verify Service Worker & Manifest & CacheStorage
    const pwaState = await cdp.evaluate(`(async () => {
      const reg = await navigator.serviceWorker.ready;
      const cacheNames = await caches.keys();
      let shellUrls = [];
      for (const name of cacheNames) {
        const c = await caches.open(name);
        const reqs = await c.keys();
        shellUrls.push(...reqs.map(r => new URL(r.url).pathname));
      }
      const manifestLink = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
      const mRes = await fetch('/manifest.webmanifest');
      const manifest = await mRes.json();
      const lsKeys = Object.keys(localStorage);
      return {
        swActive: Boolean(reg.active),
        swScope: reg.scope,
        cacheNames,
        shellUrls,
        manifestLink,
        manifestName: manifest.name,
        manifestDisplay: manifest.display,
        iconCount: manifest.icons?.length || 0,
        lsKeys,
      };
    })()`);

    assert.equal(pwaState.swActive, true, 'Service worker did not activate');
    assert.ok(pwaState.cacheNames.some((c) => c.startsWith('repz-shell-')), 'Missing shell cache');
    assert.ok(pwaState.shellUrls.includes('/index.html'), 'Missing /index.html in shell cache');
    assert.equal(pwaState.manifestLink, '/manifest.webmanifest');
    assert.equal(pwaState.manifestName, 'Repz');
    assert.equal(pwaState.manifestDisplay, 'standalone');
    assert.equal(pwaState.iconCount, 4);
    assert.equal(
      pwaState.lsKeys.some((k) => k.startsWith('repz_students_cache_') || k.startsWith('repz_attendance_sessions_')),
      false,
      'Sensitive PII cache keys found in localStorage'
    );

    // 2. Verify Protected Routes redirect unauthenticated users to /login
    for (const protectedPath of ['/dashboard', '/attendance', '/students', '/settings', '/admin']) {
      await cdp.send('Page.navigate', { url: `${BASE_URL}${protectedPath}` });
      await sleep(800);
      const currentPath = await cdp.evaluate('window.location.pathname');
      assert.equal(currentPath, '/login', `Protected route ${protectedPath} failed to redirect to /login`);
    }

    // 3. Verify Offline Shell + Offline Banner + Reconnect Recovery
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await cdp.evaluate(`window.dispatchEvent(new Event('offline'))`);
    await sleep(300);

    const offlineText = await cdp.evaluate('document.body.innerText');
    assert.match(offlineText, /You are offline/i, 'Offline banner did not render when offline');
    assert.match(offlineText, /Retry/i, 'Offline Retry button missing');

    // Reload while offline — SW must serve cached app shell
    await cdp.send('Page.reload', { ignoreCache: false });
    await sleep(1200);
    const offlineShellBody = await cdp.evaluate('document.body.innerText');
    assert.match(offlineShellBody, /Class Representative/i, 'App shell did not load offline from SW');

    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await cdp.evaluate(`window.dispatchEvent(new Event('online'))`);
    await sleep(300);

    // 4. Verify Responsive Layout across ALL 11 required widths on live rendered app
    const widths = [320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440, 1920];
    const viewportReport = [];

    for (const w of widths) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: w,
        height: 844,
        deviceScaleFactor: 1,
        mobile: w < 768,
      });
      await sleep(120);
      const metrics = await cdp.evaluate(`(() => {
        const scrollWidth = document.documentElement.scrollWidth;
        const innerWidth = window.innerWidth;
        const btn = document.querySelector('button[type="submit"]');
        const btnRect = btn ? btn.getBoundingClientRect() : null;
        return {
          scrollWidth,
          innerWidth,
          overflowX: scrollWidth > innerWidth,
          submitHeight: btnRect ? Math.round(btnRect.height) : 0,
          submitVisible: btnRect ? (btnRect.left >= 0 && btnRect.right <= innerWidth) : false,
        };
      })()`);
      assert.equal(metrics.overflowX, false, `Horizontal overflow at ${w}px (${metrics.scrollWidth} > ${metrics.innerWidth})`);
      assert.ok(metrics.submitHeight >= 44, `Touch target height < 44px at ${w}px`);
      assert.equal(metrics.submitVisible, true, `Login button clipped at ${w}px`);
      viewportReport.push({ width: w, ...metrics });
    }

    // 5. Verify Admin toggle & Forgot Password modal open cleanly
    await cdp.evaluate(`document.querySelector('button[aria-label="Repz Logo"]').click()`);
    await sleep(150);
    const adminHeading = await cdp.evaluate(`document.querySelector('h1')?.textContent`);
    assert.equal(adminHeading, 'Administrator');

    await cdp.evaluate(`Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('Forgot password'))?.click()`);
    await sleep(200);
    const modalHeading = await cdp.evaluate(`document.querySelector('[role="dialog"] h2')?.textContent`);
    assert.equal(modalHeading, 'Reset Admin Password');

    console.log(JSON.stringify({
      status: 'PASS',
      pwaState,
      viewportsTested: viewportReport.length,
      overflows: viewportReport.filter((v) => v.overflowX).length,
      protectedRoutesRedirected: 5,
      offlineShellAndBannerVerified: true,
      adminAndRecoveryModalVerified: true,
    }, null, 2));
  } finally {
    cdp?.close();
    if (chrome && !chrome.killed) chrome.kill('SIGKILL');
    if (vite && !vite.killed) vite.kill('SIGKILL');
  }
}

run().catch((err) => {
  console.error('E2E Verification Failed:', err);
  process.exit(1);
});
