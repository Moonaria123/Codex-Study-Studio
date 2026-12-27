(function () {
  'use strict';
  const {t, ui, locale} = HubI18n;
  const SCHEMA = 'study-studio-history-v1';
  const MARKER = 'study-studio-history-data';
  const list = value => Array.isArray(value) ? value : [];
  const text = value => value == null ? '' : String(value);
  const escape = value => text(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const paragraph = value => `<p>${escape(value)}</p>`;

  function validateEnvelope(value) {
    if (!plain(value) || value.schema !== SCHEMA || typeof value.moduleId !== 'string' || !value.moduleId.trim() || (value.courseTitle !== undefined && typeof value.courseTitle !== 'string') || (value.timeZone !== undefined && typeof value.timeZone !== 'string') || typeof value.exportedAt !== 'string' || !Number.isFinite(Date.parse(value.exportedAt)) || !Array.isArray(value.history) || !value.history.every(plain)) {
      throw new Error('Unsupported history archive structure.');
    }
    return value;
  }

  function duration(value) {
    const seconds = Math.floor(Math.max(0, Number(value) || 0) / 1000);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds % 3600 / 60);
    const rest = seconds % 60;
    return `${hours ? hours + 'h ' : ''}${minutes}m ${String(rest).padStart(2, '0')}s`;
  }

  function date(value, timeZone) {
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed.toLocaleString(locale(), { timeZone, dateStyle: 'medium', timeStyle: 'short' }) : text(value);
  }

  function itemHTML(item, index, record, sealed) {
    const flash = record.kind === 'flashcards';
    const options = plain(item.options) ? Object.entries(item.options) : [];
    const selected = item.selected == null ? (flash ? t('Not rated') : t('Unanswered')) : flash ? item.selected === 'known' ? t('Got it') : item.selected === 'review' ? t('Needs review') : text(item.selected) : text(item.selected);
    let html = `<article class="ha-item"><h3>${index + 1}. ${escape(item.itemId)}${item.topic ? ' · ' + escape(item.topic) : ''}</h3>`;
    html += `<p class="ha-meta">${escape(item.marks)} ${ui(Number(item.marks) === 1 ? 'mark' : 'marks','分')} · ${t('Source section / locator ')}${escape(item.section || ui('not supplied','未提供'))}${item.pages?.length ? ' · ' + t('Printed pages ') + escape(item.pages.join(', ')) : ''}</p>`;
    if (item.scenario) html += `<section class="ha-scenario"><h4>${escape(item.scenarioTitle || t('Shared scenario'))}</h4>${paragraph(item.scenario)}</section>`;
    html += `<p class="ha-question">${escape(item.question)}</p>`;
    if (list(item.statements).length) html += `<ol type="I" class="ha-statements">${item.statements.map(statement => `<li>${escape(statement)}</li>`).join('')}</ol>`;
    if (options.length) html += `<ul class="ha-options">${options.map(([key, value]) => `<li><strong>${escape(key)}.</strong> ${escape(value)}</li>`).join('')}</ul>`;
    html += `<p class="ha-selected"><strong>${flash ? t('Your recall') : t('Your answer')}</strong> ${escape(selected)}</p>`;
    if (sealed) {
      html += '<p class="ha-sealed">' + ui('Feedback is hidden until you submit this exam in the Study Hub.', '在学习网页中交卷后可查看解析。') + '</p>';
    } else {
      const verdict = flash ? item.selected == null ? t('Not rated') : ui('Self-assessed · ','自评 · ') + selected : item.correct === true ? t('Correct') : item.correct === false ? t('Incorrect') : t('Unanswered');
      html += `<p class="ha-verdict"><strong>${escape(verdict)}</strong> · ${escape(item.earned)} / ${escape(item.marks)} ${flash ? ui('self-assessed marks','自评分') : ui('marks','分')}</p>`;
      html += `<section class="ha-feedback"><h4>${flash ? t('Answer') : t('Correct answer')}</h4>${paragraph(item.correctAnswer)}`;
      if (item.explanation) html += '<h4>' + t('Explanation') + '</h4>' + paragraph(item.explanation);
      if (plain(item.optionAnalysis) && Object.keys(item.optionAnalysis).length) {
        html += `<h4>${ui('Option analysis','逐项解析')}</h4><ul>${Object.entries(item.optionAnalysis).map(([key, value]) => `<li><strong>${escape(key)}:</strong> ${escape(value)}</li>`).join('')}</ul>`;
      }
      if (list(item.steps).length) html += `<h4>${t('Worked steps')}</h4><ol>${item.steps.map(step => `<li>${escape(step)}</li>`).join('')}</ol>`;
      if (item.pitfall) html += '<h4>' + t('Common pitfall') + '</h4>' + paragraph(item.pitfall);
      if (item.examTip) html += '<h4>' + t('Exam technique') + '</h4>' + paragraph(item.examTip);
      html += '</section>';
    }
    return html + '</article>';
  }

  function makeHTML({ moduleId, courseTitle, timeZone, history, sealedSessionIds, exportedAt } = {}) {
    const payload = validateEnvelope({ schema: SCHEMA, moduleId, courseTitle: text(courseTitle) || 'Study course', timeZone: text(timeZone) || 'UTC', exportedAt: exportedAt || new Date().toISOString(), history });
    const sealedIds = new Set(sealedSessionIds || []);
    const chapters = [...new Set(history.map(record => text(record.chapterId)))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    const completed = history.filter(record => record.status === 'completed').length;
    const paused = history.filter(record => record.status === 'paused').length;
    const records = history.map((record, index) => {
      const sealed = record.mode === 'exam' && record.status === 'paused' && sealedIds.has(record.sessionId);
      const flash = record.kind === 'flashcards';
      const tool = flash ? t('Flashcards') : ui('Quiz','测验');
      const score = sealed ? t('Score hidden until submission') : `${escape(record.earned)} / ${escape(record.max)} ${flash ? ui('self-assessed marks','自评分') : ui('marks','分')}`;
      const status = record.status === 'completed' ? t('Completed') : t('Saved checkpoint');
      const mode = record.mode === 'exam' ? ui('Exam','考试') : flash ? ui('Self-assessment','自评') : t('Practice');
      let html = `<details class="ha-attempt" data-chapter="${escape(record.chapterId)}" data-tool="${escape(record.kind)}"><summary><span class="ha-attempt-title">${ui('Record','记录')} ${index + 1} · ${t('Chapter')} ${escape(record.chapterId)} · ${tool}</span><span class="ha-attempt-meta">${escape(date(record.recordedAt, payload.timeZone))} · ${status} · ${score} · ${escape(duration(record.elapsedMs))}</span></summary><div class="ha-attempt-body">`;
      html += `<h2>${escape(record.chapterTitle || 'Chapter ' + record.chapterId)}</h2><p>${tool} · ${mode} · ${status} · ${t('Answered')} ${escape(record.answered)} / ${escape(record.total)} · ${t('Active study time')} ${escape(duration(record.elapsedMs))}</p>`;
      if (sealed) html += '<p class="ha-sealed">' + ui('Unsubmitted exam. Resume or submit it in the Study Hub to see scores and feedback.', '考试尚未交卷。请在学习网页中继续或交卷后查看分数与解析。') + '</p>';
      else html += `<p class="ha-score"><strong>${flash ? t('Self-assessed score') : t('Score')} · ${score}</strong></p>`;
      if (flash) html += '<p class="ha-meta">' + ui('Flashcard scores reflect your own ratings.', '闪卡得分来自你的自评。') + '</p>';
      html += `<p class="ha-meta">${ui('Record ID','记录编号')} ${escape(record.id)} · ${ui('Session ID','作答编号')} ${escape(record.sessionId)}</p>`;
      html += list(record.items).map((item, itemIndex) => itemHTML(item, itemIndex, record, sealed)).join('');
      return html + '</div></details>';
    }).join('');
    const json = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    return `<!doctype html>
<!-- Study Hub runtime · https://polyformproject.org/licenses/noncommercial/1.0.0
Required Notice: Copyright (c) 2026 Moonaria123 (https://github.com/Moonaria123/Codex-Study-Studio)
-->
<html lang="${ui('en','zh-CN')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>${escape(payload.courseTitle)} · ${ui('Study history archive','学习记录报告')}</title>
<style>
:root{color-scheme:light;--ink:#152438;--muted:#52667d;--line:#cdd8e3;--accent:#165a89;--panel:#f2f6fa}*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--ink);font:16px/1.65 system-ui,-apple-system,Segoe UI,sans-serif;overflow-wrap:anywhere}main{max-width:1100px;margin:auto;padding:32px 24px}h1,h2,h3,h4{line-height:1.3}h1{font-size:clamp(1.8rem,4vw,2.8rem);margin:0 0 .6rem}h2{font-size:1.4rem}h3{font-size:1.1rem}h4{font-size:1rem;margin:1.1rem 0 .3rem}p{white-space:pre-wrap;margin:.6rem 0}.ha-eyebrow{color:var(--accent);font-weight:700;letter-spacing:.08em;text-transform:uppercase}.ha-meta,.ha-attempt-meta{color:var(--muted);font-size:.9rem}.ha-stats{display:flex;flex-wrap:wrap;gap:12px;margin:24px 0}.ha-stat{flex:1 1 150px;padding:16px;background:var(--panel);border:1px solid var(--line);border-radius:10px}.ha-stat strong{display:block;font-size:1.5rem}.ha-controls{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:20px 0}.ha-controls label{display:flex;gap:8px;align-items:center}.ha-controls select,.ha-controls button{font:inherit;min-height:44px;padding:8px 12px;border:1px solid var(--line);border-radius:8px;color:var(--ink);background:#fff;max-width:100%}.ha-controls button{cursor:pointer}.ha-controls button:hover{border-color:var(--accent)}button:focus-visible,select:focus-visible,summary:focus-visible{outline:3px solid var(--accent);outline-offset:3px}.ha-attempt{border:1px solid var(--line);border-radius:12px;margin:16px 0;overflow:hidden}.ha-attempt>summary{padding:18px;background:var(--panel);cursor:pointer}.ha-attempt-title{font-weight:700}.ha-attempt-meta{display:block;margin-top:5px}.ha-attempt-body{padding:20px}.ha-item{border-top:1px solid var(--line);padding:18px 0}.ha-item:first-of-type{margin-top:20px}.ha-question{font-weight:650}.ha-scenario,.ha-feedback{background:var(--panel);border-radius:8px;padding:14px;margin:14px 0}.ha-scenario h4{margin-top:0}.ha-statements{padding-left:2.4rem;list-style-type:upper-roman}.ha-options{list-style:none;padding-left:0}.ha-options li{padding:9px 12px;border:1px solid var(--line);border-radius:7px;margin:7px 0}li{white-space:pre-wrap;margin:.4rem 0}.ha-selected{font-weight:500}.ha-score{font-size:1.15rem}.ha-sealed{padding:12px 15px;border-left:4px solid #a87000;background:#fff6dc}.ha-footer{margin-top:28px;padding-top:18px;border-top:1px solid var(--line);color:var(--muted);font-size:.85rem}[hidden]{display:none!important}@media(max-width:480px){main{padding:22px 14px}.ha-attempt-body{padding:14px}.ha-attempt>summary{padding:14px}.ha-controls label{flex:1 1 100%}.ha-controls select{flex:1;min-width:0}.ha-stat{flex-basis:120px}}@media print{body{font-size:10pt}main{max-width:none;padding:0}.ha-controls,.ha-screen-note{display:none!important}.ha-attempt{border:0;border-radius:0;break-before:page}.ha-attempt>summary{padding:0 0 12px;background:#fff}.ha-attempt-body{padding:0}.ha-attempt::details-content{content-visibility:visible}.ha-item{break-inside:auto}.ha-item h3,.ha-item h4,.ha-question{break-after:avoid}.ha-options li,.ha-statements li{break-inside:avoid}.ha-scenario,.ha-feedback{background:#fff;border:1px solid #ccc}.ha-stats{margin:12px 0}.ha-stat{padding:8px}.ha-footer{font-size:8pt}}
</style></head><body><main>
<p class="ha-eyebrow">${escape(payload.courseTitle)}</p><h1>${ui('Study history archive','学习记录报告')}</h1>
<p>${ui('Exported','导出于')} ${escape(date(payload.exportedAt, payload.timeZone))} · ${escape(moduleId)}</p>
<p class="ha-screen-note">${ui('Open a record below or import this report to merge its history. To resume unfinished work, open the Study Hub.', '可在此回看历史记录，或将此报告导入学习网页以合并历史。续学请打开学习网页。')}</p>
<div class="ha-stats"><div class="ha-stat"><strong>${history.length}</strong>${ui('History records','历史记录')}</div><div class="ha-stat"><strong>${completed}</strong>${ui('Completed records','已完成练习')}</div><div class="ha-stat"><strong>${paused}</strong>${t('Saved checkpoints')}</div><div class="ha-stat"><strong>${chapters.length}</strong>${ui('Chapters','章节数')}</div></div>
<div class="ha-controls"><label for="ha-chapter">${t('Chapter')} <select id="ha-chapter"><option value="all">${t('All chapters')}</option>${chapters.map(chapter => `<option value="${escape(chapter)}">${t('Chapter')} ${escape(chapter)}</option>`).join('')}</select></label><label for="ha-tool">${t('Tool')} <select id="ha-tool"><option value="all">${t('All tools')}</option><option value="quiz">${ui('Quiz','测验')}</option><option value="flashcards">${t('Flashcards')}</option></select></label><button id="ha-expand" type="button">${t('Expand all')}</button><button id="ha-collapse" type="button">${t('Collapse all')}</button><button id="ha-print" type="button">${t('Print / Save as PDF')}</button></div>
<p id="ha-count" class="ha-meta" role="status" aria-live="polite">${history.length}${ui(' records shown', ' 份记录')}</p>
<div id="ha-records">${records || '<p>' + ui('No history records were included in this export.', '没有历史记录。') + '</p>'}</div>
<p class="ha-footer">${ui('Each record retains the original question, response, rating and source. Course time zone', '每份记录保留当时的原题、作答、自评和来源。课程时区')} · ${escape(payload.timeZone)}</p>
</main>
<script type="application/json" id="${MARKER}">${json}</script>
<script>(function(){'use strict';const records=Array.from(document.querySelectorAll('.ha-attempt'));const chapter=document.getElementById('ha-chapter'),tool=document.getElementById('ha-tool');function filter(){let count=0;records.forEach(record=>{record.hidden=(chapter.value!=='all'&&record.dataset.chapter!==chapter.value)||(tool.value!=='all'&&record.dataset.tool!==tool.value);if(!record.hidden)count++;});document.getElementById('ha-count').textContent=count+'${ui(' records shown',' 份记录')}';}chapter.addEventListener('change',filter);tool.addEventListener('change',filter);document.getElementById('ha-expand').addEventListener('click',()=>records.forEach(record=>{if(!record.hidden)record.open=true}));document.getElementById('ha-collapse').addEventListener('click',()=>records.forEach(record=>{if(!record.hidden)record.open=false}));document.getElementById('ha-print').addEventListener('click',()=>window.print());let printStates=null;window.addEventListener('beforeprint',()=>{printStates=records.map(record=>record.open);records.forEach(record=>{if(!record.hidden)record.open=true});});window.addEventListener('afterprint',()=>{if(printStates)records.forEach((record,index)=>{record.open=printStates[index]});printStates=null;});}());</script>
</body></html>`;
  }

  function parseHTML(html) {
    if (typeof html !== 'string' || !html.trim()) throw new Error('Choose a non-empty history HTML archive.');
    const tags = /<!--[\s\S]*?(?:-->|$)|<([A-Za-z][A-Za-z0-9:-]*)\b((?:[^'"<>]|"[^"]*"|'[^']*')*)>/g;
    let match;
    let markerCount = 0;
    let raw = null;
    while ((match = tags.exec(html))) {
      if (!match[1]) continue;
      const tag = match[1].toLowerCase();
      const attributes = [];
      const attributePattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let attribute;
      while ((attribute = attributePattern.exec(match[2]))) attributes.push([attribute[1].toLowerCase(), attribute[2] ?? attribute[3] ?? attribute[4] ?? '']);
      const ids = attributes.filter(([name]) => name === 'id');
      const isMarker = ids.some(([, value]) => value === MARKER);
      if (isMarker) {
        markerCount++;
        if (markerCount > 1 || ids.length !== 1) throw new Error('The archive contains duplicate history markers.');
        const types = attributes.filter(([name]) => name === 'type');
        if (tag !== 'script' || types.length !== 1 || types[0][1].toLowerCase().trim() !== 'application/json') throw new Error('The history marker must contain application/json data.');
      }
      // Raw-text elements are skipped as text; no imported element is created or executed.
      if (['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes'].includes(tag)) {
        const closing = new RegExp('</' + tag + '\\s*>', 'gi');
        closing.lastIndex = tags.lastIndex;
        const end = closing.exec(html);
        if (!end) {
          if (isMarker) throw new Error('The history data element is incomplete.');
          break;
        }
        if (isMarker) raw = html.slice(tags.lastIndex, end.index);
        tags.lastIndex = closing.lastIndex;
      }
    }
    if (markerCount !== 1 || raw === null) throw new Error('No Study Studio history data marker was found.');
    let payload;
    try { payload = JSON.parse(raw); } catch (_) { throw new Error('The history archive contains invalid JSON.'); }
    return validateEnvelope(payload);
  }

  window.HubArchive = { makeHTML, parseHTML };
}());
