// A small remote control for Chrome, with a video of a QR code in place of the camera.

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

export const CHROME = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find((path) => path && existsSync(path));

/** One 640×480 frame of a badge held at an angle, in the raw video format Chrome accepts. */
function badgeVideo(content) {
  const source = readFileSync(new URL('../sheet/QR.html', import.meta.url), 'utf8');
  const context = vm.createContext({});
  vm.runInContext(source.replace(/<\/?script>/g, ''), context);
  const code = context.qrcode(0, 'M');
  code.addData(content);
  code.make();

  const [width, height, size, angle] = [640, 480, 260, 0.3];
  const modules = code.getModuleCount();
  const luma = Buffer.alloc(width * height, 110);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [dx, dy] = [x - width / 2, y - height / 2];
      const u = dx * Math.cos(angle) + dy * Math.sin(angle) + size / 2;
      const v = dy * Math.cos(angle) - dx * Math.sin(angle) + size / 2;
      if (u < -40 || v < -40 || u > size + 40 || v > size + 40) continue;
      const [row, column] = [Math.floor((v / size) * modules), Math.floor((u / size) * modules)];
      const inside = row >= 0 && column >= 0 && row < modules && column < modules;
      luma[y * width + x] = inside && code.isDark(row, column) ? 30 : 225;
    }
  }
  const chroma = Buffer.alloc((width * height) / 2, 128);
  return Buffer.concat([
    Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420\nFRAME\n`), luma, chroma,
  ]);
}

export async function openPhone({ url, camera, withoutReader = false }) {
  const folder = mkdtempSync(join(tmpdir(), 'lunchtally-'));
  const video = join(folder, 'camera.y4m');
  writeFileSync(video, badgeVideo(camera));
  const chrome = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${join(folder, 'profile')}`,
    '--no-first-run', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-video-capture=${video}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  const port = await new Promise((resolve, reject) => {
    let log = '';
    chrome.stderr.on('data', (chunk) => {
      log += chunk;
      const found = log.match(/ws:\/\/[^:]+:(\d+)\//);
      if (found) resolve(found[1]);
    });
    chrome.on('exit', () => reject(new Error(`Chrome closed early: ${log}`)));
  });
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const socket = new WebSocket(pages.find((page) => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));

  let last = 0;
  const waiting = new Map();
  const problems = [];
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Runtime.exceptionThrown') {
      problems.push(message.params.exceptionDetails.exception?.description);
    }
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    last += 1;
    waiting.set(last, ({ result, error }) =>
      (error ? reject(new Error(error.message)) : resolve(result)));
    socket.send(JSON.stringify({ id: last, method, params }));
  });

  const run = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
    return result.value;
  };
  const phone = {
    problems,
    run,
    text: () => run('document.body.innerText'),
    async waitFor(text) {
      for (let tries = 0; tries < 80; tries += 1) {
        if ((await phone.text()).includes(text)) return;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error(`"${text}" never appeared. The page says:\n${await phone.text()}`);
    },
    /** Taps the visible button with exactly this label, at its position on the screen. */
    async tap(label) {
      const point = await run(`(() => {
        const button = [...document.querySelectorAll('button')].find((item) =>
          !item.disabled && [item.innerText.trim(), item.ariaLabel].includes(${JSON.stringify(label)}));
        if (!button) return null;
        button.scrollIntoView({ block: 'nearest' });
        const box = button.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      })()`);
      if (!point) throw new Error(`No button "${label}". The page says:\n${await phone.text()}`);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
      }
    },
    async open(address) {
      await send('Page.navigate', { url: address });
    },
    reload: () => send('Page.reload'),
    async size(width, height) {
      await send('Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: 2, mobile: true });
    },
    async screenshot(file) {
      const { data } = await send('Page.captureScreenshot');
      writeFileSync(file, Buffer.from(data, 'base64'));
    },
    async close() {
      const gone = new Promise((resolve) => chrome.once('exit', resolve));
      // Closing it properly lets Chrome's helpers finish with the folder before it's deleted.
      send('Browser.close').catch(() => {});
      await gone;
      await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        .catch(() => {}); // A leftover temporary folder isn't worth failing a test.
    },
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await phone.size(390, 780);
  await send('Emulation.setUserAgentOverride',
    { userAgent: await run('navigator.userAgent'), acceptLanguage: 'es-MX' });
  if (withoutReader) {
    // iPhones don't have the browser's own QR reader.
    await send('Page.addScriptToEvaluateOnNewDocument',
      { source: 'delete window.BarcodeDetector;' });
  }
  await phone.open(url);
  return phone;
}
