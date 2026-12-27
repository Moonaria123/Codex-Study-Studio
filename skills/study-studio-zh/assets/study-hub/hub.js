(() => {
'use strict';
const DATA = JSON.parse(document.getElementById('hub-content').textContent);
const KEY = DATA.storageKey, MODULES = window.HubModules;
const TZ = DATA.timeZone, PREFIX = DATA.downloadPrefix, COURSE = DATA.courseTitle;
const { t, ui, locale } = HubI18n;
const { icon, chapterName, tool } = StudyDashboard;
const { dayAt, validDay, validPlan, identity } = StudyPlanner;
const $ = id => document.getElementById(id);
const clone = value => JSON.parse(JSON.stringify(value));
const chapters = new Map(DATA.chapters.map(c => [c.id, c]));
const chapterLabel = id => chapterName(chapters.get(id) || {number:id});
const routes = ['home', 'plan', 'history', 'mistakes', 'data'];
const requestedLocale = new URLSearchParams(location.search).get('lang');
const initialLanguage = ['en','zh-CN'].includes(requestedLocale) ? requestedLocale : DATA.interfaceLanguage;
const defaults = () => ({
  schema: 1, moduleId: DATA.moduleId, maps: {}, mapReviews: {}, drafts: {}, history: [], libraries: {},
  settings: { light: true, language: initialLanguage, plan: clone(DATA.studyPlan) }
});
let store = defaults(), active = null, saveTimer = null, toastTimer = null, currentRoute = { page:'home' };
let storageOK = true, lastSaved = null, dialogResolve = null, displayedDay = null, unreadable = false;
const analyse = () => StudyPlanner.analyse(DATA, store, MODULES.flashcards.availableCards);
const savedFor = (records, id) => Object.hasOwn(records, id) ? records[id] : null;
function e(tag,cls,text){const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined&&text!==null)node.textContent=String(text);return node;}
function add(parent,...children){parent.append(...children.filter(Boolean));return parent;}
function button(label,handler,cls='',id){const b=e('button',cls,label);b.type='button';if(id)b.id=id;b.addEventListener('click',handler);return b;}
function notify(message){clearTimeout(toastTimer);$('hub-toast').textContent=message;$('hub-toast').hidden=false;toastTimer=setTimeout(()=>$('hub-toast').hidden=true,4500);}
function warn(message){$('hub-warning').textContent=message;$('hub-warning').hidden=false;}
function unsafeKeys(value){if(!value||typeof value!=='object')return false;return Object.keys(value).some(k=>['__proto__','prototype','constructor'].includes(k)||unsafeKeys(value[k]));}
const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const stringList=value=>Array.isArray(value)&&value.every(v=>typeof v==='string');
const pageList=value=>Array.isArray(value)&&value.every(v=>Number.isInteger(v)&&v>0);
const stringMap=value=>plain(value)&&Object.values(value).every(v=>typeof v==='string');
function validSnapshotItem(item){return plain(item)&&['itemId','question','correctAnswer','topic','section','explanation','pitfall'].every(k=>typeof item[k]==='string')&&pageList(item.pages)&&stringList(item.statements)&&stringList(item.steps)&&stringMap(item.options)&&stringMap(item.optionAnalysis)&&(item.selected===null||typeof item.selected==='string')&&(item.correct===null||typeof item.correct==='boolean')&&Number.isFinite(item.marks)&&item.marks>0&&Number.isFinite(item.earned)&&item.earned>=0&&item.earned<=item.marks;}
const validChapterId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(value);
function validChapterSnapshot(c,chapterId){return plain(c)&&String(c.id)===chapterId&&typeof c.title==='string'&&Array.isArray(c.cards)&&c.cards.length<=5000&&c.cards.every(x=>plain(x)&&['id','question','answer','explanation','section','topic','kind','hint','pitfall'].every(k=>typeof x[k]==='string')&&pageList(x.pages))&&Array.isArray(c.questions)&&c.questions.length<=5000&&c.questions.every(x=>plain(x)&&typeof x.id==='string'&&typeof x.stem==='string'&&stringMap(x.options)&&typeof x.answer==='string'&&Object.hasOwn(x.options,x.answer)&&pageList(x.pages)&&Number.isFinite(x.marks)&&x.marks>0);}
function validateStore(value){
 if(!value||value.schema!==1||value.moduleId!==DATA.moduleId||unsafeKeys(value))throw Error(t('This is not a compatible study backup for this course.'));
 const next=defaults();
 for(const key of ['maps','drafts','libraries']){if(value[key]===null||typeof value[key]!=='object'||Array.isArray(value[key]))throw Error(ui('The backup has an invalid '+key+' section.', '备份中的 '+key+' 格式不正确。'));next[key]=value[key];}
 // Import byte limits already bound the file. Never reject the hub's own 5,001st snapshot.
 if (!Array.isArray(value.history)) throw Error(t('The history section is invalid.'));
 for(const [key,d] of Object.entries(next.drafts))if(!plain(d)||!['flashcards','quiz'].includes(d.kind)||!validChapterId(d.chapterId)||key!==d.kind+':'+d.chapterId||!Number.isFinite(d.elapsedMs)||d.elapsedMs<0||typeof d.id!=='string'||!plain(d.state)||!validChapterSnapshot(d.chapterSnapshot,d.chapterId))throw Error(t('A saved session is invalid.'));
 for(const r of value.history){if(!plain(r)||typeof r.id!=='string'||typeof r.sessionId!=='string'||!validChapterId(r.chapterId)||!['flashcards','quiz'].includes(r.kind)||!['paused','completed'].includes(r.status)||!['practice','exam','self-assessment'].includes(r.mode)||!Array.isArray(r.items)||r.items.length>5000||!Number.isFinite(r.elapsedMs)||r.elapsedMs<0||!Number.isFinite(r.earned)||!Number.isFinite(r.max)||r.earned<0||r.earned>r.max||!Number.isInteger(r.total)||r.total!==r.items.length||!Number.isInteger(r.answered)||r.answered<0||r.answered>r.total||!Number.isFinite(Date.parse(r.recordedAt)))throw Error(t('A history snapshot is invalid.'));for(const item of r.items)if(!validSnapshotItem(item))throw Error(t('A snapshot question is invalid.'));}
 for(const [key,state] of Object.entries(next.maps))if(!validChapterId(key)||!plain(state))throw Error(t('A saved map is invalid.'));
 for (const [chapterId, library] of Object.entries(next.libraries)) {
   if (!validChapterId(chapterId)) throw Error(t('A saved card library is invalid.'));
   next.libraries[chapterId] = MODULES.flashcards.validateLibrary(library, chapters.get(chapterId));
 }
 for (const draft of Object.values(next.drafts)) {
   const state = draft.state;
   const invalid = () => { throw Error(t('A saved session is invalid.')); };
   const configured = chapters.get(draft.chapterId);
   if (draft.kind === 'quiz' && !Object.hasOwn(draft.chapterSnapshot, 'examDurationMinutes')
       && draft.contentVersion === DATA.contentVersion && configured?.examDurationMinutes) {
     // Early hubs stored the timer separately from each frozen chapter.
     draft.chapterSnapshot.examDurationMinutes = configured.examDurationMinutes;
   }
   if (draft.kind === 'flashcards' && state.attemptCards !== undefined) state.attemptCards = MODULES.flashcards.cleanCards(state.attemptCards);
   const items = draft.kind === 'quiz' ? draft.chapterSnapshot.questions : state.attemptCards || draft.chapterSnapshot.cards;
   const ids = new Set(items.map(item => item.id));
   if (ids.size !== items.length || !draft.id || !Number.isFinite(Date.parse(draft.updatedAt))
       || state.submitted === true || (draft.kind === 'quiz' && !['practice','exam'].includes(state.mode))) invalid();
   if (draft.kind === 'quiz' && (!ids.size || items.some(item =>
       Object.keys(item.options).length !== 4 || !['A','B','C','D'].every(key => Object.hasOwn(item.options,key))
       || !['A','B','C','D'].includes(item.answer)
       || ['knowledge_points','learning_objectives','statements','steps'].some(key => item[key] !== undefined && !stringList(item[key]))
       || (item.option_analysis !== undefined && !stringMap(item.option_analysis))))) invalid();
   if (draft.kind === 'quiz' && !Number.isFinite(items.reduce((total, item) => total + item.marks, 0))) invalid();
   if (draft.kind === 'flashcards') MODULES.flashcards.cleanCards(draft.chapterSnapshot.cards);
   for (const key of ['order','subsetIds']) {
     if (state[key] !== undefined && (!stringList(state[key]) || new Set(state[key]).size !== state[key].length ||
         state[key].some(id => !ids.has(id)))) invalid();
   }
   const allowed = state.subsetIds?.length ? new Set(state.subsetIds) : ids;
   // Version 1 cached a whole second answer key. Derive scores from the frozen attempt instead.
   delete draft.lastReport;
   if (state.order && (state.order.length !== allowed.size || state.order.some(id => !allowed.has(id)))) invalid();
   if (state.currentId != null && !allowed.has(state.currentId)) invalid();
   const responses = draft.kind === 'quiz' ? state.answers : state.ratings;
   const choices = draft.kind === 'quiz' ? ['A','B','C','D'] : ['known','review'];
   if (responses !== undefined && (!plain(responses) || Object.entries(responses).some(([id, answer]) =>
       !allowed.has(id) || !choices.includes(answer)))) invalid();
   draft.total = allowed.size;
   draft.answered = Object.keys(responses || {}).length;
   if (draft.kind === 'quiz') {
     if (state.flags !== undefined && (Array.isArray(state.flags)
         ? state.flags.some(id => !allowed.has(id))
         : !plain(state.flags) || Object.entries(state.flags).some(([id, flag]) => !allowed.has(id) || typeof flag !== 'boolean'))) invalid();
     if (state.checked !== undefined && (!plain(state.checked) || Object.entries(state.checked).some(([id, checked]) =>
         !allowed.has(id) || typeof checked !== 'boolean' || (checked && (state.mode === 'exam' || !Object.hasOwn(responses || {}, id)))))) invalid();
   }
   if (draft.kind === 'quiz' && state.mode === 'exam' &&
       (!Number.isFinite(draft.chapterSnapshot.examDurationMinutes) || draft.chapterSnapshot.examDurationMinutes <= 0 ||
        state.subsetIds?.length || !Number.isFinite(state.examBaselineMs) || state.examBaselineMs < 0 ||
        state.examBaselineMs > draft.elapsedMs + 1)) invalid();
 }
 if (value.mapReviews !== undefined) {
   if (!plain(value.mapReviews) || Object.entries(value.mapReviews).some(([id, day]) =>
       !validChapterId(id) || !validDay(day))) throw Error(t('The saved reading progress is invalid.'));
   next.mapReviews = value.mapReviews;
 }
 if (value.settings !== undefined && (!plain(value.settings) ||
     (value.settings.light !== undefined && typeof value.settings.light !== 'boolean') ||
     (value.settings.language !== undefined && !['en','zh-CN'].includes(value.settings.language)))) {
   throw Error(t('The saved settings are invalid.'));
 }
 if (value.settings?.plan !== undefined && !validPlan(value.settings.plan)) throw Error(t('The saved plan is invalid.'));
 next.settings = { light: value.settings?.light ?? next.settings.light,
   language: value.settings?.language ?? initialLanguage, plan: value.settings?.plan ?? next.settings.plan };
 next.history = value.history;
 validateSessions(next.history, next.drafts);
 return next;
}
function validateSessions(history, drafts) {
  const ids = new Set(), sessions = new Map(), final = new Set(), activeIds = new Set();
  const conflict = () => { throw Error(ui(
    'Conflicting records for one attempt. Keep both backups and choose one complete version to restore.',
    '同一次作答存在冲突。请保留两份备份，再选其中一份完整记录恢复。')); };
  function register(sessionId, chapterId, kind, mode) {
    const scope = JSON.stringify([chapterId, kind, mode]);
    if (!sessionId || (sessions.has(sessionId) && sessions.get(sessionId) !== scope)) conflict();
    sessions.set(sessionId, scope);
  }
  for (const record of history) {
    if (!record.id || ids.has(record.id) || (record.kind === 'flashcards') !== (record.mode === 'self-assessment')) conflict();
    ids.add(record.id);
    register(record.sessionId, record.chapterId, record.kind, record.mode);
    if (record.status === 'completed') {
      if (final.has(record.sessionId)) conflict();
      final.add(record.sessionId);
    }
  }
  for (const draft of Object.values(drafts)) {
    register(draft.id, draft.chapterId, draft.kind, draft.kind === 'quiz' ? draft.state.mode : 'self-assessment');
    if (final.has(draft.id) || activeIds.has(draft.id)) conflict();
    activeIds.add(draft.id);
  }
}
try {
  lastSaved = localStorage.getItem(KEY);
  if (lastSaved !== null) store = validateStore(JSON.parse(lastSaved));
} catch (_) {
  storageOK = false;
  unreadable = lastSaved !== null;
  warn(t('Browser storage is unavailable or saved data could not be read. You can still study in this tab. Export a backup in Data & backup before closing it. Existing browser data has not been overwritten.'));
}

function storageMessage() {
  $('hub-storage').textContent = !storageOK ? ui('This tab only · export a backup before closing.', '仅保存在此标签页，关闭前请导出备份。')
    : lastSaved === null ? t('Progress is stored in this browser.')
    : t('Saved in this browser · ') + new Date().toLocaleTimeString(locale(), {timeZone:TZ, hour:'2-digit', minute:'2-digit', second:'2-digit'});
}

function writeCandidate(value) {
  const raw = JSON.stringify(value);
  if (localStorage.getItem(KEY) !== lastSaved) throw Error(t('Another tab changed this course. Export your work, then reload to view the latest version.'));
  if (raw !== lastSaved) localStorage.setItem(KEY, raw);
  lastSaved = raw;
}

function persist() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!storageOK) return false;
  try {
    writeCandidate(store);
    storageMessage();
    return true;
  } catch (error) {
    storageOK = false;
    storageMessage();
    warn(error.name === 'Error' ? error.message : t('Browser storage is full or unavailable. Current work is still in this tab. Export a backup in Data & backup before closing it.'));
    return false;
  }
}

// A failed replacement must leave the old in-memory records and theme visible.
function applyReplacement(candidate, fullRestore = false) {
  if (unreadable && !fullRestore) throw Error(ui('Export the unreadable data first and restore a complete backup before merging history.',
    '现有记录无法读取。请先保留原始数据并恢复完整备份，再合并历史。'));
  try { writeCandidate(candidate); }
  catch (error) { throw Error(error.name === 'Error' ? error.message : t('Storage could not be updated. Your previous data is unchanged.')); }
  clearTimeout(saveTimer);
  saveTimer = null;
  store = candidate;
  storageOK = true;
  unreadable = false;
  $('hub-warning').hidden = true;
  updateInterface();
  storageMessage();
}
function scheduleSave(){clearTimeout(saveTimer);saveTimer=setTimeout(persist,150);}
function id(){return globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);}
function time(ms){const sec=Math.floor(Math.max(0,ms)/1000),hours=Math.floor(sec/3600);return (hours?hours+':':'')+String(Math.floor(sec/60)%60).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');}
function date(value){const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString(locale(),{timeZone:TZ,dateStyle:'medium',timeStyle:'short'}):t('Unknown date');}
function ask(title,message,choices){
 return new Promise(resolve=>{if(dialogResolve){resolve('cancel');return;}dialogResolve=resolve;$('hub-dialog-title').textContent=title;$('hub-dialog-message').textContent=message;$('hub-dialog-actions').replaceChildren(...choices.map(c=>button(c.label,()=>closeDialog(c.value),c.class||'',c.id)));$('hub-dialog').showModal();});
}
function closeDialog(value){const resolve=dialogResolve;dialogResolve=null;$('hub-dialog').close();if(resolve)resolve(value);}
$('hub-dialog').addEventListener('cancel',event=>{event.preventDefault();closeDialog('cancel');});
const confirm=async({title,message,confirmLabel=t('Continue')})=>(await ask(title,message,[{value:'cancel',label:t('Cancel'),id:'hub-confirm-cancel'},{value:'yes',label:confirmLabel,class:'primary',id:'hub-confirm-yes'}]))==='yes';
function elapsed(){return active?.draft?active.draft.elapsedMs+(active.tick!==null?performance.now()-active.tick:0):0;}
function commitElapsed(){if(active?.draft&&active.tick!==null){active.draft.elapsedMs+=Math.max(0,performance.now()-active.tick);active.tick=performance.now();}}
function capture() {
  if (!active) return;
  const state = active.controller?.getState();
  if (active.kind === 'mindmap') {
    if (state) store.maps[active.chapterId] = state;
    return;
  }
  commitElapsed();
  const draft = active.draft;
  if (state) {
    draft.state = state;
    draft.answered = Object.keys(active.kind === 'quiz' ? state.answers : state.ratings).length;
    draft.total = state.order.length;
  }
  draft.updatedAt = new Date().toISOString();
  store.drafts[active.key] = draft;
}
function completedSession(sessionId){return store.history.some(r=>r.sessionId===sessionId&&r.status==='completed');}
function sealed(record){return record.mode==='exam'&&record.status==='paused'&&!completedSession(record.sessionId);}
function record(report,status,draft){
 const snapshot={...clone(report),id:id(),sessionId:draft.id,kind:draft.kind,chapterId:draft.chapterId,chapterTitle:draft.chapterSnapshot?.title||chapters.get(draft.chapterId)?.title||'Chapter '+draft.chapterId,status,startedAt:draft.startedAt,recordedAt:new Date().toISOString(),elapsedMs:Math.round(draft.elapsedMs),contentVersion:draft.contentVersion};
 store.history.unshift(snapshot);return snapshot;
}
function stop(){if(active){if($('concept-dialog').open)$('concept-dialog').close();active.controller?.destroy();active=null;}}
async function leave(){
 if(!active)return true;
 if(active.kind==='mindmap'){capture();persist();stop();return true;}
 const leaving=active;
 const decision=await ask(t('Leave this study session?'),t('Save your place to resume from Home, or discard this unfinished progress and start from the first item next time. Existing history records remain available.'),[
  {value:'cancel',label:t('Keep studying'),id:'hub-exit-cancel'},
  {value:'discard',label:t('Discard progress'),class:'danger',id:'hub-exit-discard'},
  {value:'save',label:t('Save and exit'),class:'primary',id:'hub-exit-save'}]);
 if(decision==='cancel'||active!==leaving)return false;
 capture();const draft=active.draft;
 if(decision==='save'){const report=active.controller.getReport();if(report?.answered>0)record(report,'paused',draft);}else delete store.drafts[active.key];
 stop();persist();return true;
}
async function navigate(route){if(!(await leave()))return;render(route);}
function heading(kicker,title,description){return add(e('div','hub-hero'),e('p','eyebrow',kicker),e('h1','',title),description?e('p','',description):null);}
function setTheme() {
  document.body.classList.toggle('light', store.settings.light);
  const control = $('hub-theme');
  control.replaceChildren(icon(store.settings.light ? 'moon' : 'sun'));
  control.title = store.settings.light ? t('Dark theme') : t('Light theme');
  control.setAttribute('aria-label', control.title);
  control.setAttribute('aria-pressed', String(store.settings.light));
  window.dispatchEvent(new Event('hub-theme-change'));
}

function updateInterface() {
  document.documentElement.lang = store.settings.language;
  $('hub-brand').setAttribute('aria-label', COURSE + ' · ' + t('Home'));
  $('hub-nav').setAttribute('aria-label', t('Main navigation'));
  $('hub-language').textContent = ui('中文', 'EN');
  $('hub-language').title = ui('切换到简体中文', 'Switch to English');
  $('hub-language').setAttribute('aria-label', $('hub-language').title);
  for (const [name, label] of Object.entries({ home:'Home', plan:'Study plan', history:'History', mistakes:'Mistake notebook', data:'Data & backup' })) {
    $('nav-' + name).textContent = t(label);
  }
  setTheme();
}

async function switchLanguage() {
  if (dialogResolve || $('concept-dialog').open) return;
  if (active && (active.controller?.isBusy?.() || active.completionQueued)) return;
  const session = active && {kind:active.kind, chapterId:active.chapterId, planned:active.planned};
  $('hub-toast').hidden = true;
  if (active) { capture(); stop(); }
  store.settings.language = ui('zh-CN', 'en');
  updateInterface();
  persist();
  if (session) await openSession(session.kind, session.chapterId, {planned:session.planned});
  else render(currentRoute);
}

function savePlan(plan) {
  store.settings.plan = plan;
  const saved = persist();
  render({page:'plan'});
  notify(saved ? ui('Plan saved. Today’s tasks have been updated.', '计划已保存，今日任务已更新。') : t('Progress is held in this tab. Export a backup before closing.'));
}

const dashboard = StudyDashboard.create({e, add, button, navigate, openSession, data:DATA, analyse, savePlan, time, date, download});

function render(route) {
  currentRoute = route;
  displayedDay = dayAt(Date.now(), TZ);
  const view = $('hub-view');
  view.replaceChildren();
  view.className = 'hub-main';
  for (const name of routes) $('nav-' + name).setAttribute('aria-current', route.page === name ? 'page' : 'false');
  if (route.page === 'home') dashboard.home(view);
  else if (route.page === 'plan') dashboard.planPage(view);
  else if (route.page === 'chapters') renderChapters(view, route.kind);
  else if (route.page === 'history') renderHistory(view);
  else if (route.page === 'snapshot') renderSnapshot(view, route.id);
  else if (route.page === 'mistakes') renderMistakes(view);
  else if (route.page === 'data') renderData(view);
  view.focus({preventScroll:true});
  window.scrollTo(0, 0);
}

function renderChapters(view, kind) {
  add(view, heading(t('CHOOSE A CHAPTER'), tool(kind), t('Each chapter opens inside this study file.')));
  const grid = e('div', 'hub-grid');
  for (const c of DATA.chapters.filter(chapter => chapter.modules.includes(kind))) {
    const count = kind === 'mindmap' ? countNodes(c.root) :
      kind === 'flashcards' ? MODULES.flashcards.availableCards(c,savedFor(store.libraries,c.id)).length : c.questions.length;
    const draft = store.drafts[kind + ':' + c.id];
    const noun = { mindmap:ui(' knowledge nodes',' 个知识点'), flashcards:ui(' revision cards',' 张闪卡'), quiz:ui(' questions',' 道题') }[kind];
    const tile = add(e('section','hub-tile'), e('p','eyebrow',chapterName(c)), e('h2','',c.title), e('p','',count + noun));
    const actions = e('div','hub-actions');
    if (draft) actions.append(button(t('Resume saved session'), () => openSession(kind,c.id), 'primary'));
    actions.append(button(kind === 'mindmap' ? t('Open mind map') : draft ? t('Start a new session') : t('Start studying'),
      () => openSession(kind, c.id, {fresh:!!draft}), '', 'chapter-' + kind + '-' + c.id));
    tile.append(actions);
    grid.append(tile);
  }
  view.append(grid);
}

function indexNodes(root) {
  const nodes = new Map();
  function visit(node) {
    if (!node || typeof node.id !== 'string' || nodes.has(node.id)) return;
    nodes.set(node.id, node);
    if (Array.isArray(node.children)) node.children.forEach(visit);
  }
  visit(root);
  return nodes;
}

const concepts = new Map(DATA.chapters.map(c => [c.id, indexNodes(c.root)]));
function addConceptLinks(parent, chapter, ids, item) {
  const nodes = concepts.get(chapter.id);
  const direct = [...new Set(Array.isArray(ids) ? ids : [])].map(id => nodes?.get(id)).filter(Boolean);
  const pages = new Set(item?.pages || []);
  const locator = item?.section || item?.subsection;
  const found = direct.length ? direct : [...(nodes?.values() || [])].filter(node =>
    pages.size ? node.pages.some(page => pages.has(page)) : locator && node.section === locator);
  if (!found.length) return false;
  const links = e('div','concept-links no-print');
  let wrapper = links;
  if (direct.length) links.append(e('span','small',ui('Review the concept', '回看知识点')));
  else {
    found.sort((a,b) => Number(b.section === locator) - Number(a.section === locator) || a.pages.length - b.pages.length);
    const title = pages.size ? ui('Other concepts on these printed pages','同页知识点') : ui('Concepts at this source location','同一出处的知识点');
    wrapper = add(e('details','related-concepts no-print'), e('summary','',title + ' (' + found.length + ')'), links);
  }
  for (const node of found) {
    const control = button(node.label, () => {
      const dialog = $('concept-dialog');
      const title = e('h2', '', node.label);
      title.id = 'concept-title';
      title.tabIndex = -1;
      const source = e('p', 'concept-source');
      const link = e('a','',t('Open source'));
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      MODULES.mindmap.describeSource(node,chapter,source,link);
      const close = button(ui('Return to study', '返回学习'), () => dialog.close(), 'primary','concept-close');
      dialog.replaceChildren(e('p','eyebrow',chapterName(chapter) + ' · ' + t('Mind maps')), title);
      add(dialog, node.summary ? e('p','',node.summary) : null,
        node.details ? e('p','',node.details) : null, node.exam ? e('p','',node.exam) : null,
        e('h3','',t('Source index')), source, !link.hidden ? link : null, add(e('div','hub-actions'),close));
      dialog.showModal();
      dialog.scrollTop = 0;
      title.focus({preventScroll:true});
    });
    control.dataset.conceptId = node.id;
    links.append(control);
  }
  parent.append(wrapper);
  return direct.length > 0;
}

function addPracticeLinks(parent, chapter, nodeId) {
  parent.replaceChildren();
  for (const kind of ['flashcards','quiz']) {
    if (!chapter.modules.includes(kind)) continue;
    const items = kind === 'quiz' ? chapter.questions : MODULES.flashcards.availableCards(chapter, savedFor(store.libraries,chapter.id));
    const ids = items.filter(item => (item.knowledge_ids || item.knowledge_points || []).includes(nodeId)).map(item => item.id);
    if (!ids.length) continue;
    const draft = store.drafts[kind + ':' + chapter.id];
    const text = draft ? ui('Resume ', '继续') + tool(kind) :
      (kind === 'quiz' ? ui('Try questions', '练习相关题目') : ui('Recall with cards', '复习相关闪卡')) + ' (' + ids.length + ')';
    const control = button(text, () => openSession(kind, chapter.id, draft ? {} : {subsetIds:ids}));
    control.dataset.practiceKind = kind;
    parent.append(control);
  }
  parent.hidden = !parent.childElementCount;
}
function countNodes(n){return 1+(n.children||[]).reduce((sum,c)=>sum+countNodes(c),0);}
async function openSession(kind, chapterId, options = {}) {
  chapterId = String(chapterId);
  if (!(await leave())) return;
  const chapter = chapters.get(chapterId);
  if (!chapter || !chapter.modules.includes(kind) || !MODULES[kind]) {
    notify(t('This learning tool is not available for this chapter.'));
    return;
  }
  const key = kind + ':' + chapterId;
  const previous = kind === 'mindmap' ? null : store.drafts[key];
  let draft = previous;
  if (options.subsetIds) {
    const items = kind === 'quiz' ? chapter.questions : MODULES.flashcards.availableCards(chapter, savedFor(store.libraries,chapterId));
    const available = new Set(items.map(item => item.id));
    if (!options.subsetIds.length || options.subsetIds.some(item => !available.has(item))) {
      notify(t('The selected items are no longer available. Your progress is unchanged.'));
      return;
    }
    if (draft) {
      const resume = await confirm({ title:ui('There is already a saved session', '这里还有上次的进度'),
        message:ui('Resume or finish the current session first. Your saved work will stay intact.', '请先继续或完成上次学习。已有作答会保留。'),
        confirmLabel:t('Resume saved session') });
      if (!resume) return;
    }
  }
  if (draft && options.fresh) {
    if (!(await confirm({title:t('Start a new attempt?'),
      message:t('This replaces the unfinished progress for this tool and chapter. Previous history snapshots are kept.'),
      confirmLabel:t('Start new attempt')}))) return;
    draft = null;
  }
  if (kind !== 'mindmap' && !draft) {
    const stamp = new Date().toISOString();
    // Freeze only the material used by this attempt. A draft does not need the entire map and the other question bank.
    const frozen = {...chapter, root:null, cards:kind === 'flashcards' ? chapter.cards : [],
      questions:kind === 'quiz' ? chapter.questions : []};
    if (kind === 'quiz' && options.subsetIds) {
      const selected = new Set(options.subsetIds);
      frozen.questions = chapter.questions.filter(question => selected.has(question.id));
    }
    draft = { id:id(), kind, chapterId, startedAt:stamp, updatedAt:stamp, elapsedMs:0,
      contentVersion:DATA.contentVersion, chapterSnapshot:clone(frozen),
      state:options.subsetIds ? {subsetIds:options.subsetIds} : null,
      answered:0, total:options.subsetIds?.length ?? (kind === 'quiz' ? chapter.questions.length : chapter.cards.length) };
  }
  const view = $('hub-view');
  view.replaceChildren();
  view.className = 'hub-main' + (kind === 'mindmap' ? ' wide' : '');
  currentRoute = {page:'session', kind, chapterId};
  for (const name of routes) $('nav-' + name).setAttribute('aria-current', 'false');
  const bar = e('div', 'hub-session-bar');
  const sourceChapter = draft?.chapterSnapshot || chapter;
  add(bar, add(e('div'), e('h1','',tool(kind) + ' · ' + chapterName(sourceChapter)), e('p','small',sourceChapter.title)));
  const actions = e('div', 'hub-actions');
  if (kind !== 'mindmap') {
    actions.append(button(t('Save progress'), () => {
      capture();
      const saved = persist();
      notify(saved ? t('Progress saved. Resume this session from Home.') : t('Progress is held in this tab. Export a backup before closing.'));
    }, '', 'hub-save-progress'));
  } else {
    const reviewed = Object.hasOwn(store.mapReviews, chapterId);
    const mark = button(reviewed ? ui('Mark as unread', '标为未读') : ui('Mark as read', '标为已读'), () => {
      if (reviewed) delete store.mapReviews[chapterId];
      else store.mapReviews[chapterId] = dayAt(Date.now(), TZ);
      capture();
      stop();
      const saved = persist();
      render({page:'home'});
      if (!saved) notify(t('Progress is held in this tab. Export a backup before closing.'));
    }, reviewed ? '' : 'primary', 'hub-map-read');
    mark.setAttribute('aria-pressed', String(reviewed));
    actions.append(mark);
  }
  const fromPlan = kind === 'mindmap' && options.planned;
  actions.append(button(kind === 'mindmap' ? (fromPlan ? ui('Back to today', '返回今日学习') : t('Back to chapters')) : t('Exit session'),
    () => navigate(fromPlan ? {page:'home'} : {page:'chapters',kind}), '', 'hub-exit-session'));
  bar.append(actions);
  view.append(bar);
  const container = e('div','hub-module');
  container.id = 'hub-module';
  container.dataset.kind = kind;
  view.append(container);
  active = {kind, chapterId, key, draft, controller:null, planned:options.planned, tick:document.hidden ? null : performance.now()};
  const token = active;
  try {
    const controller = MODULES[kind].mount({
      container, courseId:DATA.moduleId, sessionActions:actions, chapter: sourceChapter,
      state:kind === 'mindmap' ? clone(savedFor(store.maps,chapterId)) : clone(draft.state),
      getElapsedMs: () => active === token ? elapsed() : draft?.elapsedMs || 0,
      addPracticeLinks: (parent, nodeId) => addPracticeLinks(parent, chapter, nodeId),
      addConceptLinks(parent, ids, item) {
        if (active !== token || draft?.contentVersion !== DATA.contentVersion) return false;
        return addConceptLinks(parent, chapter, ids, item);
      },
      onChange(next) {
        if (active !== token) return;
        if (kind === 'mindmap') store.maps[chapterId] = clone(next);
        else { draft.state = clone(next); capture(); }
        scheduleSave();
      },
      onRestart() {
        if (active !== token || !draft) return;
        draft.id = id();
        draft.startedAt = new Date().toISOString();
        draft.elapsedMs = 0;
        draft.answered = 0;
        active.tick = document.hidden ? null : performance.now();
      },
      onComplete(report) {
        if (active !== token || !draft || token.completionQueued) return;
        token.completionQueued = true;
        const finished = clone(report);
        queueMicrotask(() => {
          if (active !== token) return;
          if (dialogResolve) closeDialog('cancel');
          capture();
          const snapshot = record(finished,'completed',draft);
          delete store.drafts[key];
          stop();
          persist();
          render({page:'snapshot',id:snapshot.id});
        });
      },
      notify, confirm:args => active === token ? confirm(args) : Promise.resolve(false),
      getLibrary: () => clone(savedFor(store.libraries,chapterId)),
      saveLibrary(value) {
        if (active !== token || !storageOK) return false;
        const candidate = {...store, libraries:{...store.libraries, [chapterId]:clone(value)}};
        try { applyReplacement(candidate); return true; }
        catch (error) { notify(error.message); return false; }
      }
    });
    if (active === token) { active.controller = controller; capture(); persist(); }
  } catch (error) {
    stop();
    if (kind !== 'mindmap') {
      if (previous) store.drafts[key] = previous;
      else delete store.drafts[key];
    }
    warn(t('This study view could not open: ') + error.message);
    render({page:'home'});
  }
  view.focus({preventScroll:true});
  window.scrollTo(0, 0);
}
function filters(onChange,includeStatus=false){const box=e('div','hub-filter no-print'),fields={};for(const [key,title,choices] of [['chapter',t('Chapter'),[['all',t('All chapters')],...DATA.chapters.map(c=>[c.id,chapterName(c)])]],['kind',t('Tool'),[['all',t('All tools')],['flashcards',t('Flashcards')],['quiz',t('Practice tests')]]],...(includeStatus?[['status',t('Record'),[['all',t('All records')],['completed',t('Completed')],['paused',t('Saved checkpoints')]]]]:[])]){const label=e('label','',title),select=e('select');select.id='filter-'+key;for(const [value,name] of choices){const option=e('option','',name);option.value=value;select.append(option);}select.addEventListener('change',()=>onChange(Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value]))));fields[key]=select;label.append(select);box.append(label);}return box;}
function renderHistory(view){
 add(view,heading(t('YOUR LEARNING RECORD'),t('History'),t('Open a saved checkpoint or a completed attempt to inspect the exact questions, responses and explanations recorded at that time.')));
 const list=e('div','hub-list');function populate(f={chapter:'all',kind:'all',status:'all'}){list.replaceChildren();const records=store.history.filter(r=>(f.chapter==='all'||r.chapterId===f.chapter)&&(f.kind==='all'||r.kind===f.kind)&&(f.status==='all'||r.status===f.status));if(!records.length){list.append(e('div','empty-state',t('No matching history yet. Save and exit after answering, or finish an attempt to create a record.')));return;}
 for(const r of records){const row=e('div','hub-row');row.dataset.recordId=r.id;const closed=sealed(r),score=closed?t('Score hidden until submission'):`${r.earned} / ${r.max}${r.kind==='flashcards'?t(' self-assessed'):''}`;add(row,add(e('div'),e('h3','',tool(r.kind)+' · '+chapterLabel(r.chapterId)),e('p','',`${date(r.recordedAt)} · ${r.status==='paused'?t('Saved checkpoint'):t('Completed')} · ${score} · ${time(r.elapsedMs)}`)),button(t('View snapshot'),()=>navigate({page:'snapshot',id:r.id})));list.append(row);}}
 view.append(filters(populate,true),list);populate();
}
function itemView(item,index,kind,hideAnswers=false){
 const article=e('article','snapshot-item print-entry');article.dataset.itemId=item.itemId;
 const meta=e('div','snapshot-meta');add(meta,e('span','hub-badge',(index+1)+'. '+item.itemId),e('span','',item.topic||''),e('span','',ui(`${item.marks} ${item.marks===1?'mark':'marks'}`,`${item.marks} 分`)));article.append(meta);
 if(item.scenario)add(article,item.scenarioTitle?e('h3','',item.scenarioTitle):null,e('p','',item.scenario));article.append(e('h3','',item.question));
 if(item.statements?.length){const list=e('ol');list.type='I';for(const s of item.statements)list.append(e('li','',s));article.append(list);}
 if(item.options&&Object.keys(item.options).length)for(const [key,text] of Object.entries(item.options)){let cls='answer-option';if(!hideAnswers&&key===item.correctAnswer)cls+=' correct-option';if(!hideAnswers&&key===item.selected&&item.correct===false)cls+=' wrong-option';const suffix=(key===item.selected?t(' · Your choice'):'')+(!hideAnswers&&key===item.correctAnswer?t(' · Correct answer'):'');article.append(e('div',cls,`${key}. ${text}${suffix}`));}
 const response=kind==='flashcards'?(item.selected==='known'?t('Got it'):item.selected==='review'?t('Needs review'):t('Not assessed')):(item.selected||t('No answer'));article.append(e('p','',`${kind==='flashcards'?t('Your recall'):t('Your answer')}: ${response}`));
 if(hideAnswers){article.append(e('p','hub-note',t('Answers and marking are hidden while this exam attempt can still be resumed. Submit the attempt to reveal them.')));return article;}
 const verdict=item.correct===null?t('Unanswered'):kind==='flashcards'?(item.correct?t('Self-assessed: Got it'):t('Self-assessed: Needs review')):(item.correct?t('Correct'):t('Incorrect'));article.append(e('p','verdict '+(item.correct===true?'correct':item.correct===false?'incorrect':''),verdict));
 const explanation=e('div','snapshot-explanation');add(explanation,e('h4','',t('Correct answer')),e('p','',item.options?.[item.correctAnswer]?item.correctAnswer+' — '+item.options[item.correctAnswer]:item.correctAnswer),e('h4','',t('Explanation')),e('p','',item.explanation||''));
 if(item.optionAnalysis&&Object.keys(item.optionAnalysis).length){explanation.append(e('h4','',t('Why each option is right or wrong')));for(const [key,value] of Object.entries(item.optionAnalysis))explanation.append(e('p','',key+'. '+value));}
 if(item.steps?.length){explanation.append(e('h4','',t('Reasoning steps')));const list=e('ol');for(const step of item.steps)list.append(e('li','',step));explanation.append(list);}
 if(item.pitfall)add(explanation,e('h4','',t('Common pitfall')),e('p','',item.pitfall));if(item.examTip)add(explanation,e('h4','',t('Exam technique')),e('p','',item.examTip));
 explanation.append(e('p','source',`${item.section?t('Source section / locator ')+item.section:t('Source section / locator not supplied')} · ${(item.pages||[]).length?t('Printed pages ')+item.pages.join(', '):t('Printed pages not supplied')}`));article.append(explanation);return article;
}
function renderSnapshot(view,recordId){
 const r=store.history.find(x=>x.id===recordId);if(!r){view.append(e('p','',t('This record is not available.')));return;}const hidden=sealed(r);
 add(view,heading(t('READ-ONLY SNAPSHOT'),tool(r.kind)+' · '+chapterLabel(r.chapterId),`${r.chapterTitle} · ${date(r.recordedAt)} · ${r.status==='completed'?t('Completed attempt'):t('Saved checkpoint')}`));
 const actions=e('div','hub-actions no-print');actions.append(button(t('Back to history'),()=>navigate({page:'history'})));const draft=Object.values(store.drafts).find(d=>d.id===r.sessionId);if(draft)actions.append(button(t('Resume this session'),()=>openSession(draft.kind,draft.chapterId),'primary'));
 if(hidden)actions.append(button(t('End attempt and reveal answers'),async()=>{
  if(!(await confirm({title:t('End this exam attempt?'),message:t('Submit the most recently saved answers for this attempt and reveal marking and explanations. This attempt will no longer be resumable.'),confirmLabel:t('End and reveal')})))return;
  const latest=store.history.filter(x=>x.sessionId===r.sessionId).sort((a,b)=>String(b.recordedAt).localeCompare(String(a.recordedAt)))[0]||r;
  const report = draft ? MODULES.quiz.scoreAttempt(draft.chapterSnapshot.questions, draft.state) : latest;
  const d = draft || {id:latest.sessionId,kind:latest.kind,chapterId:latest.chapterId,chapterSnapshot:{title:latest.chapterTitle},startedAt:latest.startedAt,elapsedMs:latest.elapsedMs,contentVersion:latest.contentVersion};
  const finished=record(report,'completed',d);if(draft)delete store.drafts[draft.kind+':'+draft.chapterId];persist();render({page:'snapshot',id:finished.id});
 },'','hub-end-exam'));view.append(actions);
 const stats=e('div','hub-stat-grid hub-section');for(const [value,label] of [[hidden?t('Pending'):`${r.earned} / ${r.max}`,r.kind==='flashcards'?t('Self-assessed score'):t('Score')],[time(r.elapsedMs),t('Active study time')],[`${r.answered} / ${r.total}`,t('Answered')],[r.status==='completed'?t('Completed'):t('Paused'),t('Record status')]])stats.append(add(e('div','hub-stat'),e('strong','',value),e('span','',label)));view.append(stats);
 view.append(e('p','small hub-section',t('This is a frozen record. Reviewing it does not change your score, current progress or mistake counts.')));
 const model = hidden ? null : analyse();
 if (!hidden && r.status === 'completed') {
   const next = button(ui('See what to study next', '查看下一步学习建议'), () => navigate({page:'home'}), 'primary', 'snapshot-next');
   actions.prepend(next);
   const retryIds = r.items.filter(item => item.correct === false && model.catalogue.has(identity(r.kind, r.chapterId, item))).map(item => item.itemId);
   if (retryIds.length && !store.drafts[r.kind + ':' + r.chapterId]) actions.append(button(
     ui('Practise missed items', '重练本次错题') + ' (' + retryIds.length + ')',
     () => openSession(r.kind,r.chapterId,{subsetIds:retryIds}), '', 'snapshot-retry'));
 }
 r.items.forEach((item, i) => {
   const article = itemView(item,i,r.kind,hidden);
   if (model) linkCurrentItem(article,item,r.kind,r.chapterId,model);
   view.append(article);
 });
}
function renderMistakes(view) {
  const model = analyse();
  add(view, heading(ui('FOCUS YOUR NEXT REVIEW', '针对性复习'), t('Mistake notebook'),
    ui('Practise current mistakes or look back at earlier attempts. Only a submitted answer or a completed card rating can resolve an item.',
      '可以重练尚未掌握的内容，也可以回看旧题。交卷后答对，或完成闪卡并自评掌握，才会移出待练列表。')));
  view.append(e('div', 'print-heading', COURSE + ' · ' + t('Mistake notebook') + ' · ' + new Date().toLocaleDateString(locale(), {timeZone:TZ})));
  const actions = e('div','hub-actions no-print');
  actions.append(button(t('Print / Save as PDF'), () => window.print(), 'primary', 'hub-print-mistakes'));
  const list = e('div'), practice = e('div', 'hub-actions no-print');
  const statuses = {
    open: ui('Needs practice', '待练'),
    resolved: ui('Corrected', '已答对或自评掌握'),
    retired: ui('Changed or unavailable', '内容已变更或不可用')
  };
  let selected = {chapter:'all', kind:'all'};
  const filter = filters(values => { selected = values; populate(); });
  const status = e('select');
  status.id = 'filter-review';
  for (const [value, label] of Object.entries({all:ui('All attempts','全部状态'), ...statuses})) {
    const option = e('option', '', label);
    option.value = value;
    status.append(option);
  }
  status.addEventListener('change', populate);
  filter.append(add(e('label','',ui('Review status', '复习状态')), status));
  function populate() {
    list.replaceChildren();
    practice.replaceChildren();
    const visible = model.mistakes.filter(entry =>
      (selected.chapter === 'all' || entry.chapterId === selected.chapter) &&
      (selected.kind === 'all' || entry.kind === selected.kind) &&
      (status.value === 'all' || entry.status === status.value));
    if (!visible.length) {
      list.append(e('div','empty-state',ui('No mistakes in this selection. Unanswered questions are shown in History.', '当前筛选下没有错题。未作答的题目可在学习记录中查看。')));
      return;
    }
    const groups = new Map();
    for (const entry of visible) {
      if (entry.status !== 'open') continue;
      const key = entry.kind + ':' + entry.chapterId;
      if (!groups.has(key)) groups.set(key, {kind:entry.kind, chapterId:entry.chapterId, ids:[]});
      groups.get(key).ids.push(entry.item.itemId);
    }
    for (const group of groups.values()) {
      const draft = store.drafts[group.kind + ':' + group.chapterId];
      const label = draft ? ui('Resume saved session', '继续已有进度') :
        (group.kind === 'quiz' ? ui('Retry questions', '重练错题') : ui('Review cards', '复习闪卡')) + ' (' + group.ids.length + ')';
      practice.append(button(chapterLabel(group.chapterId) + ' · ' + label,
        () => openSession(group.kind, group.chapterId, draft ? {} : {subsetIds:group.ids}), 'review-practice'));
    }
    visible.forEach((entry, index) => {
      const wrapper = e('section','mistake-entry');
      wrapper.dataset.mistakeKey = entry.kind + ':' + entry.chapterId + ':' + entry.item.itemId;
      wrapper.dataset.reviewStatus = entry.status;
      const verdict = entry.kind === 'quiz' ? ui('Incorrect','答错') : ui('Marked Needs review','标为需复习');
      const attempts = ui(verdict + ' in ' + entry.count + (entry.count === 1 ? ' attempt' : ' attempts'),
        verdict + ' ' + entry.count + ' 次');
      const meta = add(e('div','hub-flex hub-spread'),
        e('p','verdict',attempts + ' · ' + chapterLabel(entry.chapterId)),
        e('p','review-label ' + entry.status,statuses[entry.status]),
        button(t('View last record'), () => navigate({page:'snapshot',id:entry.recordId}), 'no-print'));
      const item = itemView(entry.item, index, entry.kind);
      if (entry.status !== 'retired') linkCurrentItem(item, entry.item, entry.kind, entry.chapterId, model);
      add(wrapper, meta, item);
      list.append(wrapper);
    });
  }
  view.append(actions, filter, practice, list);
  populate();
}
function linkCurrentItem(parent, item, kind, chapterId, model) {
  const row = model.catalogue.get(identity(kind,chapterId,item));
  if (row) addConceptLinks(parent, row.chapter, row.item.knowledge_ids || row.item.knowledge_points, row.item);
}
function download(blob,name){const url=URL.createObjectURL(blob),a=e('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
function canonical(value){if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';if(plain(value))return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';return JSON.stringify(value);}
function renderData(view){
 if (unreadable) {
   const panel = add(e('section','hub-panel'), e('h2','',ui('Preserve unreadable records','保留无法读取的旧记录')),
     e('p','muted',ui('The original saved data could not be opened. Download its exact text before replacing it. A normal backup contains only the data currently visible in this tab.',
       '无法打开原有记录。替换前可先下载其完整原始文本。普通备份只包含本页当前可见的数据。')),
     button(ui('Download original data','下载原始数据'), () => download(new Blob([lastSaved],{type:'text/plain;charset=utf-8'}),
       PREFIX + '_Original_Records_' + dayAt(Date.now(),TZ) + '.txt'), '', 'hub-export-original'));
   view.append(panel);
 }
 add(view,heading(t('KEEP YOUR LEARNING RECORD'),t('Data & backup'),t('Your progress, map views, snapshots, card edits and mistake records stay in this browser. A backup lets you move them to another browser or keep them before updating the HTML file.')));
 add(view,add(e('div','hub-panel'),e('h3','',t('Export or restore')),e('p','muted',t('Download one JSON backup containing all saved study data. Import replaces the current study data only after confirmation. The chapter content is included in the HTML itself.'))));
 const actions=e('div','hub-data-actions');add(actions,button(t('Export complete backup (JSON)'),()=>{capture();const payload={...clone(store),exportedAt:new Date().toISOString(),appContentVersion:DATA.contentVersion};download(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),PREFIX+'_Study_Backup_'+dayAt(Date.now(),TZ)+'.json');notify(t('Study backup downloaded.'));},'primary','hub-export-data'),button(t('Import complete backup (JSON)'),()=>$('hub-import-file').click(),'','hub-import-data'));view.append(actions);
 const historyPanel=add(e('div','hub-panel'),e('h3','',t('Portable HTML history archive')),e('p','muted',t('Export every recorded attempt to a single HTML file that you can open independently to browse questions, choices, scores, time and explanations. Import an archive to merge its history into this hub; duplicate records are skipped, and current progress, map views and card edits remain unchanged.')));
 const historyActions=e('div','hub-data-actions');add(historyActions,button(t('Export history HTML'),()=>{const markup=window.HubArchive.makeHTML({moduleId:DATA.moduleId,courseTitle:COURSE,timeZone:TZ,history:clone(store.history),sealedSessionIds:[...new Set(store.history.filter(sealed).map(r=>r.sessionId))],exportedAt:new Date().toISOString()});download(new Blob([markup],{type:'text/html;charset=utf-8'}),PREFIX+'_History_'+dayAt(Date.now(),TZ)+'.html');notify(t('HTML history archive downloaded. Open it directly or import it into this hub.'));},'primary','hub-export-history'),button(t('Import history HTML'),()=>$('hub-import-history-file').click(),'','hub-import-history'));historyPanel.append(historyActions,e('p','small',ui(`${store.history.length} saved history records. Unsubmitted exams keep their answers hidden until the attempt is ended in the study hub.`, `共有 ${store.history.length} 份记录。考试结束前，页面不显示考试答案。`)));view.append(historyPanel);
 add(view,add(e('div','hub-panel'),e('h3','',t('Updating this study file')),e('p','muted',t('Keep the same HTML filename and local folder when replacing it with a newer edition. Export a backup first, then import it if the browser does not restore your data. Existing question IDs and chapter IDs are kept stable as new chapters are added.')),e('p','small',t('Private browsing, cleared website data, different browser profiles or a different local file path can separate or remove browser storage. Exporting a backup is the portable way to retain it.'))));
 add(view,add(e('div','hub-panel'),e('h3','',t('Leaving an assessment')),e('p','muted',t('Exit session and the navigation buttons offer Save and exit, Discard progress, or Keep studying. Save and exit adds a history checkpoint after you answer an item. Discard removes only unfinished progress; earlier history remains. Closing or reloading the tab automatically saves progress.'))));
 view.append(e('p','small',ui(`Available content: ${DATA.chapters.length} chapters · ${DATA.contentVersion}. Flashcard scores are self-assessments.`, `共 ${DATA.chapters.length} 章 · 版本 ${DATA.contentVersion}。闪卡成绩来自自评。`)));
}
function reportImportError(error, history = false) {
  const prefix = history ? t('History import was not applied: ') : t('Import was not applied: ');
  const message = error instanceof SyntaxError ? ui('Invalid JSON file.', 'JSON 文件格式不正确。')
    : history && locale() === 'zh-CN' && /^[A-Za-z]/.test(error.message) ? t('The history archive is invalid.') : error.message;
  notify(prefix + message);
}

$('hub-import-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  try {
    if (!file) return;
    if (file.size > 15000000) throw Error(t('Choose a backup smaller than 15 MB.'));
    const incoming = validateStore(JSON.parse(await file.text()));
    if (active) throw Error(t('Exit the current session before importing a backup.'));
    const records = incoming.history.length, drafts = Object.keys(incoming.drafts).length;
    const message = ui(
      'Replace your plan, settings, card edits and study data with ' + records + ' history records and ' + drafts + ' saved sessions from this backup? Export your current data first to retain it.',
      '备份包含 ' + records + ' 份记录、' + drafts + ' 个未完成进度。导入会替换现有计划、设置、卡片编辑和学习记录。要保留当前数据，请先导出备份。');
    const preservation = unreadable ? ui('\nThis also replaces unreadable original data. Download the original data first to keep it.',
      '\n现有无法读取的原始数据也会被替换。需要保留时请先下载原始数据。') : '';
    if (!(await confirm({title:t('Replace current study data?'), message:message + preservation, confirmLabel:t('Import and replace')}))) return;
    applyReplacement(incoming, true);
    render({page:'data'});
    notify(t('Study data restored. Resume saved sessions from Home.'));
  } catch (error) { reportImportError(error); }
  finally { event.target.value = ''; }
});

$('hub-import-history-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  try {
    if (!file) return;
    if (unreadable) throw Error(ui('Restore a complete backup before merging history.', '请先恢复完整备份，再合并历史记录。'));
    if (file.size > 40000000) throw Error(t('Choose an HTML history archive smaller than 40 MB.'));
    const payload = window.HubArchive.parseHTML(await file.text());
    const incoming = validateStore({...defaults(),moduleId:payload.moduleId,history:payload.history}).history;
    if (active) throw Error(t('Exit the current session before importing history.'));
    const existing = new Map(store.history.map(record => [record.id, record]));
    const unique = new Map();
    let duplicates = 0;
    for (const record of incoming) {
      const previous = existing.get(record.id) || unique.get(record.id);
      if (previous) {
        if (canonical(previous) !== canonical(record)) throw Error(t('A record ID conflicts with a different history snapshot. No records were imported.'));
        duplicates++;
      } else unique.set(record.id, record);
    }
    if (!unique.size) {
      notify(ui('All ' + duplicates + ' records are already present. Nothing changed.', '全部 ' + duplicates + ' 份记录已存在，没有修改数据。'));
      return;
    }
    const history = [...store.history,...unique.values()].sort((a,b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
    validateSessions(history, store.drafts);
    const message = ui('Add ' + unique.size + ' history records and skip ' + duplicates + ' duplicates? Your progress, plan settings, maps and card edits will be kept.',
      '新增 ' + unique.size + ' 份记录，跳过 ' + duplicates + ' 份重复记录？保留当前进度、计划设置、导图和卡片编辑。');
    if (!(await confirm({title:t('Merge this HTML history?'), message, confirmLabel:t('Merge history')}))) return;
    applyReplacement({...store,history});
    render({page:'data'});
    notify(ui('Imported ' + unique.size + ' history records. ' + duplicates + ' duplicates skipped.',
      '已导入 ' + unique.size + ' 份记录，跳过 ' + duplicates + ' 份重复记录。'));
  } catch (error) { reportImportError(error,true); }
  finally { event.target.value = ''; }
});
for (const name of routes) $('nav-' + name).addEventListener('click', () => navigate({page:name}));
$('hub-brand').addEventListener('click', () => navigate({page:'home'}));
$('hub-theme').addEventListener('click', () => { store.settings.light = !store.settings.light; setTheme(); scheduleSave(); });
$('hub-language').addEventListener('click', switchLanguage);
function refreshDay() {
  if (!active && currentRoute.page === 'home' && !dialogResolve && dayAt(Date.now(), TZ) !== displayedDay) render(currentRoute);
}
document.addEventListener('visibilitychange', () => {
  if (active) { capture(); active.tick = document.hidden ? null : performance.now(); persist(); }
  if (!document.hidden) refreshDay();
});
window.addEventListener('pagehide', () => { if (active || saveTimer) { capture(); persist(); } });
window.addEventListener('beforeunload', event => {
  if (!active && !saveTimer) return;
  capture();
  const saved = persist();
  if (active?.draft && !saved) { event.preventDefault(); event.returnValue = ''; }
});
setInterval(() => { if (active?.draft && !document.hidden) { capture(); persist(); } }, 3000);
setInterval(refreshDay, 30000);
updateInterface();
storageMessage();
const destination = location.hash.slice(1);
if (['mindmap','flashcards','quiz'].includes(destination) && DATA.chapters.some(c => c.modules.includes(destination))) {
  render({page:'chapters',kind:destination});
} else render({page:routes.includes(destination) ? destination : 'home'});
})();
