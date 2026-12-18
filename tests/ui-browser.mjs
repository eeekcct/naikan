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
let chooser;
const errors = [];
const external = [];
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.method === 'Page.fileChooserOpened') chooser=message.params.backendNodeId;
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
const press = async (selector,name) => {
  await wait(`!!(${selector})`, name);
  // Reading mode changes the top inset after the text first appears. Measure
  // after scrolling and settling, then send a single real pointer gesture.
  const { x, y, hit, selected } = await js(`(async () => {
    let earlier, frames = 0;
    for (let i = 0; i < 60; i++) {
      await new Promise(done => requestAnimationFrame(done));
      const e = ${selector};
      if (!e) { earlier = undefined; frames = 0; continue; }
      e.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      const r = e.getBoundingClientRect(), x = r.x + r.width/2, y = r.y + r.height/2;
      frames = earlier?.e === e && earlier.x === x && earlier.y === y ? frames + 1 : 0;
      earlier = {e,x,y};
      if (frames < 3) continue;
      const at = document.elementFromPoint(x,y);
      return {x,y,hit:!!at && (at === e || e.contains(at)),selected:e.outerHTML.slice(0,350)};
    }
    throw Error('Control did not settle: ' + ${JSON.stringify(name)});
  })()`);
  assert.equal(hit,true,`Control ${name} must be hit-testable: ${selected}`);
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};
const click = name => press(`Array.from(document.querySelectorAll('a,button,[role=button]')).find(e=>e.getClientRects().length && (e.getAttribute('aria-label') || e.innerText.trim())===${JSON.stringify(name)})`,name);
const readerHeader = `document.querySelector('[data-testid="reader-header"]')`;
const readerFooter = `document.querySelector('[data-testid="reader-footer"]')`;
const readerProgress = `document.querySelector('[data-testid="reader-progress"]')`;
const menuVisible = `!!(${readerHeader})?.getClientRects().length && !!(${readerFooter})?.getClientRects().length`;
const readerClick = async name => {
  await wait(`(${menuVisible}) || !!(${readerProgress})`,'reader is ready');
  if (!await js(menuVisible)) await press(readerProgress,'show reader controls');
  await wait(menuVisible,'menus opened');
  await click(name);
};
const clickResult = name => press(`[...document.querySelectorAll('[role=button],button')].find(e=>e.getClientRects().length && e.getAttribute('aria-label')?.startsWith(${JSON.stringify(name+' · ')}))`,name);
const tabSelector = id => `[...document.querySelectorAll('[data-testid]')].find(e=>e.getAttribute('data-testid')===${JSON.stringify('brain-tab-'+id)})`;
const clickTab = async id => {
  const selector=tabSelector(id);
  await press(selector,'tab '+id);
  await wait(`(${selector})?.getAttribute('aria-selected')==='true'`,'selected tab '+id);
  assert.equal(await js('location.pathname'),'/');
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
  await nav('/'); await text('Sample library'); await text('Recent updates'); await pause(500);
  assert.equal(await js('!!document.querySelector("[role=tablist]")'),true);
  await screenshot('01-home');
  await type('garden'); await text('Search results'); await click('Filters'); await text('Reset filters');
  await click('Concept'); await click('Show 1 result'); await text('Concept ×'); await screenshot('19-filtered');
  await clickResult('Knowledge garden'); await text('Next steps');
  await press("[...document.querySelectorAll('[role=link],a')].find(e=>e.innerText==='See field notes')",'inline Brain link'); await text('Open article'); await click('Close');
  await click('Contents'); await click('Next steps');
  await wait("!document.querySelector('[role=button][aria-label=\"Next steps\"]')",'article contents closed');
  // Let measureInWindow and the heading jump settle before hit testing the next row.
  await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))');
  await click('Related knowledge · 1'); await text('Field notes'); await click('Field notes'); await text('Open article'); await screenshot('20-preview');
  await click('Close'); await click('Close');
  await cdp('Runtime.evaluate',{expression:'history.back()'}); await wait('location.pathname === "/"','return to results');
  await text('Concept ×'); await click('Cancel');
  await clickTab('entry:reading'); await click('List view');
  await wait(`!!document.querySelector('[aria-label="Tile view"]')`, 'list layout active');
  await click('Filters'); await text('Reset filters'); await text('Night Atlas'); await click('Mira');
  await screenshot('21-filter'); await click('Show 1 result'); await text('1 work');
  await click('A sky of paper, Night Atlas, Mira');await click('Start reading');await text('The sky was quiet');
  await readerClick('Go to bookshelf');await wait('location.pathname === "/"','one tap back to the filtered shelf');
  await text('1 work');await text('Mira ×');
  await clickTab('home');await clickTab('entry:reading');await text('Mira ×');await text('1 work');
  await click('Tile view'); await text('Mira ×'); await click('Mira ×'); await text('6 works');
  await click('List view'); await screenshot('22-list');
  await clickTab('home');
  await type('A sky of paper');await text('Search results');await clickResult('A sky of paper');
  await click('Start reading from the beginning');await text('The sky was quiet');await readerClick('Go to bookshelf');
  await wait('location.pathname === "/"','open shelf from search');
  await wait(`(${tabSelector('entry:reading')})?.getAttribute('aria-selected')==='true'`,'reader selects the configured shelf');
  await text('6 works');
  await clickTab('home');
  await type('garden'); await text('Search results'); await text('Knowledge garden');
  await clickTab('entry:reading'); await text('A sky of paper'); await text('The quiet sea'); await text('Source work · Night Atlas'); await text('Lead characters · Mira'); await screenshot('02-books');
  await click('A sky of paper, Night Atlas, Mira'); await text('Start reading'); await screenshot('06-work');
  assert.equal(await js('document.body.innerText.includes("Editions")'),false,'a single edition needs no picker');
  // Simulate the system bars on a phone with three-button navigation.
  await cdp('Emulation.setSafeAreaInsetsOverride',{insets:{top:32,bottom:48}});
  await cdp('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:true});
  await click('Start reading from the beginning'); await text('The sky was quiet'); await wait('document.body.innerText.split("The observatory").length===2','one chapter title'); await screenshot('07-reader');
  const readerBack = `document.querySelector('[role=button][aria-label="Back to book details"]')`;
  await wait(`!!(${readerProgress}) && !(${menuVisible})`,'reader opens without controls');
  const paragraph = `Array.from(document.querySelectorAll('div,span')).find(e=>!e.children.length && e.textContent.includes('The sky was quiet')).closest('div')`;
  const paragraphLayout = `[ (${paragraph}).getBoundingClientRect().top, getComputedStyle(${paragraph}).fontSize ]`;
  await pause(180);
  const beforeTap = await js(paragraphLayout);
  await press(paragraph,'chapter text');
  await wait(menuVisible,'tap shows both reader bars');
  assert.deepEqual(await js(paragraphLayout),beforeTap,'horizontal text stays put');
  assert.ok(await js(`(${readerBack}).getBoundingClientRect().top >= 32 && (${readerBack}).getBoundingClientRect().top < 44`),'top safe area');
  assert.ok(await js(`(${readerFooter}).getBoundingClientRect().bottom <= innerHeight-48+1`),'bottom safe area');
  await screenshot('46-reader-controls');
  await press(paragraph,'hide reader bars');
  await wait(`!(${menuVisible}) && !!(${readerProgress})`,'second tap hides both bars');
  assert.deepEqual(await js(paragraphLayout),beforeTap,'hide keeps the same horizontal position');
  await press(paragraph,'show controls again');await wait(menuVisible);
  const scrollParent = `(() => {
    let el = document.querySelector('[data-testid="reader-page"]').parentElement;
    while (el && !['auto','scroll'].includes(getComputedStyle(el).overflowY)) el = el.parentElement;
    return el;
  })()`;
  await js(`(${scrollParent}).scrollTop = (${scrollParent}).scrollHeight`);
  await wait(`!(${menuVisible}) && (${readerProgress})?.innerText==='100%'`,'scroll dismisses menu and updates progress');
  assert.ok(await js(`(${scrollParent}).getBoundingClientRect().bottom <= (${readerProgress}).getBoundingClientRect().top + 1`),'progress occupies its own strip outside the text');
  await press(readerProgress,'show progress bar');await wait(menuVisible);
  await press(`document.querySelector('[data-testid="reader-seek"]')`,'seek halfway');
  await wait(`Math.abs((${scrollParent}).scrollTop / ((${scrollParent}).scrollHeight - (${scrollParent}).clientHeight) - .5)<.04`,'seek within chapter');
  await readerClick('Contents');await text('Reading');await click('Close');
  await readerClick('Back to book details');await text('Continue reading');
  const workPath = await js('location.pathname');
  await click('Continue reading');await text('The sky was quiet');
  await readerClick('Next chapter');await text('Mira followed the trail');
  await press(readerProgress,'show chapter navigation');await wait(menuVisible);
  const chapterButtons = await js(`['Previous chapter','Next chapter'].map(label=>{
    const el=document.querySelector('[aria-label="'+label+'"]');
    const rect=el.getBoundingClientRect();
    return [rect.left,rect.top,rect.height];
  })`);
  assert.ok(chapterButtons[0][0] < chapterButtons[1][0] && chapterButtons[0][1]===chapterButtons[1][1] &&
    chapterButtons.every(b=>b[2]>=48),'chapter buttons stay aligned');
  await screenshot('47-chapter-controls');
  assert.equal(await js('document.body.innerText.split(/Harbour\\s+lights/).length'),2,'a matching Markdown H2 appears once');
  await readerClick('Back to book details');await text('Start reading');await text('Continue reading');
  assert.equal(await js('location.pathname'),workPath,'chapter back stays on the work');
  await click('Continue reading');await text('Mira followed the trail');
  await readerClick('Back to book details');await text('Start reading');
  await js('history.back()');await wait('location.pathname === "/"','back from details returns to the shelf');
  await cdp('Emulation.setSafeAreaInsetsOverride',{insets:{}});
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await clickTab('entry:reading');await click('A sky of paper, Night Atlas, Mira');
  await click('Start reading from the beginning');await text('The sky was quiet');
  assert.equal(await js(`!!document.querySelector('[aria-label="Increase text size"],[aria-label="Decrease text size"],[role=switch]')`),false,'reader tools stay in Aa');
  assert.equal(await js('document.body.innerText.includes("Reading position saved.")'),false,'opening a chapter is silent');
  await readerClick('Display and reading'); await text('Auto-save reading position');
  const tracking=`document.querySelector('[role=switch][aria-label="Auto-save reading position"]')`;
  await wait(`(${tracking})?.getAttribute('aria-checked')==='false'`,'tracking defaults off');
  await press(tracking,'enable position tracking');
  await wait(`(${tracking})?.getAttribute('aria-checked')==='true'`,'tracking on');
  await click('Done');await readerClick('Display and reading');await wait(`(${tracking})?.getAttribute('aria-checked')==='true'`,'tracking still on');
  await click('Increase text size'); await click('Paper'); await click('Extra spacing');
  await click('Wide margins'); await click('Serif'); await click('Vertical'); await click('Done');
  const readerPrefs = "JSON.parse(localStorage.getItem('naikan.readerPreferences.v1'))";
  await wait(`(${readerPrefs})?.vertical`,'reader preferences flushed');
  assert.deepEqual(await js(readerPrefs),{theme:2,scale:1.1,serif:true,wide:true,margin:true,vertical:true,autoSave:true});
  const positionKeys = "Object.keys(localStorage).filter(k=>k.startsWith('naikan.reading.'))";
  const firstBook = await js(positionKeys);
  assert.equal(firstBook.length,1);
  await nav('/'); await text('Recent updates'); await clickTab('entry:reading');
  await click('The quiet sea'); await click('Start reading'); await readerClick('Display and reading');
  await text('110%'); await wait(`(${tracking})?.getAttribute('aria-checked')==='true'`,'auto-save across reload and work change');
  await click('Decrease text size'); await click('System'); await click('Extra spacing');
  await click('Wide margins'); await click('Serif'); await click('Horizontal');
  await press(tracking,'disable position tracking');await wait(`(${tracking})?.getAttribute('aria-checked')==='false'`,'tracking off');
  await click('Done'); await wait(`(${readerPrefs})?.autoSave===false`,'saved off');
  const otherBooks = (await js(positionKeys)).filter(key=>key!==firstBook[0]);
  assert.equal(otherBooks.length,1,'other work has a separate position');
  await nav('/'); await text('Recent updates'); await clickTab('entry:reading');
  await click('A sky of paper, Night Atlas, Mira'); await click('Start reading from the beginning'); await text('The sky was quiet');
  await readerClick('Display and reading'); await wait(`(${tracking})?.getAttribute('aria-checked')==='false'`,'off after reload');
  await click('Vertical'); await click('Done'); await pause(250); await screenshot('23-vertical');
  const swipePage = async (from, to) => {
    const send = (type,x) => cdp('Input.dispatchTouchEvent', { type, touchPoints: x ? [{x,y:350}] : [] });
    await send('touchStart', from);
    await send('touchMove', (from+to)/2);
    await send('touchMove', to);
    await send('touchEnd');
  };
  await cdp('Emulation.setTouchEmulationEnabled',{enabled:true});
  await swipePage(100,265);
  await wait(`(${readerProgress})?.innerText.startsWith('2 / ')`,'swipe forward in vertical text');
  await swipePage(265,100);
  await wait(`(${readerProgress})?.innerText.startsWith('1 / ')`,'swipe back in vertical text');
  await cdp('Emulation.setTouchEmulationEnabled',{enabled:false});
  await readerClick('Display and reading'); await click('Horizontal'); await click('Done'); await readerClick('Bookmark paragraph'); await text('Choose a paragraph'); await click('Save paragraph 2'); await text('Reading position saved.'); await text('Saved reading position'); await screenshot('15-bookmark');
  await wait('!document.body.innerText.includes("Reading position saved.")','confirmation dismisses itself');
  await readerClick('Display and reading'); await click('Increase text size'); await text('110%'); await click('Done'); await text('She opened her notebook'); await readerClick('Contents'); await text('Reading'); await click('Close'); await readerClick('Back to book details'); await text('Continue reading'); await nav('/'); await text('Recent updates'); await clickTab('entry:reading'); await click('A sky of paper, Night Atlas, Mira'); await text('Continue reading'); await click('Continue reading'); await text('Saved reading position'); assert.equal(await js('document.body.innerText.includes("The sky was quiet")'),false); await click('Show earlier text'); await text('The sky was quiet'); await screenshot('16-resume');
  await readerClick('Next chapter'); await text('Mira followed the trail');
  assert.equal(await js('document.body.innerText.includes("The ferry was waiting")'),false);
  await readerClick('Contents'); await text('Harbour lights'); await screenshot('40-chapters');
  await js(`document.querySelector('input[aria-label="Find a chapter"]').focus()`); await cdp('Input.insertText',{text:'Across'});
  await click('Across the water'); await text('The ferry was waiting');
  assert.equal(await js('document.body.innerText.includes("Mira followed the trail")'),false);
  await readerClick('Previous chapter'); await text('Mira followed the trail');
  await readerClick('Contents'); await text('Reading'); await click('Close'); await readerClick('Back to book details'); await text('Continue reading'); await click('Go to bookmark · First edition · The observatory'); await text('Saved reading position');
  await readerClick('Back to book details');await click('Remove bookmark');await text('Restore bookmark');
  await click('Clear saved position'); await text('Saved position cleared.'); await wait('!document.body.innerText.includes("Continue reading")','position cleared'); assert.deepEqual(await js(positionKeys),otherBooks,'clear removes only the current work position');
  await cdp('Runtime.evaluate',{expression:'history.back()'}); await wait('location.pathname === "/"','back from work'); await wait('document.readyState === "complete" && !!document.querySelector("[data-testid=brain-tab-bar]")'); await pause(500); await clickTab('entry:knowledge'); await text('Storage architecture'); await screenshot('08-knowledge'); await click('By category'); await text('categories may overlap'); await screenshot('14-category-groups');
  await clickTab('more'); await click('Browse categories'); await text('Root categories');
  assert.equal(await js('document.body.innerText.split("Categories").length'),2,'no duplicate category title');
  await screenshot('12-categories'); await click('Technology'); await text('Subcategories'); await text('Storage architecture'); await screenshot('13-category'); assert.ok(await js(`(()=>{const b=[...document.querySelectorAll('[role=button]')].find(e=>e.getAttribute('aria-label')==='Show direct assignments');if(!b)return false;const r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1;})()`),'category toggle stays in viewport'); await click('Show direct assignments'); await text('Direct only'); await text('No matching objects.'); await cdp('Runtime.evaluate',{expression:'history.back()'}); await wait('location.pathname === "/categories"','back to category browser'); await click('No recorded classification'); await text('Active non-category objects'); await cdp('Runtime.evaluate',{expression:'history.back()'}); await wait('location.pathname === "/"','back to tabs'); await clickTab('entry:activity'); await text('2026-01'); await text('2026-06'); await screenshot('03-activity'); await click('2026-01: 24 km'); await wait('document.querySelector("[data-testid=metric-value]")?.getAttribute("aria-label")==="24 km"','selected measurement value');
  await text('Total distance');await text('Monthly distance');
  await click('Duration'); await text('Total duration'); await text('7:24:10'); await click('Ascent');await text('Total ascent');await click('Distance');
  await click('Month'); await text('2026-06 UTC'); await click('View records for this period'); await text('2026-06-01');
  await click('Map'); await text('GPS'); await click('Zoom in');await click('Map right');await click('Fit route'); await screenshot('38-run-map'); await click('View run · 2026-06-01'); await text('Splits'); await text('Average pace'); await click('Next point'); await text('2.73 km'); await text('05:28 /km'); await screenshot('39-run-detail'); await click('Close');
  await click('List'); await click('Earlier'); await text('2026-05-01'); await click('Chart'); await text('2026-05 UTC');
  await clickTab('more'); await text('Navigation'); await screenshot('09-more');
  await click('Maps and offline'); await text('Saved areas');
  const path=join(profile,'sample.geojson');
  await writeFile(path,JSON.stringify({type:'LineString',coordinates:[[-73.99,40.75],[-73.95,40.77]]}));
  await cdp('Page.setInterceptFileChooserDialog',{enabled:true}); await click('Import GeoJSON');
  for(let k=0;k<40&&!chooser;k++)await pause(50);
  assert.ok(chooser,'GeoJSON picker opened'); await cdp('DOM.setFileInputFiles',{backendNodeId:chooser,files:[path]});
  await cdp('Page.setInterceptFileChooserDialog',{enabled:false});
  await text('Area name');
  for(const [label,value] of [['Area name','Test area'],['Attribution','Synthetic map']]){
    await js(`document.querySelector('input[aria-label="${label}"]').focus()`); await cdp('Input.insertText',{text:value});
  }
  await click('Save area · 1 KiB'); await text('Test area ·'); await screenshot('41-offline-area');
  await nav('/'); await text('Recent updates'); await clickTab('more');
  await click('Morning run'); await text('Recorded route'); await text('Synthetic map'); await click('Next point'); await text('0.2 km');
  await click('Zoom in'); await click('Zoom out');
  for (const label of ['Map up','Map left','Map down','Map right','Fit route','Show coastline','Hide coastline']) await click(label);
  await click('Heart rate'); await text('136 bpm'); await text('0.2 km'); await screenshot('24-route');
  await clickTab('more'); await click('Maps and offline'); await text('Test area ·'); await click('Remove'); await click('Confirm removal');
  await wait("!localStorage.getItem('naikan.basemaps.v1')", 'offline map removed');
  await click('Open engineering sample'); await text('Engineering library'); await text('Architecture'); await screenshot('04-engineering');
  await clickTab('home'); await type('Storage architecture'); await text('Search results');
  await clickResult('Storage architecture'); await text('Explore connections');
  await click('Shortest path'); await text('Shortest path');
  await js(`document.querySelector('input[aria-label="Destination name, alias or ID"]').focus()`);
  await cdp('Input.insertText',{text:'Systems lab'}); await text('project-lab'); await click('Systems lab');
  await text('2. Systems lab'); await text('Used by'); await screenshot('51-shortest-path'); await click('Close');
  await click('Explore connections');
  await click('Explore Database internals · Technology · Contains');
  await text('One step back'); await click('Explore Systems lab · Project · Used by');
  await text('No further connections on this path.'); await screenshot('50-entity-trail');
  const trailOrigin=await js('location.pathname');
  await click('Open details');await wait('location.pathname !== '+JSON.stringify(trailOrigin),'open trail detail');
  const projectPath=await js('location.pathname');
  await click('Technologies used · 1');
  await click('Technologies used · Database internals');
  await wait('location.pathname !== '+JSON.stringify(projectPath),'open linked technology');
  await text('Page size');
  await js('history.back()');
  await wait('location.pathname === '+JSON.stringify(projectPath),'back to project');
  await text('Technologies used · 1');
  await click('Show evidence'); await text('example:lab/dependencies'); await click('Close evidence');
  await js('history.back()');await wait('location.pathname === '+JSON.stringify(trailOrigin),'return to trail');
  await text('No further connections on this path.');
  await click('One step back'); await click('Return to Storage architecture'); await click('Close');
  await cdp('Runtime.evaluate',{expression:'history.back()'}); await wait('location.pathname === "/"','return from exploration');
  await text('Search results'); await click('Cancel');
  await clickTab('entry:metrics'); await text('309 km'); await screenshot('05-metrics'); await nav('/'); await text('Engineering library'); await clickTab('entry:metrics'); await text('309 km');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await clickTab('more'); await click('Reset connections'); await click('Confirm reset connections'); await text('Sample library'); await text('Recent updates'); await screenshot('10-dark');
  await clickTab('entry:reading'); await text('A sky of paper'); await cdp('Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:1,mobile:true}); await pause(300); await screenshot('11-landscape');
  assert.equal(await js('document.documentElement.scrollWidth <= innerWidth+2'),true);
  const bar=await js('(()=>{const r=document.querySelector("[data-testid=brain-tab-bar]").getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height}})()');
  assert.ok(bar.top>=0&&bar.bottom<=390+2&&bar.height>=44,'landscape tabs remain on screen');
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await clickTab('more'); await click('日本語'); await text('言語');
  assert.ok(await js(`(async()=>{
    await document.fonts.ready;
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    canvas.width=canvas.height=48;
    ctx.font='32px '+getComputedStyle(document.querySelector('[aria-label="日本語"]')??document.body).fontFamily;
    const glyph=ch=>{ctx.clearRect(0,0,48,48);ctx.fillText(ch,4,36);return canvas.toDataURL();};
    return new Set(['内','観','語','あ','。','\u0378'].map(glyph)).size===6;
  })()`),'Japanese glyphs must render distinctly before taking screenshots');
  await clickTab('home'); await text('最近の更新'); await text('Sample library'); await nav('/'); await text('最近の更新'); await screenshot('17-japanese-home');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await clickTab('entry:reading'); await text('6作品'); await screenshot('25-shelf-ja');
  await click('絞り込み'); await text('6作品を表示'); await screenshot('26-filter-ja'); await click('閉じる');
  await click('リスト表示'); await screenshot('28-list-ja'); await click('タイル表示');
  await click('The quiet sea'); await click('最初から読む'); await text('港町に朝が来た');
  await readerClick('表示と読書'); await click('縦書き'); await click('完了'); await pause(300);
  const column = `document.querySelector('[aria-label^="港町に朝"]')`;
  const columnLayout = `[ (${column}).getBoundingClientRect().top, (${column}).getBoundingClientRect().left, (${column}).innerText ]`;
  if(await js(menuVisible))await press(column,'hide vertical controls');
  await wait(`!!(${readerProgress}) && !(${menuVisible})`,'vertical page only');
  const verticalBefore=await js(columnLayout);
  await screenshot('27-reading-ja');
  await press(column, 'vertical chapter text');
  await wait(menuVisible,'vertical tap shows both controls');
  assert.deepEqual(await js(columnLayout),verticalBefore,'vertical columns stay put');
  await screenshot('51-vertical-controls-ja');
  await press(column,'dismiss vertical controls');
  await wait(`!(${menuVisible})`,'vertical controls hidden again');
  assert.deepEqual(await js(columnLayout),verticalBefore,'dismissing preserves vertical page');
  await readerClick('表示と読書');await text('110%'); await click('文字を大きくする'); await text('120%');await screenshot('43-reader-options-ja'); await click('横書き'); await click('完了'); await nav('/'); await text('最近の更新'); await clickTab('entry:reading'); await click('A sky of paper, Night Atlas, Mira'); await text('読み始める'); await click('読み始める'); await text('The sky was quiet'); await readerClick('段落にしおりを付ける'); await text('段落を選択'); await click('段落を保存：2'); await text('読書位置を保存しました。'); await screenshot('18-japanese-reader'); await nav('/'); await text('最近の更新'); await clickTab('more');
  await clickTab('entry:activity'); await text('合計距離');await text('月別の距離'); await screenshot('44-activity-ja');
  await click('時間');await text('合計時間');await click('距離');await click('月');await click('地図');await click('拡大'); await click('全体を表示');
  await click('走行詳細 · 2026-06-01');await text('平均ペース');await text('平均心拍数');await text('2026-06-01 00:00:00 UTC');await screenshot('45-run-ja');await click('閉じる');
  await clickTab('more');await screenshot('29-more-ja'); await click('Morning run'); await text('0 km'); await screenshot('30-run-ja');
  await clickTab('more'); await click('English'); await clickTab('home'); await text('Recent updates');
  await clickTab('more'); await click('Edit home'); await text('Knowledge statistics');
  const grip=await js(`(()=>{const e=document.querySelector('[aria-label="Drag to reorder"]'); e.scrollIntoView({block:'nearest'}); const r=e.getBoundingClientRect();return {x:r.x+20,y:r.y+20}})()`);
  await cdp('Input.dispatchMouseEvent',{type:'mousePressed',...grip,button:'left',clickCount:1});
  for(const dy of [6,45,120])await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:grip.x,y:grip.y+dy,buttons:1,button:'left'});
  await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:grip.x,y:grip.y+120,button:'left',clickCount:1});
  await wait("document.body.innerText.replace(/ +/g,' ').includes('Recent updates / Knowledge statistics')",'home reorder preview');
  await click('Restore home defaults'); await click('Hide section'); await click('Save home'); await text('Navigation');
  await wait("Object.keys(localStorage).some(k=>k.startsWith('naikan.home.')&&localStorage.getItem(k)==='[\"recent\",\"collections\"]')",'saved home sections');
  await nav('/'); await text('Recent updates'); await clickTab('more'); await click('Edit home'); await text('Show section: Knowledge statistics'); await click('Restore home defaults'); await click('Save home'); await text('Navigation'); await clickTab('home'); await text('Recent updates');
  await clickTab('entry:knowledge');
  await click('tree'); await text('Tree roots'); await click('Collapse Storage architecture');
  await wait("!document.body.innerText.includes('Query planning')",'collapsed subtree');
  await type('planning'); await text('Storage architecture'); await text('Database internals'); await text('Query planning');
  await screenshot('31-tree'); await click('Clear search'); await click('Expand Storage architecture');
  await click('timeline'); await text('Oldest first'); await click('Oldest first ↑'); await text('Newest first'); await screenshot('32-timeline');
  await clickTab('more'); await click('Route data'); await text('Route samples');
  await click('Visible columns'); await click('latitude'); await click('Done'); await text('5/6 columns');
  await screenshot('33-grid'); await click('Row 10'); await text('pulse (bpm)'); await text('latitude'); await screenshot('34-record'); await click('Close');
  await clickTab('more'); await click('Gallery'); await text('pine.png'); await screenshot('35-gallery');
  await click('Preview image: pine.png · Field palette'); await text('1 × 1'); await click('1.5×');
  await click('Next file'); await text('2 / 2'); await text('1 × 1'); await screenshot('36-image'); await click('Close');
  await clickTab('more'); await click('Browse files'); await text('Repository files'); await click('objects');
  await click('guide'); await text('body.md'); await screenshot('37-files'); await click('body.md'); await text('Next steps');
  await cdp('Runtime.evaluate',{expression:'history.back()'}); await wait('location.pathname === "/explore"','back to files');
  await click('‹ Parent folder'); await text('guide');
  await click('Files'); await type('guide/body'); await click('Include subfolders'); await text('body.md');
  await screenshot('38-file-search');
  await nav('/'); await text('Sample library'); await clickTab('more'); await click('日本語'); await text('言語');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await clickTab('entry:knowledge'); await click('階層'); await text('すべて折りたたむ');
  await screenshot('39-tree-ja'); await click('タイムライン'); await text('古い順'); await screenshot('40-timeline-ja');
  await clickTab('more'); await click('Route data'); await text('Route samples'); await click('表示する列'); await click('完了');
  await screenshot('41-grid-ja'); // Tap the visible row number, even when the wide grid's midpoint is off screen.
  await press(`document.querySelector('[aria-label="1行目"]')?.firstElementChild`,'1行目'); await text('pulse (bpm)'); await click('閉じる');
  await clickTab('more'); await click('ファイルを閲覧'); await text('objects'); await screenshot('42-files-ja');
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS: indexed sample home, search, chapter picker, inline references, activity maps, offline import and removal, home drag, rollup, brain switching, metric, file navigation, tree, timeline, grid, gallery; no external requests or console errors.');
} catch (error) {
  await screenshot('failure');
  throw error;
} finally { socket.close(); }
} finally {
  if (chromium.pid && chromium.exitCode === null && chromium.signalCode === null) {
    const exited = once(chromium, 'exit');
    chromium.kill();
    await exited;
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}
