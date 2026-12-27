// Run with node --test scripts/test_planner.cjs. No browser or package installation needed.
const test = require('node:test');
const assert = require('node:assert/strict');
require('../skills/study-studio-en/assets/study-hub/planner.js');
const {analyse, dayAt, validDay, validPlan, studyDaysLeft} = globalThis.StudyPlanner;
const plan = {dailyMinutes:15, studyDays:[1,2,3,4,5,6,7], focus:'balanced', targetDate:''};
const cards = Array.from({length:12}, (_,i) => ({id:'c'+i,question:'Card '+i,answer:'Answer '+i}));
const questions = Array.from({length:10}, (_,i) => ({id:'q'+i,stem:'Question '+i,answer:'B',
  options:{A:'red',B:'blue',C:'green',D:'grey'}, statements:[], scenario:null}));
const chapter = {id:'A',number:1,root:{},cards,questions,modules:['mindmap','flashcards','quiz']};
const course = {chapters:[chapter],timeZone:'UTC',studyPlan:plan};
const empty = () => ({settings:{},mapReviews:{},history:[],drafts:{},libraries:{}});
const clock = day => Date.parse(day + 'T13:00:00Z');
const today = '2026-03-08';
function build(state, day = today, data = course) {
  return analyse(data, state, (ch,library) => ch.cards.filter(card => !library?.hidden.includes(card.id)), clock(day));
}
function record(day, id, correct, sessionId, options={}) {
  const kind = id.startsWith('q') ? 'quiz' : 'flashcards';
  const item = (kind === 'quiz' ? questions : cards).find(x => x.id === id);
  return {kind, sessionId, id:sessionId+'-'+day, chapterId:'A', status:'completed', mode:kind === 'quiz' ? 'practice' : 'self-assessment',
    recordedAt:new Date(clock(day)).toISOString(), items:[{itemId:id,question:item.question || item.stem,
      correctAnswer:item.answer,correct,options:item.options || {},statements:[]}], ...options};
}

test('weekly budget, balanced first pass and no repeated forecast items', () => {
  const state = empty(), model = build(state);
  assert.deepEqual(model.tasks.map(x => [x.kind,x.minutes]), [['mindmap',3],['flashcards',8],['quiz',4]]);
  assert.equal(model.unseen,35);
  const scheduled = model.week.flatMap(day => day.tasks.flatMap(task => task.ids));
  assert.equal(scheduled.length,22);
  assert.equal(new Set(scheduled).size,22);
  assert.ok(model.week.every(day => day.tasks.reduce((sum,t) => sum+t.minutes,0) <= plan.dailyMinutes));
  state.mapReviews.A = today;
  for (let i=0; i<8; ++i) state.history.push(record(today,'c'+i,true,'s'+i));
  const after = build(state);
  assert.equal(after.used,11);
  assert.deepEqual(after.tasks.map(t => [t.kind,t.minutes]), [['quiz',4]]);
});

test('completed mistakes, repeated checkpoints and same-day corrections stay separate', () => {
  const state = empty();
  state.history = [record(today,'q0',false,'s1'),record(today,'q0',false,'s1',{status:'paused'}),
    record(today,'q0',false,'s1',{status:'paused'}),record(today,'q1',null,'s1b')];
  let model = build(state);
  assert.equal(model.mistakes[0].count,1);
  assert.equal(model.used,2);
  assert.equal(model.counts.attempted,1);
  assert.equal(model.counts.retry,1);
  assert.ok(!model.tasks.some(t => t.ids.includes('q0')));
  assert.equal(build(state,'2026-03-09').tasks[0].bucket,'retry');
  state.history.unshift(record(today,'q0',true,'s2'));
  state.history.unshift(record(today,'q0',true,'s3'));
  model = build(state);
  assert.equal(model.used,2);
  assert.equal(model.mistakes[0].status,'resolved');
  assert.equal(model.counts.retry,0);
  assert.equal(build(state,'2026-03-09').counts.due,1);
  state.history.unshift(record('2026-03-09','q0',true,'s4'));
  assert.equal(build(state,'2026-03-11').counts.due,0);
  assert.equal(build(state,'2026-03-12').counts.due,1);
  state.history.unshift(record('2026-03-12','q0',false,'s5'));
  assert.equal(build(state,'2026-03-13').mistakes[0].count,2);
  assert.equal(build(state,'2026-03-13').tasks[0].bucket,'retry');
});

test('changed scenarios, answer keys, nonmatching IDs and hidden cards keep snapshots only', () => {
  const state = empty();
  state.history = [record(today,'q0',false,'s0'),record(today,'q1',false,'s1'),record(today,'c1',false,'s2'),
    record(today,'q2',false,'s3'),record(today,'q3',false,'s4')];
  state.libraries.A = {hidden:['c1']};
  const revised = structuredClone(course);
  const items = revised.chapters[0].questions;
  items[0].scenario = 'Different conditions';
  items[1].answer = 'C';
  items[2].options.C = 'Different alternative';
  items[3].id = 'q3-replacement';
  const model = build(state,'2026-03-09',revised);
  assert.equal(model.mistakes.length,5);
  assert.ok(model.mistakes.every(m => m.status === 'retired'));
  assert.equal(model.counts.attempted,0);
  assert.ok(model.week.every(d => d.tasks.every(t => !t.ids.includes('c1'))));
});

test('a new incorrect checkpoint cannot be resolved by an older success', () => {
  const state = empty();
  state.history = [record(today,'q0',false,'s2',{status:'paused'}),record('2026-03-07','q0',true,'s1')];
  assert.equal(build(state).mistakes[0].status,'open');
  state.history.unshift(record(today,'q0',true,'s2'));
  assert.equal(build(state).mistakes[0].status,'resolved');
});

test('sealed exam progress is resumable and never used as a learning signal', () => {
  const state = empty();
  state.history = [record(today,'q0',false,'exam1',{status:'paused',mode:'exam'})];
  state.drafts['quiz:A'] = {id:'exam1',kind:'quiz',chapterId:'A',state:{mode:'exam'},updatedAt:new Date(clock(today)).toISOString()};
  const before = structuredClone(state);
  const model = build(state);
  assert.equal(model.pending[0].id,'exam1');
  assert.equal(model.mistakes.length,0);
  assert.equal(model.used,0);
  assert.ok(model.week.every(d => d.tasks.every(t => t.kind !== 'quiz')));
  assert.deepEqual(state,before);
});

test('rest days defer due work, review-only excludes new content, dates are inclusive', () => {
  const state = empty();
  state.settings.plan = {...plan,focus:'review',studyDays:[1,3],targetDate:'2026-03-11'};
  state.history = [record('2026-03-07','c1',false,'a'), record('2026-03-07','q1',true,'b')];
  const model = build(state);
  assert.equal(model.isStudyDay,false);
  assert.deepEqual(model.tasks,[]);
  assert.deepEqual(model.week[1].tasks.map(t => t.bucket),['retry','due']);
  assert.equal(model.daysLeft,2);
  assert.equal(model.capacity,30);
  assert.equal(studyDaysLeft(today,today,[7]),1);
  assert.equal(studyDaysLeft(today,'2026-03-07',plan.studyDays),0);
  assert.equal(studyDaysLeft(today,'2026-03-22',[1,7]),5);
  assert.equal(build({...empty(),settings:{plan:{...plan,focus:'review'}}}).tasks.length,0);
});

test('course time zone handles leap days, year boundaries and DST', () => {
  assert.equal(dayAt('2026-03-08T04:59:59Z','America/New_York'),'2026-03-07');
  assert.equal(dayAt('2026-03-09T04:00:00Z','America/New_York'),'2026-03-09');
  assert.equal(dayAt('2026-12-31T16:00:00Z','Asia/Tokyo'),'2027-01-01');
  assert.equal(validDay('2024-02-29'),true);
  for (const date of ['2026-02-29','2026-13-01','2027-2-3','0000-01-01',null]) assert.equal(validDay(date),false);
  assert.equal(studyDaysLeft('2024-02-28','2024-03-01',plan.studyDays),3);
  const state = empty();
  state.history=[record('2026-03-07','c1',true,'prior',{recordedAt:'2026-03-08T04:55:00Z'})];
  const model = build(state,today,{...course,timeZone:'America/New_York'});
  assert.equal(model.used,0);
  assert.equal(model.counts.due,1);
});

test('a chapter plan keeps other drafts and notebook entries without charging their workload', () => {
  const state = empty();
  state.settings.plan = {...plan, chapterId:'B', dailyMinutes:10};
  state.drafts['flashcards:A'] = {id:'other',kind:'flashcards',chapterId:'A',state:{},updatedAt:new Date(clock(today)).toISOString()};
  state.history = [record(today,'q0',false,'first')];
  state.mapReviews.A = today;
  const model = build(state,today,{...course,chapters:[chapter,{...chapter,id:'B',number:2}]});
  assert.equal(model.allDrafts.length,1);
  assert.equal(model.pending.length,0);
  assert.equal(model.used,0);
  assert.equal(model.unseen,35);
  assert.equal(model.mistakes.length,1);
  assert.equal(model.counts.retry,0);
  assert.ok(model.week.every(day=>day.tasks.every(task=>task.chapter.id==='B')));
});

test('invalid settings are rejected, budgets remain bounded on multi-chapter courses', () => {
  for (const bad of [{dailyMinutes:0},{dailyMinutes:181},{dailyMinutes:6.5},{studyDays:[]},{studyDays:[0]},
    {studyDays:[1,1]},{targetDate:'2026-02-30'},{focus:'unrecognised'}]) assert.equal(validPlan({...plan,...bad}),false);
  const mixed = {...course,chapters:[
    {...chapter, id:'A',modules:['mindmap'],cards:[],questions:[]},
    {...chapter, id:'B',modules:['quiz'],root:null,cards:[]},
    {...chapter, id:'C',modules:['flashcards'],root:null,questions:[]}
  ]};
  const state=empty();
  state.settings.plan={...plan,dailyMinutes:5,targetDate:today};
  const model=build(state,today,mixed);
  assert.deepEqual(model.tasks.map(t=>[t.chapter.id,t.kind,t.minutes]),[['A','mindmap',3],['B','quiz',2]]);
  assert.equal(model.suggestedMinutes,35);
  for (const day of model.week) assert.ok(day.tasks.reduce((sum,t)=>sum+t.minutes,0)<=5);
  const one = build(empty(),today,{...course,chapters:[mixed.chapters[0]]});
  assert.deepEqual(one.tasks.map(t=>t.kind),['mindmap']);
  const completed = empty();
  completed.mapReviews.A = today;
  assert.equal(build(completed,today,{...course,chapters:[mixed.chapters[0]]}).tasks.length,0);
});
