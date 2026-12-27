// End-to-end planner, bilingual and recovery checks in fresh Chromium contexts.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const input = path.resolve(process.argv[2] || path.join(root, 'examples/ai-agents-tool-use/StudyHub.html'));
const output = path.resolve(process.env.QA_OUTPUT || path.join(root,'.local/planner-qa'));
const channel = process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : '');
const checks = [], errors = [], requests = [];
const mark = label => { checks.push(label); console.log('PASS', label); };
const key = 'study-studio.ai-agents-tool-use.v1';
const fixed = new Date('2026-03-08T15:00:00.000Z');
const summary = { checks, errors, requests };
const read = page => page.evaluate(name => JSON.parse(localStorage.getItem(name)), key);
let browser, last;

async function open(file = input, width = 1280, context) {
  const ctx = context || await browser.newContext({acceptDownloads:true, viewport:{width,height:850}});
  const page = last = await ctx.newPage();
  page.setDefaultTimeout(5500);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => {
    if (!['file:','data:','blob:'].includes(new URL(req.url()).protocol)) requests.push(req.resourceType());
  });
  await page.clock.setFixedTime(fixed);
  await page.goto(pathToFileURL(file).href);
  await page.waitForSelector('#nav-plan');
  return page;
}
async function take(page, name) {
  const width = await page.evaluate(() => [innerWidth,document.documentElement.scrollWidth]);
  assert.ok(width[1] <= width[0]+1, name + ' overflows at ' + width.join('/'));
  await page.screenshot({path:path.join(output,name+'.png'),fullPage:true});
}
async function download(page, selector) {
  const event = page.waitForEvent('download');
  await page.click(selector);
  const item = await event;
  return fs.readFile(await item.path(),'utf8');
}
async function choose(page, data, history = false) {
  const file = history ? 'test.html' : 'test.json';
  const mimeType = history ? 'text/html' : 'application/json';
  const selector = history ? '#hub-import-history-file' : '#hub-import-file';
  await page.locator(selector).setInputFiles({name:file,mimeType,buffer:Buffer.from(history ? data : JSON.stringify(data))});
}
async function importData(page, data) {
  await page.click('#nav-data');
  await choose(page,data);
  await page.click('#hub-confirm-yes');
  await page.waitForFunction(() => /Study data restored|学习数据已恢复/.test(document.querySelector('#hub-toast').textContent));
}
async function exit(page, decision = 'save') {
  await page.click('#nav-home');
  await page.click('#hub-exit-'+decision);
}
async function fixture() {
  const src = path.join(root,'examples/ai-agents-tool-use');
  const registry = JSON.parse(await fs.readFile(path.join(src,'study-hub.json'),'utf8'));
  const source = JSON.parse(await fs.readFile(path.join(src,'_studio/chapter-studio.json'),'utf8'));
  const bank = JSON.parse(await fs.readFile(path.join(src,'_studio/chapter-questions.json'),'utf8'));
  registry.interfaceLanguage = 'zh-CN';
  registry.studyPlan = {dailyMinutes:7,focus:'quiz'};
  registry.chapters[0].studio = 'notes.json';
  registry.chapters[0].questions = 'bank.json';
  registry.chapters[0].examDurationMinutes = 1;
  source.root.details = 'FindThisInDetailsOnly <img src=x onerror=alert(1)>';
  source.cards[0].question = 'Home';
  source.cards[0].answer = 'Show answer';
  bank.questions[0].stem = 'History';
  bank.questions[0].marks = 2.5;
  bank.questions[0].explanation = 'UNSUBMITTED_FEEDBACK_SENTINEL';
  await Promise.all([['notes.json',source],['bank.json',bank],['registry.json',registry]].map(([name,content]) =>
    fs.writeFile(path.join(output,name),JSON.stringify(content))));
  const dest = path.join(output,'bilingual-timed.html');
  const processResult = spawnSync(process.env.PYTHON || (process.platform === 'win32' ? 'python':'python3'),
    ['-B',path.join(root,'skills/study-studio-en/scripts/build_study_hub.py'),'--registry',path.join(output,'registry.json'),'--output',dest,'--overwrite'],
    {encoding:'utf8'});
  assert.equal(processResult.status,0,processResult.stderr);
  return dest;
}
async function run() {
  await fs.mkdir(output,{recursive:true});
  browser = await chromium.launch({headless:true,...(channel ? {channel}:{})});
  summary.browser = browser.version();
  const page = await open();
  await take(page,'home-en');
  assert.equal(await page.locator('.plan-task').count(),2);
  await page.click('#hub-language');
  assert.equal(await page.locator('h1').innerText(),'今日学习');
  await take(page,'home-zh');
  await page.click('#today-edit');
  await page.fill('#plan-minutes','5');
  await page.selectOption('#plan-focus','quiz');
  await page.fill('#plan-target','2026-03-08');
  for (const el of await page.locator('.plan-days input').all()) await el.uncheck();
  await page.click('#plan-save');
  assert.ok(await page.isVisible('.plan-error'));
  assert.equal((await read(page)).settings.plan.dailyMinutes,15);
  await page.check('.plan-days input[value="7"]');
  await page.click('#plan-save');
  assert.equal(await page.locator('.week-day.rest').count(),6);
  assert.equal(await page.locator('.plan-task').count(),2);
  assert.equal(await page.locator('.plan-task').first().getAttribute('data-kind'),'quiz');
  assert.match(await page.innerText('.pace-note'),/30 分钟/);
  await page.click('#plan-suggest');
  assert.equal(await page.inputValue('#plan-minutes'),'35');
  await page.fill('#plan-minutes','5');
  await page.click('#plan-save');
  await page.reload();
  assert.equal(await page.getAttribute('html','lang'),'zh-CN');
  assert.equal((await read(page)).settings.plan.focus,'quiz');
  await page.click('#today-start');
  assert.equal(await page.locator('.qz-jump').count(),2,'Five-minute quiz should not start the whole bank.');
  assert.equal(await page.locator('.concept-links').count(),0);
  await page.check('#qz-option-A');
  const id = (await read(page)).drafts['quiz:4'].id;
  await page.click('#hub-language');
  assert.equal(await page.isChecked('#qz-option-A'),true);
  assert.equal((await read(page)).drafts['quiz:4'].id,id);
  assert.equal((await read(page)).history.length,0);
  await page.click('#qz-check');
  await page.click('.concept-links [data-concept-id="T-K01"]');
  assert.match(await page.innerText('#concept-dialog'),/Executable capabilities/);
  assert.match(await page.getAttribute('#concept-dialog a','href'),/github.com\/microsoft.*#L27/);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.conceptId),'T-K01');
  assert.equal(await page.isChecked('#qz-option-A'),true);
  await page.click('#qz-next');
  await page.check('#qz-option-B');
  await page.click('#qz-submit');
  await page.waitForSelector('#snapshot-next');
  assert.equal(await page.locator('.snapshot-item').count(),2);
  assert.equal((await read(page)).history[0].earned,1);
  await page.click('#snapshot-next');
  assert.equal(await page.innerText('.daily-total strong'),'4');
  mark('plan controls, validation, pace suggestion, limited practice, language switch, concept dialog and score');

  await page.click('#nav-plan');
  const notes = await download(page,'#plan-export');
  assert.match(notes,/T-Q01/);
  assert.match(notes,/T-K01/);
  assert.match(notes,/lines 27–29/);
  assert.doesNotMatch(notes,/Which option best describes|Only a sentence|The model|correctAnswer|sessionId/);
  await page.click('#nav-data');
  const saved = JSON.parse(await download(page,'#hub-export-data'));
  const archive = await download(page,'#hub-export-history');
  assert.deepEqual(saved.settings.plan.studyDays,[7]);
  const second = await open(input,360);
  await importData(second,saved);
  assert.deepEqual((await read(second)).settings,saved.settings);
  await second.click('#nav-home');
  await second.clock.setFixedTime(new Date('2026-03-09T09:00:00Z'));
  await second.click('#nav-home');
  assert.match(await second.innerText('.agenda'),/day off/);
  await second.click('#nav-plan');
  await second.check('.plan-days input[value="1"]');
  await second.selectOption('#plan-focus','review');
  await second.click('#plan-save');
  await second.click('#plan-today');
  assert.match(await second.innerText('.agenda'),/Revisit 1 question/);
  await second.click('#today-start');
  assert.equal(await second.locator('.qz-jump').count(),1);
  await second.check('#qz-option-C');
  await second.click('#qz-submit');
  await second.waitForSelector('#snapshot-next');
  await second.click('#nav-mistakes');
  assert.equal(await second.locator('[data-review-status="resolved"]').count(),1);
  assert.equal(await second.locator('.review-practice').count(),0);
  await second.selectOption('#filter-review','open');
  assert.equal(await second.locator('.mistake-entry').count(),0);
  await second.click('#nav-home');
  assert.equal(await second.innerText('.daily-total strong'),'2');
  mark('Markdown handoff, plan backup, rest day, next-day retry, correction and notebook filter');

  const old = structuredClone(saved);
  old.history[0].items[0].question = 'Earlier wording';
  await importData(second,old);
  await second.click('#nav-mistakes');
  assert.equal(await second.locator('[data-review-status="retired"]').count(),1);
  assert.equal(await second.locator('.review-practice').count(),0);
  assert.equal(await second.locator('.concept-links').count(),0);
  assert.match(await second.innerText('.mistake-entry'),/Earlier wording/);
  mark('same ID with changed wording keeps the old snapshot and offers no full-bank fallback');
  const recovery = await open();
  await recovery.click('#nav-plan');
  await recovery.fill('#plan-minutes','23');
  await recovery.click('#plan-save');
  await recovery.click('#nav-data');
  const prior = await read(recovery);
  const invalid = [
    {...saved, history:[...saved.history,{...saved.history[0],id:'same-attempt-different-final'}]},
    {...saved, settings:{...saved.settings,plan:{...saved.settings.plan,studyDays:[0]}}},
    {...saved, settings:{...saved.settings,language:'other'}},
    {...saved, libraries:{4:{schema:1,custom:[{}],hidden:[],overrides:{}}}},
    {...saved, libraries:{4:{schema:1,custom:[{id:'x',question:'Home',answer:'History',knowledge_ids:42}],hidden:[],overrides:{}}}},
    {...saved, mapReviews:{4:'2026-02-30'}}
  ];
  for (const incoming of invalid) {
    await choose(recovery,incoming);
    await recovery.waitForFunction(() => !document.querySelector('#hub-import-file').value);
    assert.equal(await recovery.locator('#hub-dialog[open]').count(),0);
    assert.match(await recovery.innerText('#hub-toast'),/Import was not applied/);
    assert.deepEqual(await read(recovery),prior);
  }
  await choose(recovery,saved);
  await recovery.click('#hub-confirm-cancel');
  assert.deepEqual(await read(recovery),prior);
  await recovery.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name,value) {
      if (name === 'study-studio.ai-agents-tool-use.v1') throw new DOMException('synthetic storage failure','QuotaExceededError');
      return original.call(this,name,value);
    };
  });
  for (const history of [false,true]) {
    const incoming = history ? archive : {...saved,settings:{...saved.settings,light:false,language:'zh-CN'}};
    await choose(recovery,incoming,history);
    await recovery.click('#hub-confirm-yes');
    assert.match(await recovery.innerText('#hub-toast'),/Storage could not be updated/);
    assert.deepEqual(await read(recovery),prior);
    assert.equal(await recovery.getAttribute('html','lang'),'en');
    const visible = JSON.parse(await download(recovery,'#hub-export-data'));
    for (const section of Object.keys(prior)) assert.deepEqual(visible[section],prior[section]);
  }
  mark('invalid plans, dates and card libraries, cancelled import, quota failure on JSON replacement and HTML merge');

  const firstTab = await open(), otherTab = await open(input,1280,firstTab.context());
  await firstTab.click('#nav-plan');
  await firstTab.fill('#plan-minutes','22');
  await firstTab.click('#plan-save');
  await otherTab.click('#hub-language');
  assert.equal((await read(firstTab)).settings.plan.dailyMinutes,22);
  assert.match(await otherTab.innerText('#hub-warning'),/另一个标签页/);
  await otherTab.reload();
  assert.equal((await read(otherTab)).settings.plan.dailyMinutes,22);
  mark('second tab cannot silently overwrite a newer plan');

  const damaged = await open();
  const originalRaw = '{"schema":1,"partial-data":"keep this"';
  await damaged.evaluate(([name, raw]) => localStorage.setItem(name, raw), [key, originalRaw]);
  await damaged.reload();
  await damaged.click('#nav-data');
  assert.equal(await download(damaged,'#hub-export-original'),originalRaw);
  await choose(damaged,archive,true);
  await damaged.waitForFunction(() => !document.querySelector('#hub-import-history-file').value);
  assert.match(await damaged.innerText('#hub-toast'),/complete backup/);
  assert.equal(await damaged.locator('#hub-dialog[open]').count(),0);
  assert.equal(await damaged.evaluate(name => localStorage.getItem(name),key),originalRaw);
  await importData(damaged,saved);
  await damaged.reload();
  assert.equal(await damaged.isVisible('#hub-warning'),false);
  assert.deepEqual((await read(damaged)).history,saved.history);
  mark('unreadable storage preserved for raw download, merge refused, confirmed full recovery survives reload');

  const map = await open(input,360);
  await map.click('#hub-language');
  await take(map,'home-zh-360');
  await map.click('#nav-plan');
  await take(map,'plan-zh-360');
  await map.click('#plan-today');
  await map.click('#today-start');
  await map.locator('[data-node-id="T-K01"]').press('Shift+Enter');
  await map.click('[data-practice-kind="flashcards"]');
  assert.equal((await read(map)).drafts['flashcards:4'].total,1);
  await map.click('[data-action="fc-flip"]');
  await map.click('[data-concept-id="T-K01"]');
  assert.ok(await map.isVisible('#concept-dialog'));
  await take(map,'concept-zh-360');
  await map.click('#concept-close');
  await map.click('[data-action="fc-rate-review"]');
  await map.click('[data-action="fc-finish"]');
  await map.waitForSelector('#snapshot-next');
  await map.click('#snapshot-next');
  assert.equal(await map.innerText('.daily-total strong'),'1');
  await map.click('#today-start');
  await map.click('#hub-map-read');
  assert.equal(await map.innerText('.daily-total strong'),'4');
  assert.equal((await read(map)).mapReviews['4'],'2026-03-08');
  await map.reload();
  assert.doesNotMatch(await map.innerText('.agenda h2'),/导图/);
  await map.click('#nav-data');
  const withMap = JSON.parse(await download(map,'#hub-export-data'));
  const zhArchive = await download(map,'#hub-export-history');
  const reportFile = path.join(output,'history-zh.html');
  await fs.writeFile(reportFile,zhArchive);
  const report = await map.context().newPage();
  report.on('pageerror',error => errors.push(error.message));
  report.setDefaultTimeout(5000);
  await report.goto(pathToFileURL(reportFile).href);
  assert.equal(await report.getAttribute('html','lang'),'zh-CN');
  assert.equal(await report.innerText('h1'),'学习记录报告');
  await report.click('#ha-expand');
  assert.equal(await report.locator('.ha-attempt[open]').count(),1);
  assert.match(await report.innerText('.ha-feedback'),/Executable code/);
  await report.selectOption('#ha-tool','quiz');
  assert.match(await report.innerText('#ha-count'),/^0 份记录/);
  await report.selectOption('#ha-tool','flashcards');
  assert.match(await report.innerText('#ha-count'),/^1 份记录/);
  await report.close();
  const merged = await open();
  await merged.click('#nav-data');
  await choose(merged,zhArchive,true);
  await merged.click('#hub-confirm-yes');
  assert.deepEqual((await read(merged)).history,withMap.history);
  assert.equal((await read(merged)).settings.language,'en');
  assert.deepEqual((await read(merged)).mapReviews,{});
  mark('independent Chinese HTML report opens and filters, then merges into an English hub without replacing settings');
  const restored = await open(input,360);
  await importData(restored,withMap);
  await restored.click('#nav-home');
  assert.equal(await restored.getAttribute('html','lang'),'zh-CN');
  assert.equal(await restored.innerText('.daily-total strong'),'4');
  await restored.click('#nav-mistakes');
  await restored.click('.review-practice');
  assert.equal((await read(restored)).drafts['flashcards:4'].total,1);
  await restored.click('#hub-language');
  assert.equal((await read(restored)).drafts['flashcards:4'].total,1);
  await exit(restored,'discard');
  await restored.click('#hub-theme');
  await take(restored,'home-dark-360');
  await restored.click('#nav-plan');
  await take(restored,'plan-dark-360');
  mark('map to focused card and back, mobile concept source, map-read flag, Chinese restore and dark mobile layout');

  const timed = await open(await fixture(),360);
  assert.equal(await timed.getAttribute('html','lang'),'zh-CN');
  await timed.click('#open-mindmap');
  await timed.click('#chapter-mindmap-4');
  await timed.fill('#mm-search','FindThisInDetailsOnly');
  assert.equal(await timed.isVisible('#mm-details'),true);
  assert.equal(await timed.locator('#mm-details img').count(),0);
  await timed.click('#mm-close-details');
  await timed.click('#nav-home');
  await timed.click('#open-flashcards');
  await timed.click('#chapter-flashcards-4');
  assert.equal(await timed.innerText('.fc-question'),'Home');
  await timed.click('[data-action="fc-flip"]');
  assert.equal(await timed.innerText('.fc-answer'),'Show answer');
  await exit(timed,'discard');
  await timed.click('#open-quiz');
  await timed.click('#chapter-quiz-4');
  assert.equal(await timed.innerText('#qz-stem'),'History');
  assert.equal(await timed.innerText('.qz-mark'),'2.5 分');
  await timed.selectOption('#qz-mode','exam');
  await timed.check('#qz-option-A');
  await timed.click('#hub-language');
  assert.equal(await timed.inputValue('#qz-mode'),'exam');
  assert.equal(await timed.isChecked('#qz-option-A'),true);
  assert.equal(await timed.locator('#qz-check,.concept-links').count(),0);
  await exit(timed);
  assert.equal(await timed.innerText('.daily-total strong'),'0');
  await timed.click('#nav-plan');
  const sealed = await download(timed,'#plan-export');
  assert.doesNotMatch(sealed,/UNSUBMITTED_FEEDBACK_SENTINEL|T-Q01|T-K01|Only a sentence/);
  await timed.click('#nav-mistakes');
  assert.equal(await timed.locator('.mistake-entry').count(),0);
  await timed.click('#nav-history');
  await timed.click('[data-record-id] button');
  assert.equal(await timed.locator('.concept-links, .snapshot-explanation, #snapshot-retry').count(),0);
  await timed.click('#nav-data');
  const paused = JSON.parse(await download(timed,'#hub-export-data'));
  const examDraft = paused.drafts['quiz:4'];
  assert.equal(examDraft.lastReport,undefined);
  for (const key of ['steps','statements','learning_objectives','knowledge_points']) {
    const broken = structuredClone(paused);
    broken.drafts['quiz:4'].chapterSnapshot.questions[0][key] = [{}];
    const before = await read(timed);
    await choose(timed,broken);
    await timed.waitForFunction(() => !document.querySelector('#hub-import-file').value);
    assert.match(await timed.innerText('#hub-toast'),/saved session is invalid/);
    assert.deepEqual(await read(timed),before);
  }
  const itemId = examDraft.state.order[0];
  for (const cache of [undefined, {items:[]}, paused.history[0]]) {
    const oldDraft = structuredClone(paused);
    const activeDraft = oldDraft.drafts['quiz:4'];
    activeDraft.state.answers[itemId] = 'C';
    if (cache) activeDraft.lastReport = cache;
    const local = await open(path.join(output,'bilingual-timed.html'));
    await importData(local,oldDraft);
    await local.click('#nav-history');
    await local.click('[data-record-id] button');
    await local.click('#hub-end-exam');
    await local.click('#hub-confirm-yes');
    await local.waitForSelector('#snapshot-next');
    await local.reload();
    assert.equal(await local.isVisible('#hub-warning'),false);
    const latest = await read(local);
    assert.equal(latest.history[0].status,'completed');
    assert.equal(latest.history[0].items[0].selected,'C');
    assert.equal(latest.history[0].earned,2.5);
    assert.equal(latest.history[0].max,11.5);
    assert.equal(latest.history[1].items[0].selected,'A');
    assert.deepEqual(latest.drafts,{});
    await local.context().close();
  }
  mark('malformed question lists rejected and frozen answers scored despite missing, malformed or stale legacy caches');
  const invalidSubset = structuredClone(paused);
  const savedState = invalidSubset.drafts['quiz:4'].state;
  savedState.mode = 'practice';
  savedState.subsetIds = ['T-Q02'];
  savedState.order = ['T-Q02'];
  savedState.currentId = 'T-Q02';
  savedState.answers = {'T-Q01':'A'};
  invalidSubset.history = [];
  await choose(timed,invalidSubset);
  await timed.waitForFunction(() => !document.querySelector('#hub-import-file').value);
  assert.match(await timed.innerText('#hub-toast'),/saved session is invalid/);
  assert.equal(await timed.locator('#hub-dialog[open]').count(),0);
  const remote = await open(path.join(output,'bilingual-timed.html'));
  await importData(remote,paused);
  await remote.click('#nav-home');
  await remote.click('#today-start');
  await remote.click('#qz-submit');
  await remote.click('#hub-confirm-yes');
  await remote.waitForSelector('#snapshot-next');
  await remote.click('#nav-data');
  const otherHistory = await download(remote,'#hub-export-history');
  const beforeConflict = await read(timed);
  await choose(timed,otherHistory,true);
  await timed.waitForFunction(() => !document.querySelector('#hub-import-history-file').value);
  assert.match(await timed.innerText('#hub-toast'),/Conflicting records/);
  assert.deepEqual(await read(timed),beforeConflict);
  assert.equal(await timed.locator('#hub-dialog[open]').count(),0);
  mark('out-of-subset answers and completion conflicting with a live exam on another device rejected');
  examDraft.elapsedMs = 61000;
  await importData(timed,paused);
  await timed.click('#nav-home');
  await timed.click('#today-start');
  await timed.waitForSelector('#snapshot-next');
  const finished = await read(timed);
  assert.equal(finished.drafts['quiz:4'],undefined);
  assert.equal(finished.history.filter(r=>r.status==='completed').length,1);
  assert.equal(finished.history[0].max,11.5);
  assert.equal(finished.history[0].items[0].selected,'A');
  await timed.click('#nav-home');
  assert.equal(await timed.innerText('.daily-total strong'),'2');
  mark('literal source text, details search, fractional marks, sealed exam, expiry on resume and one completion');
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  mark('no uncaught browser errors or automatic external requests');
  summary.status='PASS';
}

run().catch(async error => {
  console.error(error);
  summary.status='FAIL';
  if (last) await last.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});
  process.exitCode=1;
}).finally(async () => {
  if (browser) await browser.close();
  await fs.writeFile(path.join(output,'result.json'), JSON.stringify(summary,null,2)+'\n');
});
