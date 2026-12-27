(function () {
  'use strict';

  const { weekday, validPlan } = StudyPlanner;
  const { ui, locale } = HubI18n;
  const paths = {
    mindmap: 'M5 7h5v4H5z M14 3h6v4h-6z M14 15h6v4h-6z M10 9h2V5h2 M12 9v8h2',
    flashcards: 'M4 7h16v13H4z M7 4h10 M8 12h8 M8 16h5',
    quiz: 'M6 5h12v16H6z M9 3h6v4H9z M9 13l2 2 4-4',
    arrow: 'M4 12h15 M13 6l6 6-6 6',
    settings: 'M4 7h8 M16 7h4 M12 4v6 M4 17h4 M12 17h8 M8 14v6',
    moon: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11z',
    sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5L19 19 M5 19l1.5-1.5 M17.5 6.5L19 5'
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'study-icon');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }
  const tool = kind => ({
    mindmap: ui('Mind maps', '思维导图'),
    flashcards: ui('Flashcards', '闪卡'),
    quiz: ui('Practice tests', '测验')
  })[kind];
  const chapterName = chapter => ui('Chapter ' + (chapter.number ?? chapter.id), '第 ' + (chapter.number ?? chapter.id) + ' 章');
  const minutes = n => ui(n + ' min', n + ' 分钟');
  const quantity = (kind, n) => kind === 'quiz'
    ? ui(n + (n === 1 ? ' question' : ' questions'), n + ' 道题')
    : ui(n + (n === 1 ? ' card' : ' cards'), n + ' 张卡');
  function dayLabel(day, options) {
    return new Date(day + 'T12:00:00Z').toLocaleDateString(locale(), { ...options, timeZone: 'UTC' });
  }
  function taskTitle(task) {
    if (task.kind === 'mindmap') return ui('Explore the mind map', '先读思维导图');
    const count = quantity(task.kind, task.ids.length);
    if (task.bucket === 'retry') return ui('Revisit ' + count, '巩固 ' + count);
    if (task.bucket === 'due') return ui('Review ' + count, '复习 ' + count);
    return task.kind === 'quiz' ? ui('Try ' + count, '练习 ' + count) : ui('Recall ' + count, '回忆 ' + count);
  }
  function reason(task) {
    return ({
      map: ui('See how the chapter fits together. Open any concept for its source.', '先看这一章的知识脉络，打开节点就能查阅原文出处。'),
      retry: ui('Your last completed attempt showed these need another look.', '上次交卷或自评时，这些内容还需要再练。'),
      due: ui('Time to recall these again after a break.', '距离上次答对已有一段时间，适合重新回想。'),
      new: task.kind === 'quiz'
        ? ui('Check your understanding with questions you have yet to answer.', '用尚未作答的题目检验理解。')
        : ui('Recall the answer before turning the card over.', '先试着回想，再翻面核对答案。')
    })[task.bucket];
  }

  function studySummary(data, model) {
    // Source fields are quoted as plain text, including Markdown and HTML metacharacters.
    const plain = text => String(text ?? '').replace(/[\u0000-\u001f\u2028\u2029]+/g, ' ')
      .replace(/([\\\x60*_{}\[\]()<>#+!|])/g, '\\$1').trim();
    const { counts, plan } = model;
    const focus = { balanced:ui('Learn and review','学习与复习并重'), review:ui('Review only','只复习'), quiz:ui('Questions first','优先练题') };
    const lines = [
      '# ' + ui('Study summary','学习摘要') + ' · ' + plain(data.courseTitle), '',
      model.today + ' · ' + plain(data.timeZone) + ' · ' + plain(data.contentVersion), '',
      '## ' + ui('My plan','学习计划'), '',
      ...(model.scope ? ['- ' + plain(chapterName(model.scope)) + ' · ' + plain(model.scope.title)] : []),
      '- ' + minutes(plan.dailyMinutes) + ui(' per study day',' / 学习日') + ' · ' + focus[plan.focus],
      '- ' + ui('Study days (Mon = 1)', '每周学习日（周一为 1）') + ' · ' + plan.studyDays.join(', '),
      ...(plan.targetDate ? ['- ' + ui('Target date','目标日期') + ' · ' + plan.targetDate] : []),
      '- ' + ui('Practised','已练') + ' ' + counts.attempted + ' / ' + counts.total + ' · ' +
        ui('Latest answer correct or recalled','最近答对或自评掌握') + ' ' + counts.correct,
      '', '## ' + ui('What to revisit','需要回顾的知识点'), ''
    ];
    const weak = [...model.catalogue.values()].filter(row => row.bucket === 'retry' || row.bucket === 'due')
      .sort((a,b) => Number(a.correct) - Number(b.correct) || b.errors - a.errors || a.order - b.order);
    for (const row of weak.slice(0, 15)) {
      const item = row.item;
      const locator = [item.section || item.subsection, item.pages?.length ? ui('pp. ','印刷页 ') + item.pages.join(', ') : ''].filter(Boolean).join(' · ');
      const concept = (row.kind === 'flashcards' ? item.knowledge_ids || [] : item.knowledge_points || []).join(', ');
      const label = row.correct ? ui('Review due','到期复习') : ui('Needs practice','待巩固');
      lines.push('- ' + [label, chapterName(row.chapter), tool(row.kind), item.id, item.topic, concept, locator].filter(Boolean).map(plain).join(' · '));
    }
    if (!weak.length) lines.push(ui('No submitted items need a review yet.', '暂无需要复习的已提交内容。'));
    if (weak.length > 15) lines.push('', ui('Showing the first 15 of ' + weak.length + ' items.', '共 ' + weak.length + ' 项，列出前 15 项。'));
    lines.push('', '## ' + ui('Next session','下一次学习'), '');
    if (model.pending.length) lines.push('- ' + ui('Resume saved work in the hub.', '先在学习网页中继续上次进度。'));
    for (const task of model.tasks) {
      lines.push('- ' + plain(chapterName(task.chapter)) + ' · ' + taskTitle(task) + ' · ≈ ' + minutes(task.minutes));
    }
    if (!model.pending.length && !model.tasks.length) lines.push(ui('No additional tasks planned today.', '今天没有额外安排。'));
    lines.push('', ui('Please use the designated book. Ask me one question at a time on the next topic, then use my answer to explain any difficult step.',
      '请以指定原书为依据，每次先问一道题，等我回答后，再针对卡住的地方讲解。'), '');
    return lines.join('\n');
  }

  function create(api) {
    const { e, add, button, navigate, openSession, data, analyse, savePlan, time } = api;
    function launch(task) {
      openSession(task.kind, task.chapter.id, task.kind === 'mindmap' ? { planned: true }
        : { subsetIds: task.ids, planned: true });
    }
    function taskRow(task, index) {
      const row = e('li', 'plan-task');
      row.dataset.kind = task.kind;
      row.dataset.reason = task.bucket;
      const text = add(e('div', 'task-body'), e('h3', '', taskTitle(task)),
        e('p', 'task-meta', chapterName(task.chapter) + ' · ' + task.chapter.title),
        e('p', 'task-reason', reason(task)));
      const start = button(ui('Start', '开始'), () => launch(task), 'task-start', 'task-' + index);
      start.setAttribute('aria-label', taskTitle(task) + ' · ' + chapterName(task.chapter));
      start.append(icon('arrow'));
      add(row, add(e('span', 'tool-symbol symbol-' + task.kind), icon(task.kind)), text,
        e('span', 'task-time', '≈ ' + minutes(task.minutes)), start);
      return row;
    }
    function agenda(model) {
      const section = e('section', 'agenda');
      const first = model.pending[0];
      let title, hint, action, kind;
      if (first) {
        const chapter = data.chapters.find(c => c.id === first.chapterId);
        const exam = first.state.mode === 'exam';
        kind = first.kind;
        title = (exam ? ui('Resume exam', '继续考试') : ui('Continue', '继续学习')) + ' · ' + chapter.title;
        hint = (exam ? ui('Timed exam', '限时考试') : tool(kind)) + ' · ' +
          ui((first.answered || 0) + ' of ' + first.total + ' answered', '已完成 ' + (first.answered || 0) + ' / ' + first.total)
          + ' · ' + ui(time(first.elapsedMs) + ' active', '已用时 ' + time(first.elapsedMs));
        action = button(ui('Resume session', '从上次继续'), () => openSession(kind, first.chapterId), 'primary next-action', 'today-start');
      } else if (model.tasks.length) {
        const task = model.tasks[0];
        kind = task.kind;
        title = taskTitle(task);
        hint = chapterName(task.chapter) + ' · ' + task.chapter.title + ' · ≈\u00a0' + minutes(task.minutes).replace(' ', '\u00a0');
        action = button(ui('Start studying', '开始学习'), () => launch(task), 'primary next-action', 'today-start');
      } else {
        const rest = !model.isStudyDay;
        title = rest ? ui('A day off the schedule', '今天是休息日')
          : model.remaining < 1 ? ui('Daily goal reached', '今天的目标已完成')
          : model.plan.focus === 'review' ? ui('No reviews due right now', '暂时没有到期的复习')
          : ui('You’re caught up for today', '今天的计划已完成');
        hint = rest ? ui('Your next study day is shown in the plan. You can still pick a tool below.', '下次学习日已列在计划里，今天也可以自由选择下方工具。')
          : model.counts.retry ? ui('Missed items return on your next study day. You can practise them now in the notebook.', '答错的内容会安排在下次学习日，也可随时从错题本重练。')
          : model.remaining && model.unseen ? ui('Adjust your time or focus to fit another activity.', '调整学习时间或侧重点，可以再安排一组任务。')
          : ui('Take a break or explore a chapter at your own pace.', '休息一下，或按自己的节奏继续学习。');
        action = button(model.counts.retry ? ui('Open notebook', '打开错题本') : ui('View study plan', '查看学习计划'),
          () => navigate({page: model.counts.retry ? 'mistakes' : 'plan'}), 'primary next-action', 'today-plan');
      }
      action.append(icon('arrow'));
      const left = add(e('div', 'agenda-copy'),
        e('p', 'eyebrow', first ? ui('PICK UP WHERE YOU LEFT OFF', '接着上次的进度') : ui('UP NEXT', '下一步')),
        e('h2', '', title), e('p', 'task-meta', hint));
      if (!first && model.tasks.length) {
        const task = model.tasks[0];
        left.append(e('p', 'agenda-reason', reason(task)));
        if (task.topics.length) left.append(e('p','topic-strip',task.topics.join(' · ')));
      }
      const link = button(ui('Edit plan', '调整计划'), () => navigate({page:'plan'}), 'edit-plan', 'today-edit');
      if (action.id === 'today-plan' && !model.counts.retry) link.hidden = true;
      link.prepend(icon('settings'));
      left.append(add(e('div', 'hub-actions'), action, link));
      const progress = e('progress', 'plan-progress');
      progress.max = model.plan.dailyMinutes;
      progress.value = Math.min(model.used, progress.max);
      progress.setAttribute('aria-label', ui('Estimated workload completed today', '今日已完成的预估任务量'));
      const right = add(e('aside', 'daily-summary'),
        e('p', 'summary-label', ui('Today’s workload', '今日任务量')),
        add(e('p', 'daily-total'), e('strong', '', String(model.used)), e('span', '', ' / ' + minutes(model.plan.dailyMinutes))),
        progress, e('p', 'summary-meta', ui('Estimated from finished work', '按已完成任务估算')),
        add(e('div', 'daily-counts'),
          add(e('div'), e('strong', '', model.counts.today), e('span', '', ui('Practised today', '今日已练'))),
          add(e('div'), e('strong', '', model.counts.retry), e('span', '', ui('Need practice', '待巩固'))),
          add(e('div'), e('strong', '', model.counts.due), e('span', '', ui('Due for review', '到期复习')))));
      return add(section, left, right);
    }
    function taskList(model, skip = 0) {
      const tasks = model.tasks.slice(skip);
      if (!tasks.length) return null;
      const list = e('ol', 'plan-tasks');
      tasks.forEach((task, index) => list.append(taskRow(task, skip + index)));
      return list;
    }
    function home(view) {
      const model = analyse();
      const date = dayLabel(model.today, { weekday:'long', month:'long', day:'numeric' });
      const heading = add(e('div', 'dashboard-heading'), e('h1', '', ui('Today’s study', '今日学习')),
        e('p', 'muted', (model.scope ? chapterName(model.scope) + ' · ' : '') + date + ' · ' + data.timeZone));
      add(view, heading, agenda(model));
      const queue = taskList(model, model.pending.length ? 0 : 1);
      if (queue) add(view, e('h2', 'dashboard-subtitle', ui('Also on today’s plan', '今天还可以做')), queue);
      if (model.allDrafts.length) {
        const section = add(e('section', 'saved-work'), e('h2', 'dashboard-subtitle', ui('Saved sessions', '已保存的学习进度')));
        for (const d of model.allDrafts) {
          const chapter = data.chapters.find(c => c.id === d.chapterId);
          const row = e('div', 'hub-row');
          row.dataset.draftKey = d.kind + ':' + d.chapterId;
          const label = d.state.mode === 'exam' ? ui('Timed exam', '限时考试') : tool(d.kind);
          add(row, add(e('div'), e('h3', '', label + ' · ' + chapterName(chapter) + ' · ' + chapter.title),
            e('p', '', ui((d.answered || 0) + ' of ' + d.total + ' answered', '已完成 ' + (d.answered || 0) + ' / ' + d.total) +
              ' · ' + time(d.elapsedMs) + ' · ' + api.date(d.updatedAt))),
            button(ui('Resume', '继续'), () => openSession(d.kind, d.chapterId)));
          section.append(row);
        }
        view.append(section);
      }
      const grid = e('div', 'hub-grid tools-grid');
      for (const [kind, description] of [
        ['mindmap', ui('Explore concepts and trace them to the source.', '梳理概念关系，查看释义与原书出处。')],
        ['flashcards', ui('Recall, reveal and rate your understanding.', '先回想再核对，标出还要复习的卡片。')],
        ['quiz', ui('Try questions and learn from each explanation.', '作答后查看解析，找出需要回顾的知识点。')]
      ]) {
        const chapters = data.chapters.filter(c => c.modules.includes(kind));
        if (!chapters.length) continue;
        const open = button(ui('Choose a chapter', '选择章节'), () => navigate({page:'chapters',kind}), 'tool-link', 'open-' + kind);
        open.append(icon('arrow'));
        const tile = e('section', 'hub-tile');
        add(tile, add(e('div', 'tool-title'), add(e('span', 'tool-symbol symbol-' + kind), icon(kind)), e('h3', '', tool(kind))),
          e('p', '', description), open);
        grid.append(tile);
      }
      add(view, e('h2', 'dashboard-subtitle', ui('Study by tool', '自由学习')), grid);
    }
    function planPage(view) {
      const model = analyse();
      const form = e('form', 'plan-form hub-panel');
      const dayNames = locale() === 'zh-CN' ? ['一','二','三','四','五','六','日'] : ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
      const plan = model.plan;
      const heading = add(e('div', 'dashboard-heading'), e('h1', '', ui('Study plan', '学习计划')),
        e('p', 'muted', ui('Course time', '课程时区') + ' · ' + data.timeZone));
      const inputs = e('div', 'plan-fields');
      function field(text, input, id) {
        input.id = 'plan-' + id;
        input.name = id;
        const label = add(e('label', 'plan-field'), e('span', '', text), input);
        inputs.append(label);
        return input;
      }
      const duration = field(ui('Minutes per day', '每天可用时间（分钟）'), e('input'), 'minutes');
      Object.assign(duration, {type:'number', min:'5', max:'180', step:'1', value:String(plan.dailyMinutes), required:true});
      const focus = field(ui('Study focus', '学习侧重点'), e('select'), 'focus');
      for (const [value, title] of [['balanced', ui('Learn and review', '学习与复习并重')],
        ['review', ui('Review only', '只复习已学内容')], ['quiz', ui('Questions first', '优先练题')]]) {
        const option = e('option', '', title);
        option.value = value;
        focus.append(option);
      }
      focus.value = plan.focus;
      const target = field(ui('Target date (optional)', '目标日期（选填）'), e('input'), 'target');
      Object.assign(target, {type:'date', value:plan.targetDate, max:'9999-12-31'});
      let scope;
      if (data.chapters.length > 1 || plan.chapterId) {
        scope = field(ui('Chapters in this plan', '计划范围'), e('select'), 'chapter');
        const all = e('option', '', ui('All chapters','全部章节'));
        all.value = '';
        scope.append(all);
        for (const chapter of data.chapters) {
          const option = e('option','',chapterName(chapter) + ' · ' + chapter.title);
          option.value = chapter.id;
          scope.append(option);
        }
        scope.value = model.scope?.id || '';
        inputs.classList.add('with-scope');
      }
      const days = add(e('fieldset', 'plan-days'), e('legend', '', ui('Study days', '每周学习日')));
      for (let i = 1; i <= 7; i++) {
        const check = e('input');
        Object.assign(check, {type:'checkbox', name:'days', value:String(i), checked:plan.studyDays.includes(i)});
        check.setAttribute('aria-label', ui(dayNames[i-1], '星期' + dayNames[i-1]));
        days.append(add(e('label'), check, e('span', '', dayNames[i-1])));
      }
      const error = e('p', 'plan-error');
      error.setAttribute('role', 'alert');
      error.hidden = true;
      const apply = e('button', 'primary', ui('Save plan', '保存计划'));
      apply.type = 'submit';
      apply.id = 'plan-save';
      add(form, inputs, days, error, add(e('div', 'hub-actions'), apply,
        button(ui('Back to today', '返回今日学习'), () => navigate({page:'home'}), '', 'plan-today')));
      form.addEventListener('submit', event => {
        event.preventDefault();
        const next = { dailyMinutes: Number(duration.value), focus: focus.value, targetDate: target.value,
          studyDays: [...days.querySelectorAll('input:checked')].map(el => Number(el.value)) };
        if (scope?.value) next.chapterId = scope.value;
        if (!validPlan(next)) {
          error.textContent = ui('Choose at least one study day and a daily goal of 5–180 minutes.', '请至少选择一个学习日，每天安排 5 至 180 分钟。');
          error.hidden = false;
          return;
        }
        savePlan(next);
      });
      add(view, heading, form);
      if (plan.chapterId && !model.scope) {
        view.append(e('p','hub-note',ui('The selected chapter is unavailable in this copy. Showing the whole course until you choose a new scope.',
          '此副本没有之前选中的章节。暂时显示全书，可在上方重新选择范围。')));
      }
      if (plan.targetDate) {
        const left = Math.max(0, model.unseen - model.capacity);
        const date = dayLabel(plan.targetDate, {year:'numeric',month:'short',day:'numeric'});
        const targetText = model.today > plan.targetDate ? ui('Target date passed. Choose a new date to check your pace.', '目标日期已过。选一个新日期，重新核算进度。')
          : plan.focus === 'review' ? ui('Review only is on. Switch focus to include new work before your target.', '当前只安排复习。切换侧重点后，计划才会纳入尚未学习的内容。')
          : ui(model.daysLeft + ' study days left · ' + minutes(model.capacity) + ' available · ' + minutes(model.unseen) + ' for a first pass.',
            '还剩 ' + model.daysLeft + ' 个学习日，可用 ' + minutes(model.capacity) + '，首次学完剩余内容约需 ' + minutes(model.unseen) + '。')
            + (left ? ui(' Short by about ' + minutes(left) + '. Add time or move the date.', ' 还差约 ' + minutes(left) + '，可增加时间或推迟日期。')
              : ui(' This estimate excludes repeat reviews.', ' 估算未计入重复复习。'));
        const note = add(e('div', 'pace-note' + (left ? ' tight' : '')), e('strong', '', ui('Target · ', '目标 · ') + date), e('p', '', targetText));
        if (left && model.suggestedMinutes && model.suggestedMinutes <= 180 && plan.focus !== 'review') {
          note.append(button(ui('Use ' + minutes(model.suggestedMinutes) + ' a day', '调整为每天 ' + minutes(model.suggestedMinutes)),
            () => savePlan({...plan, dailyMinutes:model.suggestedMinutes}), '', 'plan-suggest'));
        }
        view.append(note);
      }
      const week = e('div', 'plan-week');
      for (const day of model.week) {
        const card = e('div', 'week-day' + (day.scheduled ? '' : ' rest') + (day.day === model.today ? ' today' : ''));
        if (day.day === model.today) card.setAttribute('aria-current','date');
        const number = e('strong', '', dayLabel(day.day, {month:'short',day:'numeric'}));
        const count = day.due ? ui(day.due + ' due', day.due + ' 项到期') : '—';
        add(card, e('span', '', day.day === model.today ? ui('Today', '今天') : dayNames[weekday(day.day) - 1]),
          number, e('span', '', day.scheduled ? minutes(plan.dailyMinutes) : ui('Rest', '休息')), e('small', '', count));
        if (day.tasks.length) {
          const load = e('div','week-load');
          for (const task of day.tasks) {
            const label = task.kind === 'mindmap' ? ui('Map','导图') : quantity(task.kind, task.ids.length);
            load.append(e('span', '', ui('Ch. ' + task.chapter.number, '第' + task.chapter.number + '章') + ' · ' + label));
          }
          card.append(load);
        }
        week.append(card);
      }
      add(view, e('h2', 'dashboard-subtitle', ui('Next seven days', '未来七天')), week,
        e('p', 'small', ui('A forecast based on your current results. New answers update the week. Saved sessions stay separate and reviews carry over after rest days.',
          '这是根据当前记录推算的安排，提交练习后会更新。未完成的进度单独保留，休息日到期的复习会顺延。')));
      const queue = taskList(model);
      const counts = model.counts;
      const record = ui(counts.attempted + ' of ' + counts.total + ' practice items attempted · ' + counts.correct + ' correct or recalled on the latest try.',
        '已练 ' + counts.attempted + ' / ' + counts.total + ' 项，其中 ' + counts.correct + ' 项最近一次答对或自评已掌握。');
      add(view, e('h2', 'dashboard-subtitle', ui('Today’s practice', '今日安排')), e('p', 'muted', record),
        model.pending.length ? button(ui('Resume saved work', '继续未完成的学习'), () => navigate({page:'home'})) : null,
        queue || e('p', 'hub-note', model.isStudyDay ? ui('No additional tasks fit today’s plan. You can study freely from Home.', '今天没有需要另行安排的任务。可从首页自由学习。') :
          ui('Rest day. Saved sessions and all tools are still available.', '今天休息，仍可从首页继续已有进度或自由学习。')));
      const how = add(e('details', 'plan-method'), e('summary', '', ui('How the plan works', '计划如何安排')),
        e('p', '', ui('A map you mark as read counts as 3 minutes, a rated card as 1 and an answered question as 2. The daily goal measures estimated work, not time on screen. Each item counts once per course day after submission.',
          '每张主动标为已读的导图按 3 分钟估算，每张自评闪卡 1 分钟，每道作答的题 2 分钟。每日目标按已提交的任务量估算，每项每天只计一次。实际用时另见历史记录。')),
        e('p', '', ui('Saved sessions stay intact. Completed mistakes come back the next day. After a correct answer or a “Got it” rating, the next review is in 1, 3, 7, 14, then 30 days. Repeats on the same day do not advance this sequence.',
          '未完成的进度会保留。答错或标为需复习的内容次日再练。答对或自评掌握后，复习间隔依次为 1、3、7、14、30 天。同一天重复作答不会让间隔连续跳级。')),
        e('p', '', ui('Unfinished exams never supply feedback to the plan. A target date checks your available time for the first pass. You can always choose a different tool or pace.',
          '未交卷考试的对错不会进入计划。目标日期用于估算余下时间能否完成第一轮学习。你可以随时换一种学习方式或节奏。')));
      const handoff = add(e('div', 'hub-panel study-brief'),
        e('h2','',ui('Continue with your tutor', '请老师接着讲')),
        e('p','muted',ui('Save a short Markdown summary of your plan, completed practice and weak points. Share it with your tutor alongside the source material. Answers and unfinished exam details stay out of the summary.',
          '导出一份简短的 Markdown 学习摘要，和原书一起交给 Codex，就能接着复习薄弱知识点。摘要不含作答内容或未交卷考试的明细。')),
        button(ui('Download study summary', '下载学习摘要'), () => {
          const latest = analyse();
          api.download(new Blob([studySummary(data, latest)], {type:'text/markdown;charset=utf-8'}),
            data.downloadPrefix + '_Study_Summary_' + latest.today + '.md');
        }, '', 'plan-export'));
      view.append(handoff, how);
    }
    return { home, planPage };
  }

  window.StudyDashboard = { create, icon, tool, chapterName };
}());
