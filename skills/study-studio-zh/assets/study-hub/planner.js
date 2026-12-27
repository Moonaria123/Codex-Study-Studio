(function () {
  'use strict';

  const DAY = 86400000;
  const COST = { mindmap: 3, flashcards: 1, quiz: 2 };
  const intervals = [1, 3, 7, 14, 30];
  const dateFormatters = new Map();

  function dayAt(instant, timeZone) {
    if (!dateFormatters.has(timeZone)) {
      dateFormatters.set(timeZone, new Intl.DateTimeFormat('en-CA', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
      }));
    }
    const parts = Object.fromEntries(dateFormatters.get(timeZone).formatToParts(new Date(instant))
      .map(part => [part.type, part.value]));
    return [parts.year.padStart(4, '0'), parts.month, parts.day].join('-');
  }

  // Arithmetic on calendar dates, never 24-hour offsets from a local midnight.
  function shift(day, count) {
    return new Date(Date.parse(day + 'T00:00:00Z') + count * DAY).toISOString().slice(0, 10);
  }
  function weekday(day) { return new Date(day + 'T00:00:00Z').getUTCDay() || 7; }
  function validDay(day) {
    return typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) && !day.startsWith('0000')
      && Number.isFinite(Date.parse(day)) && shift(day, 0) === day;
  }
  function validPlan(plan) {
    return !!plan && typeof plan === 'object' && !Array.isArray(plan)
      && Number.isInteger(plan.dailyMinutes) && plan.dailyMinutes >= 5 && plan.dailyMinutes <= 180
      && ['balanced', 'review', 'quiz'].includes(plan.focus)
      && (plan.chapterId === undefined || plan.chapterId === '' ||
          (typeof plan.chapterId === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(plan.chapterId)))
      && (plan.targetDate === '' || validDay(plan.targetDate))
      && Array.isArray(plan.studyDays) && plan.studyDays.length > 0 && plan.studyDays.length <= 7
      && plan.studyDays.every(day => Number.isInteger(day) && day >= 1 && day <= 7)
      && new Set(plan.studyDays).size === plan.studyDays.length;
  }
  function studyDaysLeft(today, target, days) {
    const length = Math.max(0, (Date.parse(target) - Date.parse(today)) / DAY + 1);
    let count = Math.floor(length / 7) * days.length;
    for (let i = 0; i < length % 7; i++) if (days.includes(weekday(shift(today, i)))) count++;
    return count;
  }

  // A reused ID must not transfer a result to a revised question, scenario or answer.
  function identity(kind, chapterId, item) {
    const base = [kind, chapterId, item.itemId ?? item.id, item.question ?? item.stem, item.correctAnswer ?? item.answer];
    if (kind === 'quiz') base.push(item.scenario || '', item.statements || [],
      ...['A', 'B', 'C', 'D'].map(letter => item.options?.[letter]));
    return JSON.stringify(base);
  }

  function analyse(data, store, cardsFor, now = Date.now()) {
    const plan = store.settings.plan || data.studyPlan;
    const today = dayAt(now, data.timeZone);
    const chapters = new Map(data.chapters.map(chapter => [chapter.id, chapter]));
    const scope = chapters.get(plan.chapterId);
    const inScope = id => !scope || id === scope.id;
    const catalogue = new Map(), maps = [];
    let used = 0;
    const entries = new Map(), seenSessions = new Set();
    function credit(day, minutes) { if (day === today) used += minutes; }
    for (const [order, chapter] of data.chapters.entries()) {
      if (chapter.root && inScope(chapter.id)) {
        const visited = Object.hasOwn(store.mapReviews || {}, chapter.id) && store.mapReviews[chapter.id];
        if (visited) credit(visited, COST.mindmap);
        else maps.push({ kind: 'mindmap', chapter, order, bucket: 'map', cost: COST.mindmap });
      }
      for (const kind of ['flashcards', 'quiz']) {
        if (!chapter.modules.includes(kind)) continue;
        const library = Object.hasOwn(store.libraries, chapter.id) ? store.libraries[chapter.id] : null;
        const items = kind === 'flashcards' ? cardsFor(chapter, library) : chapter.questions;
        for (const item of items) {
          const key = identity(kind, chapter.id, item);
          catalogue.set(key, { kind, chapter, order, item, key, streak: 0, errors: 0, cost: COST[kind] });
        }
      }
    }
    // Oldest to newest, including when several events have the same timestamp.
    const records = [...store.history].reverse().sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt));
    for (const [sequence, record] of records.entries()) {
      if (record.mode === 'exam' && record.status !== 'completed') continue;
      const { kind, chapterId, sessionId } = record;
      const day = dayAt(record.recordedAt, data.timeZone);
      const completed = record.status === 'completed' && !seenSessions.has(sessionId);
      if (completed) seenSessions.add(sessionId);
      for (const item of record.items) {
        if (item.correct == null) continue;
        const key = identity(kind, chapterId, item);
        const current = catalogue.get(key);
        if (item.correct === false) {
          if (!entries.has(key)) entries.set(key, { key, kind, chapterId, attempts: new Set() });
          const entry = entries.get(key);
          entry.attempts.add(sessionId);
          Object.assign(entry, { item, recordId: record.id, lastAt: record.recordedAt, sequence });
        }
        if (!completed || !current || day > today) continue;
        // Repeating a card five times today is one study day, not five successful intervals.
        if (day !== current.lastDay) {
          current.previousStreak = current.streak;
          if (inScope(chapterId)) credit(day, current.cost);
        }
        current.lastDay = day;
        current.completedAt = sequence;
        current.correct = item.correct;
        if (!item.correct) {
          current.streak = 0;
          current.previousStreak = 0;
          current.errors++;
        } else current.streak = current.previousStreak + 1;
        current.due = shift(day, item.correct ? intervals[Math.min(current.streak, intervals.length) - 1] : 1);
      }
    }
    const mistakes = [...entries.values()].map(entry => {
      const current = catalogue.get(entry.key);
      const status = !current ? 'retired' : current.correct && current.completedAt > entry.sequence ? 'resolved' : 'open';
      return { ...entry, status, count: entry.attempts.size };
    }).sort((a, b) => b.count - a.count || Date.parse(b.lastAt) - Date.parse(a.lastAt));
    const rows = [...catalogue.values()].filter(row => inScope(row.chapter.id));
    for (const row of rows) {
      row.bucket = !row.lastDay ? 'new' : !row.correct ? 'retry' : row.due <= today ? 'due' : 'later';
    }
    const allDrafts = Object.values(store.drafts).filter(d => chapters.get(d.chapterId)?.modules.includes(d.kind))
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    const pending = allDrafts.filter(draft => inScope(draft.chapterId));
    const isStudyDay = plan.studyDays.includes(weekday(today));
    const remaining = Math.max(0, plan.dailyMinutes - used);
    const cardsToday = rows.filter(row => row.kind === 'flashcards' && row.lastDay === today).length;
    const toolOrder = plan.focus === 'quiz' ? ['quiz', 'mindmap', 'flashcards'] : ['mindmap', 'flashcards', 'quiz'];
    const priority = row => row.bucket === 'retry' ? 0 : row.due ? 1 : 2;
    const candidates = [...maps, ...rows].filter(row =>
      (plan.focus !== 'review' || row.lastDay) && !Object.hasOwn(store.drafts, row.kind + ':' + row.chapter.id));
    // Forecast only work that is already known. Never assume the outcome of a future test.
    candidates.sort((a, b) => priority(a) - priority(b) || (b.errors || 0) - (a.errors || 0)
      || (a.due || '').localeCompare(b.due || '') || a.order - b.order || toolOrder.indexOf(a.kind) - toolOrder.indexOf(b.kind));
    const assigned = new Set();
    const week = Array.from({length:7}, (_, index) => {
      const day = shift(today, index);
      const scheduled = plan.studyDays.includes(weekday(day));
      const due = rows.filter(row => row.due === day || (index === 0 && row.due < day)).length;
      const tasks = [];
      if (!scheduled) return {day, scheduled, due, tasks};
      let available = index === 0 ? remaining : plan.dailyMinutes;
      let flashcards = index === 0 ? cardsToday : 0;
      const ready = candidates.filter(row => !assigned.has(row) && (!row.due || row.due <= day));
      const hasQuestions = new Set(ready.filter(row => row.kind === 'quiz').map(row => row.chapter.id));
      const deferred = [];
      function include(row) {
        if (row.cost > available) return;
        const bucket = row.bucket === 'later' ? 'due' : row.bucket;
        let task = tasks.find(t => t.chapter.id === row.chapter.id && t.kind === row.kind && t.bucket === bucket);
        if (!task) {
          if (tasks.length >= 3) return;
          task = {kind:row.kind, chapter:row.chapter, bucket, minutes:0, ids:[], topics:[]};
          tasks.push(task);
        }
        if (row.item) {
          task.ids.push(row.item.id);
          if (row.item.topic && task.topics.length < 2 && !task.topics.includes(row.item.topic)) task.topics.push(row.item.topic);
        }
        if (row.kind === 'flashcards') flashcards++;
        task.minutes += row.cost;
        available -= row.cost;
        assigned.add(row);
      }
      for (const row of ready) {
        if (!available) break;
        if (row.kind === 'flashcards' && row.bucket === 'new' && plan.focus === 'balanced'
            && flashcards >= Math.ceil(plan.dailyMinutes / 2) && hasQuestions.has(row.chapter.id) && available >= COST.quiz) {
          deferred.push(row);
        } else include(row);
      }
      for (const row of deferred) {
        if (!available) break;
        include(row);
      }
      return {day, scheduled, due, tasks};
    });
    const tasks = week[0].tasks;
    const unseen = [...maps, ...rows.filter(row => row.bucket === 'new')].reduce((total, row) => total + row.cost, 0);
    const daysLeft = plan.targetDate ? studyDaysLeft(today, plan.targetDate, plan.studyDays) : null;
    const capacity = daysLeft === null ? null : Math.max(0, daysLeft * plan.dailyMinutes - (isStudyDay ? Math.min(used, plan.dailyMinutes) : 0));
    const suggestedMinutes = daysLeft ? Math.ceil((unseen + (isStudyDay ? used : 0)) / daysLeft) : null;
    return { today, plan, scope, isStudyDay, used, remaining, pending, allDrafts, tasks, week, daysLeft, capacity, suggestedMinutes, unseen, mistakes, catalogue,
      counts: {
        total: rows.length, attempted: rows.filter(row => row.lastDay).length,
        retry: rows.filter(row => row.bucket === 'retry').length,
        due: rows.filter(row => row.bucket === 'due').length,
        correct: rows.filter(row => row.correct).length,
        today: rows.filter(row => row.lastDay === today).length,
        maps: data.chapters.filter(c => c.root && inScope(c.id)).length - maps.length
      }
    };
  }

  globalThis.StudyPlanner = { analyse, dayAt, shift, weekday, validDay, validPlan, identity, studyDaysLeft };
}());
