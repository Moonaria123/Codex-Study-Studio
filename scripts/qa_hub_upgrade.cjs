// Compare old and new copies in isolated browser profiles. All learner records are synthetic.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { chromium } = require('playwright');

const [before, after] = process.argv.slice(2).map(file => pathToFileURL(path.resolve(file)).href);
if (!before || !after || before === after) throw Error('Supply separate old and new Study Hub paths.');
const channel = process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : '');
const errors = [], requests = [];
const data = page => page.evaluate(() => JSON.parse(document.querySelector('#hub-content').textContent));
const state = page => page.evaluate(() => {
  const key = JSON.parse(document.querySelector('#hub-content').textContent).storageKey;
  return JSON.parse(localStorage.getItem(key));
});
async function pageFor(browser, file) {
  const context = await browser.newContext({acceptDownloads:true, viewport:{width:1280,height:900}});
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (!['file:','blob:','data:'].includes(new URL(request.url()).protocol)) requests.push(request.resourceType());
  });
  await page.goto(file);
  await page.waitForSelector('#open-quiz');
  return page;
}
async function open(page, kind, id) {
  await page.click('#nav-home');
  await page.click('#open-' + kind);
  await page.click('#chapter-' + kind + '-' + id);
}
async function save(page) {
  await page.click('#nav-home');
  await page.click('#hub-exit-save');
}
async function downloadBackup(page) {
  await page.click('#nav-data');
  const pending = page.waitForEvent('download');
  await page.click('#hub-export-data');
  const item = await pending;
  return JSON.parse(await fs.readFile(await item.path(), 'utf8'));
}
function allNodes(root) {
  return root ? [root, ...root.children.flatMap(allNodes)] : [];
}
(async () => {
  const browser = await chromium.launch({headless:true, ...(channel ? {channel} : {})});
  try {
    const old = await pageFor(browser, before);
    const fresh = await pageFor(browser, after);
    const [source, result] = await Promise.all([data(old), data(fresh)]);
    assert.equal(result.moduleId, source.moduleId);
    assert.equal(result.contentVersion, source.contentVersion);
    if (source.storageKey) assert.equal(result.storageKey, source.storageKey);
    assert.deepEqual(result.chapters.map(c => c.id), source.chapters.map(c => c.id));
    let totalNodes = 0, totalCards = 0, totalQuestions = 0, localLinks = 0;
    for (const [index, oldChapter] of source.chapters.entries()) {
      const next = result.chapters[index];
      const oldNodes = allNodes(oldChapter.root), newNodes = allNodes(next.root);
      assert.deepEqual(newNodes.map(node => node.id), oldNodes.map(node => node.id));
      for (const [i, node] of oldNodes.entries()) {
        const updated = newNodes[i];
        for (const key of ['label','summary','details','pages','section']) assert.deepEqual(updated[key], node[key]);
        if (node.source) {
          for (const key of ['title','edition','pdfPages']) assert.deepEqual(updated.source[key],node.source[key]);
          if (node.source.url) {
            const a = new URL(node.source.url, before), b = new URL(updated.source.url, after);
            assert.equal(a.href,b.href);
            if (b.protocol === 'file:') {
              await fs.access(fileURLToPath(b));
              localLinks++;
            }
          }
        }
      }
      for (const [i, card] of oldChapter.cards.entries()) {
        for (const key of ['id','question','answer','section','pages','hint','explanation']) assert.deepEqual(next.cards[i][key],card[key]);
      }
      assert.equal(next.cards.length, oldChapter.cards.length);
      assert.equal(next.questions.length, oldChapter.questions.length);
      for (const [i, question] of oldChapter.questions.entries()) {
        for (const key of ['id','stem','options','answer','explanation','marks','pages','subsection']) assert.deepEqual(next.questions[i][key],question[key]);
      }
      totalNodes += newNodes.length;
      totalCards += next.cards.length;
      totalQuestions += next.questions.length;
    }
    const first = source.chapters[0].id;
    const last = source.chapters.at(-1).id;
    await open(old,'mindmap',first);
    await old.click('#mm-expand-all');
    await old.click('#mm-zoom-in');
    await old.click('#nav-home');
    await open(old,'flashcards',first);
    await old.click('[data-action="fc-flip"]');
    await old.click('[data-action="fc-rate-review"]');
    await save(old);
    await open(old,'quiz',last);
    const hasExam = await old.locator('#qz-mode option[value="exam"]').count() > 0;
    if (hasExam) await old.selectOption('#qz-mode','exam');
    await old.check('#qz-option-A');
    await old.click('#qz-flag');
    await save(old);
    const backup = await downloadBackup(old);
    assert.equal(backup.history.length,2);
    assert.equal(Object.keys(backup.drafts).length,2);
    assert.equal(await fresh.evaluate(() => localStorage.length),0);
    await fresh.click('#nav-data');
    await fresh.locator('#hub-import-file').setInputFiles({name:'before.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
    await fresh.click('#hub-confirm-yes');
    await fresh.waitForFunction(() => document.querySelector('#hub-toast').textContent.includes('Study data restored'));
    let upgraded = await state(fresh);
    assert.deepEqual(upgraded.history, backup.history);
    assert.deepEqual(upgraded.maps, backup.maps);
    assert.deepEqual(upgraded.libraries, backup.libraries);
    assert.equal(upgraded.settings.light,backup.settings.light);
    for (const [key, d] of Object.entries(backup.drafts)) {
      assert.equal(upgraded.drafts[key].id,d.id);
      assert.deepEqual(upgraded.drafts[key].state,d.state);
      assert.equal(upgraded.drafts[key].elapsedMs,d.elapsedMs);
    }
    await fresh.reload();
    assert.equal(await fresh.locator('[data-draft-key]').count(),2);
    if (source.chapters.length > 1) {
      await fresh.click('#nav-plan');
      await fresh.selectOption('#plan-chapter',first);
      await fresh.fill('#plan-minutes','10');
      await fresh.click('#plan-save');
      await fresh.click('#plan-today');
      assert.equal(await fresh.locator('[data-draft-key]').count(),2);
      assert.match(await fresh.innerText('.agenda h2'),/Continue/);
      assert.equal((await state(fresh)).settings.plan.chapterId,first);
      assert.ok(!(await fresh.innerText('.agenda')).includes('Resume exam'));
    }
    await fresh.click('[data-draft-key="quiz:' + last + '"] button');
    assert.equal(await fresh.isChecked('#qz-option-A'),true);
    assert.equal(await fresh.getAttribute('#qz-flag','aria-pressed'),'true');
    if (hasExam) {
      assert.equal(await fresh.inputValue('#qz-mode'),'exam');
      assert.equal(await fresh.locator('#qz-check, #qz-feedback, .concept-links').count(),0);
      const limit = (await state(fresh)).drafts['quiz:'+last].chapterSnapshot.examDurationMinutes;
      assert.equal(limit, result.chapters.at(-1).examDurationMinutes);
      assert.ok(limit > 0);
    }
    await save(fresh);
    await fresh.click('[data-draft-key="flashcards:' + first + '"] button');
    assert.equal(await fresh.locator('.fc-review-count').textContent(),'1');
    await fresh.click('[data-action="fc-flip"]');
    if (localLinks) {
      await fresh.click('.related-concepts summary');
      await fresh.locator('.related-concepts button').first().click();
      assert.ok(await fresh.locator('#concept-dialog[open] a').count());
      await fresh.keyboard.press('Escape');
    }
    await save(fresh);
    await open(fresh,'mindmap',first);
    assert.deepEqual((await state(fresh)).maps[first].expandedIds,backup.maps[first].expandedIds);
    upgraded = await state(fresh);
    for (const oldRecord of backup.history) assert.deepEqual(upgraded.history.find(r => r.id === oldRecord.id),oldRecord);
    assert.deepEqual(errors,[]);
    assert.deepEqual(requests,[]);
    console.log(JSON.stringify({status:'PASS',browser:browser.version(),chapters:source.chapters.length,totalNodes,totalCards,totalQuestions,
      localLinks,hasExam,originalHistory:backup.history.length,draftsRestored:2,externalRequests:requests.length}));
  } finally { await browser.close(); }
})().catch(error => {console.error(error.message.slice(0,850)); process.exitCode=1;});
