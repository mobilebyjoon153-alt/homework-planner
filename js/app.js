(function () {
  'use strict';

  const { Dates, Scheduler, Storage } = window.HWPlanner;

  // Application State
  let state = Storage.loadState();
  let ui = {
    activeTab: 'schedule', // 'schedule' | 'priority' | 'subjects'
    horizonDays: 7, // 7 | 14
    filterType: 'all', // 'all' | 'group' | 'individual' | 'large' | 'medium' | 'small'
    filterSubjectId: 'all',
    expandedBreakdowns: new Set(),
    showCompleted: false,
    editingTaskProgress: 0,
    newSubjectColor: Storage.SUBJECT_COLORS[0].hex,
    editSubjectColor: Storage.SUBJECT_COLORS[0].hex,
    justAddedCount: 0,
  };

  let toastTimer = null;
  let undoSnapshot = null;

  // Helpers
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatCredits(num) {
    const n = Number(num) || 0;
    return Number.isInteger(n) ? `${n}.0` : String(n);
  }

  function cloneState(s) {
    return JSON.parse(JSON.stringify(s));
  }

  function persist(markNonDemo) {
    if (markNonDemo && state.isDemo) {
      state.isDemo = false;
    }
    Storage.saveState(state);
  }

  // Toast with optional Undo
  function showToast(message, undoState) {
    const el = document.getElementById('toast');
    const msgEl = document.getElementById('toast-message');
    const actBtn = document.getElementById('toast-action-btn');

    msgEl.textContent = message;
    if (undoState) {
      undoSnapshot = undoState;
      actBtn.textContent = 'เลิกทำ';
      actBtn.classList.remove('hidden');
    } else {
      undoSnapshot = null;
      actBtn.classList.add('hidden');
    }

    el.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
      undoSnapshot = null;
    }, 4500);
  }

  // Theme
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    Storage.saveTheme(theme);
  }

  // Modals
  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('hidden');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  }

  function closeAllModals() {
    document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.add('hidden'));
  }

  // SVG Icons
  const ICON_CHECK = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
  const ICON_EDIT = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>`;
  const ICON_TRASH = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`;

  // =========================================================================
  // Rendering
  // =========================================================================

  function render() {
    const todayISO = Dates.todayISO();
    const plan = Scheduler.buildSchedule(state.tasks, state.subjects, todayISO, ui.horizonDays);

    // Header date
    document.getElementById('today-date-label').textContent = Dates.formatThaiHeaderDate(todayISO);

    // Demo banner
    const demoBanner = document.getElementById('demo-banner');
    if (state.isDemo) {
      demoBanner.classList.remove('hidden');
    } else {
      demoBanner.classList.add('hidden');
    }

    // Prompt headline dynamic wording
    const promptHeading = document.getElementById('prompt-heading');
    if (ui.justAddedCount > 0) {
      promptHeading.textContent = 'เพิ่มลงตารางแล้ว — ต้องการใส่การบ้านเพิ่มอีกไหม?';
    } else if (plan.stats.pendingCount === 0) {
      promptHeading.textContent = 'ยังไม่มีการบ้านค้าง — มีงานใหม่ที่ต้องทำไหม?';
    } else {
      promptHeading.textContent = 'วันนี้มีการบ้านเพิ่มไหม?';
    }

    // Tab counts & active states
    document.getElementById('tab-count-tasks').textContent = plan.stats.pendingCount;
    document.getElementById('tab-count-subjects').textContent = state.subjects.length;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const isActive = btn.dataset.tab === ui.activeTab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });

    const main = document.getElementById('main-content');
    if (ui.activeTab === 'schedule') {
      main.innerHTML = renderScheduleView(plan, todayISO);
    } else if (ui.activeTab === 'priority') {
      main.innerHTML = renderPriorityView(plan, todayISO);
    } else {
      main.innerHTML = renderSubjectsView(plan);
    }
  }

  function renderQueueItem(item, todayISO) {
    const { task, orderInDay, startSession, endSession, totalSessions, isCompressed, milestone } = item;
    const dueInfo = Dates.formatRelativeDue(task.dueDate, todayISO);
    const sessionBadge =
      totalSessions > 1
        ? `<span class="item-session-tag ${isCompressed ? 'crunch' : ''}">ช่วงที่ ${
            startSession === endSession ? startSession : `${startSession}–${endSession}`
          }/${totalSessions}${isCompressed ? ' · เร่งทำ' : ''}</span>`
        : '';

    const checkTitle =
      item.isFinalSession
        ? 'ทำเครื่องหมายว่างานนี้เสร็จแล้ว'
        : `เช็คเสร็จช่วงที่ ${startSession === endSession ? startSession : `${startSession}–${endSession}`}/${totalSessions}`;

    return `
      <div class="queue-item" data-task-id="${escapeHtml(task.id)}">
        <span class="order-num ${orderInDay === 1 ? 'rank-top' : ''}">${orderInDay}</span>
        <button
          type="button"
          class="check-btn"
          data-action="complete-session"
          data-task-id="${escapeHtml(task.id)}"
          data-sessions="${item.sessionsInBlock}"
          title="${escapeHtml(checkTitle)}"
          aria-label="${escapeHtml(checkTitle)}"
        >${ICON_CHECK}</button>
        <div class="item-body" data-action="edit-task" data-task-id="${escapeHtml(task.id)}">
          <div class="item-title-row">
            <span class="item-title">${escapeHtml(task.title)}</span>
            ${sessionBadge}
          </div>
          ${totalSessions > 1 || task.workType === 'group' ? `<p class="item-milestone">${escapeHtml(milestone)}</p>` : ''}
          <div class="item-meta">
            <span class="meta-subject">
              <span class="subject-dot" style="background:${escapeHtml(task.subject.color)}"></span>
              ${escapeHtml(task.subject.name)} (${formatCredits(task.subject.credits)} นก.)
            </span>
            <span class="meta-sep">·</span>
            <span>${escapeHtml(task.workTypeCfg.label)}</span>
            <span class="meta-sep">·</span>
            <span>โปรเจกต์${escapeHtml(task.sizeCfg.label)}</span>
            <span class="meta-sep">·</span>
            <span class="due-tag tone-${dueInfo.tone}">ส่ง ${Dates.formatThaiShort(task.dueDate)} (${dueInfo.text})</span>
          </div>
        </div>
        <div class="item-right">
          <button
            type="button"
            class="score-pill level-${task.priority.level}"
            data-action="inspect-priority"
            data-task-id="${escapeHtml(task.id)}"
            title="คะแนนความสำคัญ ${task.priority.score}/100 — คลิกเพื่อดูรายละเอียด"
          >${task.priority.score}</button>
        </div>
      </div>
    `;
  }

  function renderScheduleView(plan, todayISO) {
    const { stats, days, allDays, overdueTasks } = plan;

    const statsHtml = `
      <section class="stats-strip" aria-label="ภาพรวม">
        <div class="stat-card">
          <span class="stat-label">งานค้างทั้งหมด</span>
          <span class="stat-value">${stats.pendingCount}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">คิวทำวันนี้</span>
          <span class="stat-value">${stats.todayCount}</span>
        </div>
        <div class="stat-card ${stats.urgentCount > 0 ? 'tone-danger' : ''}">
          <span class="stat-label">ด่วน (ส่งใน 2 วัน)</span>
          <span class="stat-value">${stats.urgentCount}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">ทำเสร็จแล้ว</span>
          <span class="stat-value">${stats.completedCount}</span>
        </div>
      </section>
    `;

    if (stats.pendingCount === 0) {
      return `
        ${statsHtml}
        <div class="empty-state">
          <h3>ยังไม่มีการบ้านในตาราง</h3>
          <p>กดเพิ่มการบ้านได้เลย ระบบจะคำนวณจากหน่วยกิต วันส่ง งานกลุ่ม/เดี่ยว และขนาดงาน แล้ววางคิวทำลงครบทั้ง 7 วัน</p>
          <button type="button" class="btn-primary" data-action="open-add-task">+ เพิ่มการบ้านชิ้นแรก</button>
        </div>
      `;
    }

    const overdueHtml =
      overdueTasks.length > 0
        ? `
        <div class="alert-strip" role="alert">
          <span><strong>มีงานเลยกำหนดส่ง ${overdueTasks.length} งาน</strong> — ถูกจัดไว้ลำดับบนสุดของวันนี้เพื่อให้เคลียร์ก่อน</span>
        </div>
      `
        : '';

    // Compact 7-day overview strip (click to jump smoothly to any day)
    const stripDays = allDays.slice(0, 7);
    const weekStripHtml = `
      <nav class="week-strip" aria-label="ภาพรวม 7 วัน">
        ${stripDays
          .map(
            (d) => `
          <button type="button" class="week-cell ${d.isToday ? 'is-today' : ''} load-${d.loadLevel}" data-scroll-day="${escapeHtml(d.dateISO)}">
            <span class="week-cell-dow">${escapeHtml(d.dayShort)}</span>
            <span class="week-cell-num">${Dates.parseISO(d.dateISO).getDate()}</span>
            <span class="week-cell-meta">
              <span class="load-dot"></span>
              <span>${d.items.length > 0 ? `${d.items.length} งาน` : 'ว่าง'}</span>
            </span>
          </button>
        `
          )
          .join('')}
      </nav>
    `;

    // Check if there are tasks scheduled beyond current horizon
    const beyondCount = allDays
      .slice(ui.horizonDays)
      .reduce((sum, d) => sum + d.items.length, 0);

    const daysHtml = days
      .map((day) => {
        const isEmpty = day.items.length === 0;
        return `
          <article id="day-${escapeHtml(day.dateISO)}" class="day-card ${day.isToday ? 'is-today' : ''} ${isEmpty ? 'is-empty' : ''}">
            <div class="day-card-header">
              <div class="day-header-left">
                <span class="day-short-pill">${escapeHtml(day.dayShort)}</span>
                <span class="day-label-main">${escapeHtml(day.relativeLabel)}</span>
                <span class="day-date-sub">${escapeHtml(day.dateShort)}</span>
                ${day.isToday && !isEmpty ? '<span class="today-inline-hint">เริ่มทำตามลำดับ 1 → ' + day.items.length + '</span>' : ''}
                ${day.isWeekend ? '<span class="weekend-tag">สุดสัปดาห์</span>' : ''}
              </div>
              <span class="load-pill load-${day.loadLevel}">
                <span class="load-dot"></span>
                <span>${day.items.length > 0 ? `${day.items.length} งาน · ${day.loadLabel}` : 'ว่าง'}</span>
              </span>
            </div>
            ${
              isEmpty
                ? `<div class="day-empty-msg">ยังไม่มีคิวงานในวันนี้ — ว่างหรือใช้ทบทวนบทเรียนได้</div>`
                : `<div class="queue-list">${day.items.map((it) => renderQueueItem(it, todayISO)).join('')}</div>`
            }
          </article>
        `;
      })
      .join('');

    return `
      ${statsHtml}
      ${overdueHtml}
      ${weekStripHtml}
      <section aria-label="แผนรายวัน 7 วัน">
        <div class="section-header">
          <div>
            <h2 class="section-title">
              ตารางลงมือทำ ${ui.horizonDays} วัน
              <span class="section-sub">(ทำทุกวัน จันทร์–อาทิตย์ · เรียงลำดับก่อน–หลังในแต่ละวัน)</span>
            </h2>
          </div>
          <div class="horizon-toggle" role="group" aria-label="ช่วงจำนวนวัน">
            <button type="button" class="horizon-btn ${ui.horizonDays === 7 ? 'active' : ''}" data-horizon="7">7 วัน</button>
            <button type="button" class="horizon-btn ${ui.horizonDays === 14 ? 'active' : ''}" data-horizon="14">14 วัน${beyondCount > 0 && ui.horizonDays === 7 ? ` (+${beyondCount})` : ''}</button>
          </div>
        </div>
        <div class="days-list">${daysHtml}</div>
      </section>
    `;
  }

  function renderPriorityView(plan, todayISO) {
    const { rankedTasks, completedTasks } = plan;

    const subjectOptions = [
      `<option value="all" ${ui.filterSubjectId === 'all' ? 'selected' : ''}>ทุกวิชา</option>`,
      ...state.subjects
        .slice()
        .sort((a, b) => b.credits - a.credits)
        .map(
          (s) =>
            `<option value="${escapeHtml(s.id)}" ${ui.filterSubjectId === s.id ? 'selected' : ''}>${escapeHtml(s.name)} (${formatCredits(s.credits)} นก.)</option>`
        ),
    ].join('');

    const filters = [
      { key: 'all', label: 'ทั้งหมด' },
      { key: 'group', label: 'งานกลุ่ม' },
      { key: 'individual', label: 'งานเดี่ยว' },
      { key: 'large', label: 'ใหญ่' },
      { key: 'medium', label: 'กลาง' },
      { key: 'small', label: 'เล็ก' },
    ];

    const filtered = rankedTasks.filter((t) => {
      if (ui.filterSubjectId !== 'all' && t.subjectId !== ui.filterSubjectId) return false;
      if (ui.filterType === 'group' || ui.filterType === 'individual') {
        return t.workType === ui.filterType;
      }
      if (ui.filterType === 'large' || ui.filterType === 'medium' || ui.filterType === 'small') {
        return t.size === ui.filterType;
      }
      return true;
    });

    const listHtml =
      filtered.length === 0
        ? `
        <div class="empty-state">
          <h3>${rankedTasks.length === 0 ? 'ไม่มีการบ้านค้างอยู่แล้ว' : 'ไม่พบงานตามตัวกรองนี้'}</h3>
          <p>${rankedTasks.length === 0 ? 'เยี่ยมมาก! เมื่อมีงานใหม่เข้ามากดเพิ่มด้านบนได้เลย' : 'ลองเปลี่ยนตัวกรองด้านบนเพื่อดูงานทั้งหมด'}</p>
        </div>
      `
        : `<div class="priority-list">${filtered
            .map((task) => {
              const dueInfo = Dates.formatRelativeDue(task.dueDate, todayISO);
              const isOpen = ui.expandedBreakdowns.has(task.id);
              const bd = task.priority.breakdown;
              const rankPadded = task.rank < 10 ? `0${task.rank}` : `${task.rank}`;

              const schedText = task.scheduledDates
                .map((d) => {
                  const diff = Dates.diffDays(d, todayISO);
                  if (diff === 0) return 'วันนี้';
                  if (diff === 1) return 'พรุ่งนี้';
                  return Dates.formatThaiShort(d);
                })
                .join(', ');

              const progressText =
                task.priority.totalSessions > 1 && task.priority.completedSessions > 0
                  ? ` · ทำไปแล้ว ${task.priority.completedSessions}/${task.priority.totalSessions} ช่วง`
                  : '';

              return `
                <article class="priority-card level-${task.priority.level}">
                  <div class="priority-row">
                    <span class="rank-num">${rankPadded}</span>
                    <button
                      type="button"
                      class="check-btn"
                      data-action="complete-full"
                      data-task-id="${escapeHtml(task.id)}"
                      title="ทำเครื่องหมายว่าเสร็จสมบูรณ์"
                      aria-label="ทำเครื่องหมายว่าเสร็จสมบูรณ์"
                    >${ICON_CHECK}</button>
                    <div class="item-body" data-action="edit-task" data-task-id="${escapeHtml(task.id)}">
                      <div class="item-title-row">
                        <span class="item-title">${escapeHtml(task.title)}</span>
                      </div>
                      <p class="priority-reason">${escapeHtml(task.priority.reason)}${progressText}</p>
                      <div class="item-meta">
                        <span class="meta-subject">
                          <span class="subject-dot" style="background:${escapeHtml(task.subject.color)}"></span>
                          ${escapeHtml(task.subject.name)} (${formatCredits(task.subject.credits)} นก.)
                        </span>
                        <span class="meta-sep">·</span>
                        <span>${escapeHtml(task.workTypeCfg.label)}</span>
                        <span class="meta-sep">·</span>
                        <span>โปรเจกต์${escapeHtml(task.sizeCfg.label)}</span>
                        <span class="meta-sep">·</span>
                        <span class="due-tag tone-${dueInfo.tone}">ส่ง ${Dates.formatThaiShort(task.dueDate)} (${dueInfo.text})</span>
                      </div>
                      ${
                        schedText
                          ? `<div class="scheduled-dates-line">แผนลงมือทำ: <strong>${escapeHtml(schedText)}</strong></div>`
                          : ''
                      }
                    </div>
                    <div class="row-actions">
                      <button
                        type="button"
                        class="score-pill level-${task.priority.level}"
                        data-action="toggle-breakdown"
                        data-task-id="${escapeHtml(task.id)}"
                        title="ดูรายละเอียดคะแนนความสำคัญ"
                      >${task.priority.score}/100</button>
                      <button type="button" class="mini-icon-btn" data-action="edit-task" data-task-id="${escapeHtml(task.id)}" title="แก้ไข" aria-label="แก้ไข">${ICON_EDIT}</button>
                      <button type="button" class="mini-icon-btn danger" data-action="delete-task" data-task-id="${escapeHtml(task.id)}" title="ลบ" aria-label="ลบ">${ICON_TRASH}</button>
                    </div>
                  </div>
                  ${
                    isOpen
                      ? `
                      <div class="breakdown-panel">
                        <div class="bd-item">
                          <div class="bd-top"><span>เวลาส่งและระยะเผื่อ</span><strong>${bd.urgency}/${bd.urgencyMax}</strong></div>
                          <div class="bd-bar"><div class="bd-fill" style="width:${Math.min(100, (bd.urgency / bd.urgencyMax) * 100)}%"></div></div>
                        </div>
                        <div class="bd-item">
                          <div class="bd-top"><span>หน่วยกิตวิชา (${formatCredits(task.subject.credits)} นก.)</span><strong>${bd.credits}/${bd.creditsMax}</strong></div>
                          <div class="bd-bar"><div class="bd-fill" style="width:${Math.min(100, (bd.credits / bd.creditsMax) * 100)}%"></div></div>
                        </div>
                        <div class="bd-item">
                          <div class="bd-top"><span>ขนาดงาน (${escapeHtml(task.sizeCfg.fullLabel)})</span><strong>${bd.size}/${bd.sizeMax}</strong></div>
                          <div class="bd-bar"><div class="bd-fill" style="width:${Math.min(100, (bd.size / bd.sizeMax) * 100)}%"></div></div>
                        </div>
                        <div class="bd-item">
                          <div class="bd-top"><span>ลักษณะงาน (${escapeHtml(task.workTypeCfg.label)})</span><strong>${bd.workType}/${bd.workTypeMax}</strong></div>
                          <div class="bd-bar"><div class="bd-fill" style="width:${Math.min(100, (bd.workType / bd.workTypeMax) * 100)}%"></div></div>
                        </div>
                      </div>
                    `
                      : ''
                  }
                </article>
              `;
            })
            .join('')}</div>`;

    const completedHtml =
      completedTasks.length > 0
        ? `
        <section class="completed-section">
          <div class="completed-header">
            <button type="button" class="completed-toggle" data-action="toggle-completed">
              <span>${ui.showCompleted ? '▾' : '▸'}</span>
              <span>งานที่ทำเสร็จแล้ว (${completedTasks.length})</span>
            </button>
            ${
              ui.showCompleted
                ? `<button type="button" class="btn-ghost-sm" data-action="clear-completed">ลบประวัติที่เสร็จทั้งหมด</button>`
                : ''
            }
          </div>
          ${
            ui.showCompleted
              ? `<div class="completed-list">
                  ${completedTasks
                    .map(
                      (t) => `
                    <div class="completed-item">
                      <div class="completed-item-left">
                        <button type="button" class="check-btn checked" data-action="uncomplete-task" data-task-id="${escapeHtml(t.id)}" title="นำกลับมาทำใหม่">${ICON_CHECK}</button>
                        <div>
                          <div class="completed-title">${escapeHtml(t.title)}</div>
                          <div class="subject-sub">${escapeHtml(t.subject.name)} (${formatCredits(t.subject.credits)} นก.) · ส่ง ${Dates.formatThaiShort(t.dueDate)}</div>
                        </div>
                      </div>
                      <button type="button" class="mini-icon-btn danger" data-action="delete-task" data-task-id="${escapeHtml(t.id)}" title="ลบถาวร">${ICON_TRASH}</button>
                    </div>
                  `
                    )
                    .join('')}
                </div>`
              : ''
          }
        </section>
      `
        : '';

    return `
      <div class="filter-bar">
        <div class="filter-pills">
          ${filters
            .map(
              (f) =>
                `<button type="button" class="filter-pill ${ui.filterType === f.key ? 'active' : ''}" data-filter-type="${f.key}">${f.label}</button>`
            )
            .join('')}
        </div>
        <select class="filter-select" id="filter-subject-select" aria-label="กรองตามรายวิชา">
          ${subjectOptions}
        </select>
      </div>
      ${listHtml}
      ${completedHtml}
    `;
  }

  function renderSubjectsView(plan) {
    const taskCountBySub = new Map();
    plan.rankedTasks.forEach((t) => {
      taskCountBySub.set(t.subjectId, (taskCountBySub.get(t.subjectId) || 0) + 1);
    });

    const sortedSubjects = state.subjects.slice().sort((a, b) => {
      if (b.credits !== a.credits) return b.credits - a.credits;
      return a.name.localeCompare(b.name, 'th');
    });

    const maxCr = sortedSubjects.length > 0 ? Math.max(...sortedSubjects.map((s) => Number(s.credits) || 1)) : 3;
    const totalCredits = sortedSubjects.reduce((sum, s) => sum + (Number(s.credits) || 0), 0);

    const swatchesHtml = Storage.SUBJECT_COLORS.map(
      (c) =>
        `<button type="button" class="swatch-btn ${ui.newSubjectColor === c.hex ? 'active' : ''}" style="background:${c.hex}" data-new-color="${c.hex}" title="${c.name}" aria-label="${c.name}"></button>`
    ).join('');

    const quickCredits = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0];

    const listHtml =
      sortedSubjects.length === 0
        ? `
        <div class="empty-state">
          <h3>ยังไม่มีรายวิชา</h3>
          <p>เพิ่มรายวิชาพร้อมจำนวนหน่วยกิตด้านบน หรือเลือกชุดวิชาเริ่มต้นด้านล่าง</p>
        </div>
      `
        : `<div class="subjects-list">
            ${sortedSubjects
              .map((s) => {
                const activeCount = taskCountBySub.get(s.id) || 0;
                const weightPct = Math.round(((Number(s.credits) || 1) / Math.max(maxCr, 1)) * 100);
                return `
                  <div class="subject-row">
                    <div class="subject-row-left">
                      <span class="subject-dot-lg" style="background:${escapeHtml(s.color)}"></span>
                      <div>
                        <div class="subject-name">${escapeHtml(s.name)}</div>
                        <div class="subject-sub">น้ำหนักหน่วยกิต ${weightPct}% · งานค้าง ${activeCount} ชิ้น</div>
                      </div>
                    </div>
                    <div class="subject-row-right">
                      <span class="credit-badge">${formatCredits(s.credits)} หน่วยกิต</span>
                      <button type="button" class="mini-icon-btn" data-action="edit-subject" data-subject-id="${escapeHtml(s.id)}" title="แก้ไขวิชา">${ICON_EDIT}</button>
                      <button type="button" class="mini-icon-btn danger" data-action="delete-subject" data-subject-id="${escapeHtml(s.id)}" title="ลบวิชา">${ICON_TRASH}</button>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>`;

    return `
      <section class="subject-add-card" aria-label="เพิ่มรายวิชาใหม่">
        <form id="form-add-subject" novalidate>
          <div class="subject-add-grid">
            <div class="form-group">
              <label for="new-sub-name" class="form-label">ชื่อวิชาใหม่</label>
              <input type="text" id="new-sub-name" class="form-input" placeholder="เช่น คณิตศาสตร์เพิ่มเติม, แคลคูลัส, ฟิสิกส์..." maxlength="80" required />
            </div>
            <div class="form-group">
              <label for="new-sub-credits" class="form-label">หน่วยกิต</label>
              <div class="credit-input-wrap">
                <input type="number" id="new-sub-credits" class="form-input" value="3" min="0.5" max="12" step="0.5" required />
                <span class="credit-unit">นก.</span>
              </div>
            </div>
            <button type="submit" class="btn-primary">+ เพิ่มวิชา</button>
          </div>
          <div class="credit-quick-row">
            <span class="credit-quick-label">เลือกไว:</span>
            ${quickCredits
              .map((cr) => `<button type="button" class="chip-btn" data-quick-credit="${cr}">${formatCredits(cr)} นก.</button>`)
              .join('')}
          </div>
          <div class="credit-quick-row" style="margin-top:12px;">
            <span class="credit-quick-label">สีวิชา:</span>
            <div class="color-swatches">${swatchesHtml}</div>
          </div>
        </form>
      </section>

      <div class="section-header">
        <h2 class="section-title">
          รายวิชาทั้งหมด (${sortedSubjects.length})
          <span class="section-sub">รวม ${formatCredits(totalCredits)} หน่วยกิต · เรียงจากหน่วยกิตมากไปน้อย</span>
        </h2>
      </div>
      ${listHtml}

      <div class="preset-strip">
        <span>ต้องการเพิ่มชุดวิชาพื้นฐานอย่างรวดเร็ว?</span>
        <div class="preset-actions">
          <button type="button" class="btn-subtle-sm" data-preset="highschool">+ ชุดวิชามัธยมปลาย</button>
          <button type="button" class="btn-subtle-sm" data-preset="university">+ ชุดวิชามหาวิทยาลัย</button>
        </div>
      </div>
    `;
  }

  // =========================================================================
  // Task Modal Logic
  // =========================================================================

  function populateTaskSubjectDropdown(selectedId) {
    const select = document.getElementById('task-subject');
    const sorted = state.subjects.slice().sort((a, b) => b.credits - a.credits);
    if (sorted.length === 0) {
      select.innerHTML = `<option value="">— ยังไม่มีรายวิชา กรุณากด "+ เพิ่มวิชาใหม่" —</option>`;
      document.getElementById('inline-subject-box').classList.remove('hidden');
      return;
    }
    select.innerHTML = sorted
      .map(
        (s) =>
          `<option value="${escapeHtml(s.id)}" ${s.id === selectedId ? 'selected' : ''}>${escapeHtml(s.name)} (${formatCredits(s.credits)} หน่วยกิต)</option>`
      )
      .join('');
  }

  function highlightQuickDateChip(dueISO) {
    const today = Dates.todayISO();
    const diff = Dates.diffDays(dueISO, today);
    document.querySelectorAll('#quick-date-chips .chip-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.addDays) === diff);
    });
  }

  function renderProgressStepper(sizeKey, currentCompleted) {
    const group = document.getElementById('task-progress-group');
    const container = document.getElementById('task-progress-stepper');
    const total = Scheduler.getSizeConfig(sizeKey).sessions;

    if (total <= 1) {
      group.classList.add('hidden');
      ui.editingTaskProgress = 0;
      return;
    }

    group.classList.remove('hidden');
    ui.editingTaskProgress = Math.min(currentCompleted, total - 1);
    const pills = [];
    for (let i = 0; i < total; i++) {
      const label = i === 0 ? 'ยังไม่เริ่ม (0)' : `เสร็จแล้ว ${i}/${total} ช่วง`;
      pills.push(
        `<button type="button" class="step-pill ${ui.editingTaskProgress === i ? 'active' : ''}" data-progress-val="${i}">${label}</button>`
      );
    }
    container.innerHTML = pills.join('');
  }

  function openAddTaskModal(keepSubjectId) {
    const today = Dates.todayISO();
    const defaultDue = Dates.addDays(today, 2);

    document.getElementById('modal-task-title').textContent = 'เพิ่มการบ้านใหม่';
    document.getElementById('modal-task-subtitle').textContent = 'กรอกรายละเอียดสั้น ๆ เพื่อคำนวณลำดับและลงตารางทั้ง 7 วัน';
    document.getElementById('task-id').value = '';
    document.getElementById('task-title').value = '';
    document.getElementById('task-note').value = '';
    document.getElementById('task-due').value = defaultDue;
    document.getElementById('task-form-error').classList.add('hidden');
    document.getElementById('inline-subject-box').classList.add('hidden');
    document.getElementById('btn-delete-task-modal').classList.add('hidden');
    document.getElementById('btn-save-and-another').classList.remove('hidden');
    document.getElementById('btn-save-task').textContent = 'บันทึกและจัดตาราง';
    document.getElementById('task-progress-group').classList.add('hidden');

    document.querySelector('input[name="workType"][value="individual"]').checked = true;
    document.querySelector('input[name="size"][value="small"]').checked = true;
    ui.editingTaskProgress = 0;

    populateTaskSubjectDropdown(keepSubjectId || (state.subjects[0] ? state.subjects[0].id : ''));
    highlightQuickDateChip(defaultDue);
    openModal('modal-task');

    setTimeout(() => {
      if (state.subjects.length === 0) {
        document.getElementById('inline-sub-name').focus();
      } else {
        document.getElementById('task-title').focus();
      }
    }, 30);
  }

  function openEditTaskModal(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;

    document.getElementById('modal-task-title').textContent = 'แก้ไขการบ้าน';
    document.getElementById('modal-task-subtitle').textContent = 'ปรับเปลี่ยนข้อมูลและตาราง 7 วันจะคำนวณใหม่ทันที';
    document.getElementById('task-id').value = task.id;
    document.getElementById('task-title').value = task.title;
    document.getElementById('task-note').value = task.note || '';
    document.getElementById('task-due').value = task.dueDate;
    document.getElementById('task-form-error').classList.add('hidden');
    document.getElementById('inline-subject-box').classList.add('hidden');
    document.getElementById('btn-delete-task-modal').classList.remove('hidden');
    document.getElementById('btn-save-and-another').classList.add('hidden');
    document.getElementById('btn-save-task').textContent = 'บันทึกการแก้ไข';

    const wtRadio = document.querySelector(`input[name="workType"][value="${task.workType}"]`);
    if (wtRadio) wtRadio.checked = true;
    const szRadio = document.querySelector(`input[name="size"][value="${task.size}"]`);
    if (szRadio) szRadio.checked = true;

    populateTaskSubjectDropdown(task.subjectId);
    highlightQuickDateChip(task.dueDate);
    renderProgressStepper(task.size, task.completedSessions || 0);
    openModal('modal-task');
  }

  function handleSaveTask(keepOpenForAnother) {
    const errEl = document.getElementById('task-form-error');
    const id = document.getElementById('task-id').value;
    const subjectId = document.getElementById('task-subject').value;
    const title = document.getElementById('task-title').value.trim();
    const dueDate = document.getElementById('task-due').value;
    const workType = document.querySelector('input[name="workType"]:checked').value;
    const size = document.querySelector('input[name="size"]:checked').value;
    const note = document.getElementById('task-note').value.trim();

    if (!subjectId) {
      errEl.textContent = 'กรุณาเลือกรายวิชา หรือกด "+ เพิ่มวิชาใหม่" ด้านบนก่อน';
      errEl.classList.remove('hidden');
      return false;
    }
    if (!title) {
      errEl.textContent = 'กรุณากรอกชื่องาน / การบ้าน';
      errEl.classList.remove('hidden');
      document.getElementById('task-title').focus();
      return false;
    }
    if (!dueDate) {
      errEl.textContent = 'กรุณาเลือกวันที่กำหนดส่ง';
      errEl.classList.remove('hidden');
      return false;
    }

    errEl.classList.add('hidden');

    if (id) {
      const idx = state.tasks.findIndex((t) => t.id === id);
      if (idx !== -1) {
        const maxProg = Scheduler.getSizeConfig(size).sessions - 1;
        state.tasks[idx] = {
          ...state.tasks[idx],
          subjectId,
          title,
          dueDate,
          workType,
          size,
          note,
          completedSessions: Math.min(ui.editingTaskProgress, maxProg),
        };
      }
      persist(true);
      closeModal('modal-task');
      render();
      showToast('อัปเดตงานและจัดตารางใหม่แล้ว');
      return true;
    }

    // Create new task
    const newTask = {
      id: Storage.uid('task'),
      subjectId,
      title,
      dueDate,
      workType,
      size,
      note,
      completedSessions: 0,
      completed: false,
      createdAt: new Date().toISOString(),
    };
    state.tasks.push(newTask);
    ui.justAddedCount += 1;
    persist(true);
    render();

    if (keepOpenForAnother) {
      document.getElementById('task-title').value = '';
      document.getElementById('task-note').value = '';
      document.getElementById('task-title').focus();
      showToast('เพิ่มลงตารางแล้ว! ใส่การบ้านชิ้นถัดไปได้เลย');
    } else {
      closeModal('modal-task');
      showToast('เพิ่มการบ้านและจัดลงตาราง 7 วันแล้ว');
    }
    return true;
  }

  function handleSaveInlineSubject() {
    const nameEl = document.getElementById('inline-sub-name');
    const credEl = document.getElementById('inline-sub-credits');
    const name = nameEl.value.trim();
    const credits = Math.max(0.5, Math.min(12, Number(credEl.value) || 1.0));
    if (!name) {
      nameEl.focus();
      return;
    }
    const color = Storage.SUBJECT_COLORS[state.subjects.length % Storage.SUBJECT_COLORS.length].hex;
    const newSub = { id: Storage.uid('sub'), name, credits, color };
    state.subjects.push(newSub);
    persist(true);

    nameEl.value = '';
    document.getElementById('inline-subject-box').classList.add('hidden');
    populateTaskSubjectDropdown(newSub.id);
    render();
    showToast(`เพิ่มวิชา "${name}" (${formatCredits(credits)} นก.) แล้ว`);
    document.getElementById('task-title').focus();
  }

  // =========================================================================
  // Task & Subject Actions
  // =========================================================================

  function completeSession(taskId, sessionsToAdd) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const snap = cloneState(state);
    const total = Scheduler.getSizeConfig(task.size).sessions;
    const nextCompleted = (task.completedSessions || 0) + (Number(sessionsToAdd) || 1);

    if (nextCompleted >= total) {
      task.completed = true;
      task.completedSessions = total;
      task.completedAt = new Date().toISOString();
      persist(true);
      render();
      showToast(`ทำเสร็จแล้ว: "${task.title}"`, snap);
    } else {
      task.completedSessions = nextCompleted;
      persist(true);
      render();
      showToast(`บันทึกความคืบหน้า ${nextCompleted}/${total} ช่วงแล้ว`, snap);
    }
  }

  function completeFullTask(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const snap = cloneState(state);
    task.completed = true;
    task.completedSessions = Scheduler.getSizeConfig(task.size).sessions;
    task.completedAt = new Date().toISOString();
    persist(true);
    render();
    showToast(`ทำเสร็จแล้ว: "${task.title}"`, snap);
  }

  function uncompleteTask(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    task.completed = false;
    task.completedSessions = 0;
    delete task.completedAt;
    persist(true);
    render();
    showToast(`นำ "${task.title}" กลับเข้าตารางแล้ว`);
  }

  function deleteTask(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const snap = cloneState(state);
    state.tasks = state.tasks.filter((t) => t.id !== taskId);
    persist(true);
    render();
    showToast(`ลบ "${task.title}" แล้ว`, snap);
  }

  function openEditSubjectModal(subId) {
    const sub = state.subjects.find((s) => s.id === subId);
    if (!sub) return;
    document.getElementById('edit-sub-id').value = sub.id;
    document.getElementById('edit-sub-name').value = sub.name;
    document.getElementById('edit-sub-credits').value = sub.credits;
    ui.editSubjectColor = sub.color;
    renderEditSubjectSwatches();
    openModal('modal-subject');
  }

  function renderEditSubjectSwatches() {
    const el = document.getElementById('edit-sub-colors');
    el.innerHTML = Storage.SUBJECT_COLORS.map(
      (c) =>
        `<button type="button" class="swatch-btn ${ui.editSubjectColor === c.hex ? 'active' : ''}" style="background:${c.hex}" data-edit-color="${c.hex}" title="${c.name}" aria-label="${c.name}"></button>`
    ).join('');
  }

  function deleteSubject(subId) {
    const sub = state.subjects.find((s) => s.id === subId);
    if (!sub) return;
    const linkedCount = state.tasks.filter((t) => t.subjectId === subId).length;
    if (linkedCount > 0) {
      const ok = window.confirm(
        `วิชา "${sub.name}" มีการบ้านผูกอยู่ ${linkedCount} งาน\nหากลบ งานเหล่านี้จะเปลี่ยนเป็นวิชา "ทั่วไป (1.0 นก.)" ต้องการลบหรือไม่?`
      );
      if (!ok) return;
    }
    const snap = cloneState(state);
    state.subjects = state.subjects.filter((s) => s.id !== subId);
    persist(true);
    render();
    showToast(`ลบวิชา "${sub.name}" แล้ว`, snap);
  }

  function applySubjectPreset(presetKey) {
    const preset = Storage.SUBJECT_PRESETS[presetKey];
    if (!preset) return;
    const existingNames = new Set(state.subjects.map((s) => s.name.trim().toLowerCase()));
    let added = 0;
    preset.forEach((item) => {
      if (!existingNames.has(item.name.toLowerCase())) {
        state.subjects.push({
          id: Storage.uid('sub'),
          name: item.name,
          credits: item.credits,
          color: item.color,
        });
        added += 1;
      }
    });
    persist(true);
    render();
    showToast(added > 0 ? `เพิ่มชุดวิชาเรียบร้อย (${added} วิชา)` : 'มีรายวิชาเหล่านี้อยู่ครบแล้ว');
  }

  // Export & Import JSON
  function exportJSON() {
    const payload = {
      app: 'homework-planner',
      exportedAt: new Date().toISOString(),
      subjects: state.subjects,
      tasks: state.tasks,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `homework-schedule-${Dates.todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('ดาวน์โหลดไฟล์สำรองแล้ว');
  }

  function importJSONFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const cleaned = Storage.validateImportedData(parsed);
        if (!cleaned) {
          showToast('ไฟล์ไม่ถูกต้อง กรุณาเลือกไฟล์ .json ที่ส่งออกจากเว็บนี้');
          return;
        }
        const snap = cloneState(state);
        state = cleaned;
        persist(true);
        closeModal('modal-backup');
        render();
        showToast(`นำเข้าข้อมูลสำเร็จ (${cleaned.subjects.length} วิชา, ${cleaned.tasks.length} งาน)`, snap);
      } catch (_) {
        showToast('ไม่สามารถอ่านไฟล์ JSON นี้ได้');
      }
    };
    reader.readAsText(file);
  }

  // =========================================================================
  // Event Binding
  // =========================================================================

  function bindEvents() {
    // Theme toggle
    document.getElementById('btn-theme').addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    });

    // Info & Backup modals
    document.getElementById('btn-info').addEventListener('click', () => openModal('modal-info'));
    document.getElementById('btn-backup').addEventListener('click', () => openModal('modal-backup'));

    // Open Add Task modal
    document.getElementById('btn-open-add-task').addEventListener('click', () => openAddTaskModal());

    // Demo Banner Actions
    document.getElementById('btn-clear-demo-tasks').addEventListener('click', () => {
      const snap = cloneState(state);
      state.tasks = [];
      state.isDemo = false;
      persist(true);
      render();
      showToast('ล้างการบ้านตัวอย่างแล้ว คงรายวิชาไว้ให้', snap);
    });

    document.getElementById('btn-clear-demo-all').addEventListener('click', () => {
      const snap = cloneState(state);
      state.subjects = [];
      state.tasks = [];
      state.isDemo = false;
      ui.activeTab = 'subjects';
      persist(true);
      render();
      showToast('ล้างข้อมูลตัวอย่างแล้ว เริ่มเพิ่มวิชาของคุณได้เลย', snap);
    });

    // Tab switching
    document.querySelector('.tab-bar').addEventListener('click', (e) => {
      const btn = e.target.closest('.tab-btn');
      if (!btn) return;
      ui.activeTab = btn.dataset.tab;
      render();
    });

    // Close modals via buttons or backdrop
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      });
    });

    // Task form submit & secondary save
    document.getElementById('form-task').addEventListener('submit', (e) => {
      e.preventDefault();
      handleSaveTask(false);
    });
    document.getElementById('btn-save-and-another').addEventListener('click', () => {
      handleSaveTask(true);
    });
    document.getElementById('btn-delete-task-modal').addEventListener('click', () => {
      const id = document.getElementById('task-id').value;
      closeModal('modal-task');
      if (id) deleteTask(id);
    });

    // Inline subject toggle & save inside Task modal
    document.getElementById('btn-toggle-inline-subject').addEventListener('click', () => {
      const box = document.getElementById('inline-subject-box');
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) {
        document.getElementById('inline-sub-name').focus();
      }
    });
    document.getElementById('btn-save-inline-subject').addEventListener('click', handleSaveInlineSubject);
    document.getElementById('inline-sub-name').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSaveInlineSubject();
      }
    });

    // Quick date chips in Task modal
    document.getElementById('quick-date-chips').addEventListener('click', (e) => {
      const chip = e.target.closest('.chip-btn');
      if (!chip) return;
      const target = Dates.addDays(Dates.todayISO(), Number(chip.dataset.addDays));
      document.getElementById('task-due').value = target;
      highlightQuickDateChip(target);
    });
    document.getElementById('task-due').addEventListener('change', (e) => {
      highlightQuickDateChip(e.target.value);
    });

    // Size change updates progress stepper when editing
    document.querySelectorAll('input[name="size"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        if (document.getElementById('task-id').value) {
          renderProgressStepper(radio.value, ui.editingTaskProgress);
        }
      });
    });

    document.getElementById('task-progress-stepper').addEventListener('click', (e) => {
      const pill = e.target.closest('.step-pill');
      if (!pill) return;
      ui.editingTaskProgress = Number(pill.dataset.progressVal) || 0;
      const curSize = document.querySelector('input[name="size"]:checked').value;
      renderProgressStepper(curSize, ui.editingTaskProgress);
    });

    // Edit Subject modal
    document.getElementById('edit-sub-colors').addEventListener('click', (e) => {
      const sw = e.target.closest('[data-edit-color]');
      if (!sw) return;
      ui.editSubjectColor = sw.dataset.editColor;
      renderEditSubjectSwatches();
    });
    document.getElementById('form-edit-subject').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('edit-sub-id').value;
      const name = document.getElementById('edit-sub-name').value.trim();
      const credits = Math.max(0.5, Math.min(12, Number(document.getElementById('edit-sub-credits').value) || 1.0));
      if (!name) return;
      const sub = state.subjects.find((s) => s.id === id);
      if (sub) {
        sub.name = name;
        sub.credits = credits;
        sub.color = ui.editSubjectColor;
        persist(true);
        closeModal('modal-subject');
        render();
        showToast('บันทึกการแก้ไขรายวิชาและคำนวณลำดับใหม่แล้ว');
      }
    });

    // Backup modal buttons
    document.getElementById('btn-export-json').addEventListener('click', exportJSON);
    document.getElementById('input-import-json').addEventListener('change', (e) => {
      importJSONFile(e.target.files[0]);
      e.target.value = '';
    });
    document.getElementById('btn-load-sample').addEventListener('click', () => {
      const snap = cloneState(state);
      state = Storage.createSampleState();
      Storage.saveState(state);
      closeModal('modal-backup');
      ui.activeTab = 'schedule';
      render();
      showToast('โหลดข้อมูลตัวอย่างใหม่แล้ว', snap);
    });

    // Toast Undo
    document.getElementById('toast-action-btn').addEventListener('click', () => {
      if (!undoSnapshot) return;
      state = undoSnapshot;
      Storage.saveState(state);
      undoSnapshot = null;
      document.getElementById('toast').classList.add('hidden');
      render();
    });

    // Delegated clicks inside Main Workspace
    const main = document.getElementById('main-content');
    main.addEventListener('click', (e) => {
      // Week strip smooth jump
      const scrollDayBtn = e.target.closest('[data-scroll-day]');
      if (scrollDayBtn) {
        const targetEl = document.getElementById('day-' + scrollDayBtn.dataset.scrollDay);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }

      // Horizon toggle (7 / 14 days)
      const horizonBtn = e.target.closest('[data-horizon]');
      if (horizonBtn) {
        ui.horizonDays = Number(horizonBtn.dataset.horizon) || 7;
        render();
        return;
      }

      // Filter pills in Priority view
      const filterPill = e.target.closest('[data-filter-type]');
      if (filterPill) {
        ui.filterType = filterPill.dataset.filterType;
        render();
        return;
      }

      // Quick credit chips in Subjects view
      const quickCredit = e.target.closest('[data-quick-credit]');
      if (quickCredit) {
        const input = document.getElementById('new-sub-credits');
        if (input) input.value = quickCredit.dataset.quickCredit;
        return;
      }

      // New subject color swatch
      const newColorBtn = e.target.closest('[data-new-color]');
      if (newColorBtn) {
        ui.newSubjectColor = newColorBtn.dataset.newColor;
        main.querySelectorAll('[data-new-color]').forEach((b) => {
          b.classList.toggle('active', b.dataset.newColor === ui.newSubjectColor);
        });
        return;
      }

      // Subject preset buttons
      const presetBtn = e.target.closest('[data-preset]');
      if (presetBtn) {
        applySubjectPreset(presetBtn.dataset.preset);
        return;
      }

      // Action buttons
      const actionEl = e.target.closest('[data-action]');
      if (!actionEl) return;

      const action = actionEl.dataset.action;
      const taskId = actionEl.dataset.taskId;
      const subjectId = actionEl.dataset.subjectId;

      if (action === 'open-add-task') {
        openAddTaskModal();
      } else if (action === 'complete-session') {
        completeSession(taskId, actionEl.dataset.sessions);
      } else if (action === 'complete-full') {
        completeFullTask(taskId);
      } else if (action === 'uncomplete-task') {
        uncompleteTask(taskId);
      } else if (action === 'edit-task') {
        openEditTaskModal(taskId);
      } else if (action === 'delete-task') {
        deleteTask(taskId);
      } else if (action === 'toggle-breakdown') {
        if (ui.expandedBreakdowns.has(taskId)) {
          ui.expandedBreakdowns.delete(taskId);
        } else {
          ui.expandedBreakdowns.add(taskId);
        }
        render();
      } else if (action === 'inspect-priority') {
        ui.activeTab = 'priority';
        ui.filterType = 'all';
        ui.filterSubjectId = 'all';
        ui.expandedBreakdowns.add(taskId);
        render();
      } else if (action === 'toggle-completed') {
        ui.showCompleted = !ui.showCompleted;
        render();
      } else if (action === 'clear-completed') {
        const snap = cloneState(state);
        state.tasks = state.tasks.filter((t) => !t.completed);
        persist(true);
        render();
        showToast('ลบงานที่เสร็จทั้งหมดแล้ว', snap);
      } else if (action === 'edit-subject') {
        openEditSubjectModal(subjectId);
      } else if (action === 'delete-subject') {
        deleteSubject(subjectId);
      }
    });

    // Delegated change for subject filter dropdown
    main.addEventListener('change', (e) => {
      if (e.target.id === 'filter-subject-select') {
        ui.filterSubjectId = e.target.value;
        render();
      }
    });

    // Delegated submit for Add Subject form
    main.addEventListener('submit', (e) => {
      if (e.target.id !== 'form-add-subject') return;
      e.preventDefault();
      const nameEl = document.getElementById('new-sub-name');
      const credEl = document.getElementById('new-sub-credits');
      const name = nameEl.value.trim();
      const credits = Math.max(0.5, Math.min(12, Number(credEl.value) || 1.0));
      if (!name) {
        nameEl.focus();
        return;
      }
      state.subjects.push({
        id: Storage.uid('sub'),
        name,
        credits,
        color: ui.newSubjectColor,
      });
      // Advance next color automatically for convenience
      const nextIdx =
        (Storage.SUBJECT_COLORS.findIndex((c) => c.hex === ui.newSubjectColor) + 1) %
        Storage.SUBJECT_COLORS.length;
      ui.newSubjectColor = Storage.SUBJECT_COLORS[nextIdx].hex;
      persist(true);
      render();
      showToast(`เพิ่มวิชา "${name}" (${formatCredits(credits)} นก.) แล้ว`);
    });

    // Keyboard shortcuts: N = add homework, Esc = close modal
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeAllModals();
        return;
      }
      const tag = (e.target && e.target.tagName) || '';
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const anyModalOpen = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
      if (!isTyping && !anyModalOpen && (e.key === 'n' || e.key === 'N') && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        openAddTaskModal();
      }
    });
  }

  // Initialize
  applyTheme(Storage.loadTheme());
  bindEvents();
  render();
})();
