// Run against a locally served Expo web export: node tests/ui-browser.mjs http://127.0.0.1:8175
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2];
if (!url || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url)) throw Error('Provide a loopback Expo web URL');
const evidence = process.env.UI_EVIDENCE;
const profile = await mkdtemp(join(tmpdir(), 'naikan-chromium-'));
const chromium = spawn(process.env.CHROMIUM ?? 'chromium', ['--headless', '--no-sandbox', '--disable-dev-shm-usage', '--no-proxy-server', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
try {
const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const port = await new Promise((resolve, reject) => {
  chromium.once('error', reject);
  chromium.once('exit', (code) => reject(Error(`Chromium exited: ${code}`)));
  chromium.stderr.on('data', chunk => { const match = String(chunk).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/); if (match) resolve(match[1]); });
});
const [tab] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const socket = new WebSocket(tab.webSocketDebuggerUrl);
await once(socket, 'open');
let id = 0;
const pending = new Map();
const errors = [];
const external = [];
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.id) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(Error(message.error.message)); else resolve(message.result);
  }
  if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map(arg => arg.value ?? arg.description).join(' '));
  if (message.method === 'Fetch.requestPaused') {
    const { request, requestId } = message.params;
    const local = request.url.startsWith(`${url}/`);
    if (!local) external.push(new URL(request.url).origin);
    void cdp(local ? 'Fetch.continueRequest' : 'Fetch.failRequest', local ? { requestId } : { requestId, errorReason: 'BlockedByClient' }).catch(error => { if (error.message !== 'Invalid InterceptionId.') errors.push(error.message); });
  }
};
const cdp = (method, params = {}) => new Promise((resolve, reject) => { pending.set(++id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
const js = async expression => {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
};
const wait = async (predicate, message = predicate) => {
  for (let n = 0; n < 100; n++) { if (await js(predicate)) return; await pause(120); }
  throw Error(`Waited for ${message}: ${await js('document.body.innerText.slice(0, 1200)')}`);
};
const text = phrase => wait(`document.body?.innerText.includes(${JSON.stringify(phrase)})`, phrase);
const click = async name => {
  const selector = `Array.from(document.querySelectorAll('a,button,[role=button]')).find(e=>e.getClientRects().length && (e.getAttribute('aria-label') || e.innerText.trim())===${JSON.stringify(name)})`;
  await wait(`!!(${selector})`, name);
  const { x, y } = await js(`(() => {const e=${selector}; e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};
const screenshot = async name => {
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(evidence, `${name}.png`), Buffer.from(data, 'base64'));
};
const nav = path => cdp('Page.navigate', { url: url + path });
const type = async value => {
  await js(`(() => { const e=document.querySelector('input');e.focus();e.select();})()`);
  await cdp('Input.insertText', { text: value });
};
try {
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Fetch.enable', { patterns: [{ urlPattern: 'http://*' }, { urlPattern: 'https://*' }, { urlPattern: 'ws://*' }, { urlPattern: 'wss://*' }] });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await nav('/'); await text('リポジトリ');
  await wait('document.readyState === "complete" && !!document.querySelector("script[src]")');
  assert.equal(await js('document.querySelectorAll("[role=heading], h1").length > 0'), true);
  assert.equal(await js('document.querySelector("input")?.getAttribute("aria-label")'), '資料を検索');
  assert.equal(await js('!!document.querySelector("[role=tablist]")'), false);
  await screenshot('home-light');
  await type('見つからない語'); await text('一致する資料はありません');
  await type('ＡＰＩ 索引'); await click('API と索引');
  await text('小さな索引のつくり方'); await wait('location.pathname === "/read/local-search"');
  await click('ホーム'); await click('検索を消去'); await click('本棚'); await text('フィクション'); await text('技術');
  await screenshot('bookshelf-light');
  await click('潮の標本'); await click('改訂版'); await click('灯る窓');
  await click('目次'); await click('窓の明かり'); await wait('location.search.includes("anchor=window")');
  await click('文字サイズ'); await click('文字を大きく'); await text('22'); await click('完了');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await screenshot('reader-dark');
  await click('ホーム'); await cdp('Page.reload'); await text('リポジトリ');
  await click('本棚'); await click('潮の標本を続きから読む');
  await text('灯る窓'); await wait('location.pathname === "/read/lighthouse" && location.search === ""');
  // Erase the previous fixture record; the reader must save its restored position anew.
  await js(`(() => {
    const key = 'naikan.synthetic.reading.v1';
    const saved = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify({ ...saved, positions: [] }));
  })()`);
  await click('位置を保存');
  await wait(`JSON.parse(localStorage.getItem('naikan.synthetic.reading.v1')).positions.some(p =>
    p.book === 'lighthouse' && p.edition === 'revised' && p.chapter === 'arrivals' && p.anchor === 'window')`, 'restored edition, chapter and heading saved again');
  await click('文字サイズ'); await text('22'); await click('完了');
  await click('次の章'); await text('朝の汽笛'); await click('前の章'); await text('灯る窓');
  const landing = async (phrase, previous) => {
    const geometry = `(() => {
      const find = value => [...document.querySelectorAll('div,[role=heading],h1,h2,h3')].find(e => !e.children.length && e.textContent.startsWith(value));
      const target = find(${JSON.stringify(phrase)});
      const before = find(${JSON.stringify(previous)});
      const scroller = target && [...document.querySelectorAll('div')].find(e => e.contains(target) && getComputedStyle(e).overflowY === 'auto');
      const controls = [...document.querySelectorAll('[role=button]')].find(e => e.textContent === '目次');
      if (!scroller || !before || !controls) return { missing: {target: !!target, before: !!before, scroller: !!scroller, controls: !!controls}, path: location.pathname, text: document.body.innerText.slice(-450) };
      const top = scroller.getBoundingClientRect().top;
      return { gap: target.getBoundingClientRect().top - top, precedingBottom: before.getBoundingClientRect().bottom - top,
        controlsGap: top - controls.getBoundingClientRect().bottom, maxScroll: scroller.scrollHeight - scroller.clientHeight, scroll: scroller.scrollTop };
    })()`;
    for (let n = 0; n < 35; n++) {
      const g = await js(geometry);
      if (g && Math.abs(g.gap - 10) <= 2 && g.precedingBottom <= 1 && g.controlsGap >= 0 && g.controlsGap <= 2) return;
      await pause(120);
    }
    assert.fail(`Reader did not land below controls for ${phrase}: ${JSON.stringify(await js(geometry))}`);
  };
  for (const [anchor, phrase, previous] of [
    ['tide-2', '汽笛が聞こえたとき', '遠くの汽笛'],
    ['tide-3', '帰りの船に乗る前に', '汽笛が聞こえたとき'],
  ]) {
    await click('ホーム');
    await js(`localStorage.setItem('naikan.synthetic.reading.v1', JSON.stringify({size: 30,
      positions: [{book: 'lighthouse', edition: 'revised', chapter: 'tide', anchor: ${JSON.stringify(anchor)}}]}))`);
    await nav('/'); await text('リポジトリ');
    // The shell is server-rendered; wait for the bookshelf button to handle a tap.
    for (let n = 0; n < 20 && await js('location.pathname === "/"'); n++) {
      await click('本棚');
      await pause(120);
    }
    await text('改訂版 · 朝の汽笛'); await click('潮の標本を続きから読む');
    await landing(phrase, previous);
    await click('文字サイズ'); await click('文字を小さく'); await click('完了');
    await landing(phrase, previous);
    await click('位置を保存');
    assert.equal(await js(`JSON.parse(localStorage.getItem('naikan.synthetic.reading.v1')).positions.at(-1).anchor`), anchor);
  }
  await click('ホーム'); await click('リポジトリ'); await click('サンプル資料室'); await click('観測資料');
  await click('観測一覧'); await text('波高（m）'); await click('戻る');
  await click('観測の配色見本'); await wait('Array.from(document.images).some(i=>i.complete && i.naturalWidth===128)');
  await click('拡大'); await click('縮小'); await click('戻る');
  await click('形式が壊れた表'); await text('ファイルの形式が正しくありません');
  await click('ホーム'); await click('接続設定'); await text('未接続'); await click('接続の流れを確認');
  await click('次の手順'); await text('実際の認可コードは発行されません'); await click('戻る'); await click('権限を確認できない');
  await click('ホーム'); await text('閲覧をロックしました'); await screenshot('locked-dark');
  assert.equal(await js('document.body.innerText.includes("潮の標本")'), false);
  await click('リポジトリ'); await text('閲覧をロックしました');
  await click('接続設定'); await click('接続に失敗'); await click('ホーム'); await text('接続の確認に失敗しました');
  await click('再確認'); await text('リポジトリ');
  await nav('/read/lighthouse?edition=missing'); await text('指定された版は見つかりません');
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log('PASS 390×844 light/dark: home, no-match + heading search, dual shelves, edition/ToC, near-end resume geometry after reload and font resize, chapters, tree/table/image/error, preflow, lock/retry, stale edition; no console errors or external requests.');
} finally { socket.close(); }
} finally {
  if (chromium.pid && chromium.exitCode === null && chromium.signalCode === null) {
    const exited = once(chromium, 'exit');
    chromium.kill();
    await exited;
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}
