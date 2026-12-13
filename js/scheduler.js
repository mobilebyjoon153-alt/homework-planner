(function (global) {
  'use strict';

  const Dates =
    typeof module !== 'undefined' && module.exports
      ? require('./dates.js')
      : global.HWPlanner.Dates;

  const SIZE_CONFIG = {
    small: {
      key: 'small',
      label: 'เล็ก',
      fullLabel: 'โปรเจกต์เล็ก',
      sessions: 1,
      effortPerSession: 1.0,
      sizePts: 4,
      estHours: '~1 ชม.',
    },
    medium: {
      key: 'medium',
      label: 'กลาง',
      fullLabel: 'โปรเจกต์กลาง',
      sessions: 2,
      effortPerSession: 1.35,
      sizePts: 10,
      estHours: '~2–3 ชม.',
    },
    large: {
      key: 'large',
      label: 'ใหญ่',
      fullLabel: 'โปรเจกต์ใหญ่',
      sessions: 4,
      effortPerSession: 1.55,
      sizePts: 16,
      estHours: '~4–6 ชม.',
    },
  };

  const WORK_TYPE_CONFIG = {
    individual: {
      key: 'individual',
      label: 'งานเดี่ยว',
      shortLabel: 'เดี่ยว',
      typePts: 3,
      coordBufferDays: 0,
    },
    group: {
      key: 'group',
      label: 'งานกลุ่ม',
      shortLabel: 'กลุ่ม',
      typePts: 10,
      coordBufferDays: 1,
    },
  };

  const MILESTONES = {
    individual: {
      1: ['ลงมือทำให้เสร็จพร้อมส่ง'],
      2: ['วางโครงและทำครึ่งแรก', 'ทำส่วนที่เหลือและตรวจทานส่ง'],
      4: [
        'วางแผน ค้นคว้า และขึ้นโครงร่าง',
        'ลงมือทำส่วนหลัก (ขั้นที่ 1)',
        'ลงมือทำส่วนหลัก (ขั้นที่ 2)',
        'ตรวจแก้ จัดรูปเล่ม และเตรียมส่ง',
      ],
    },
    group: {
      1: ['ประสานทีมและทำให้เสร็จพร้อมส่ง'],
      2: ['นัดทีมแบ่งหน้าที่ & เริ่มส่วนของเรา', 'รวมงานกลุ่ม ตรวจเช็คและเตรียมส่ง'],
      4: [
        'นัดทีมแบ่งงาน & วางโครงร่วมกัน',
        'ทำส่วนที่รับผิดชอบ (ขั้นที่ 1)',
        'ทำส่วนที่รับผิดชอบ & อัปเดตทีม',
        'รวมไฟล์กลุ่ม ตรวจทานและเตรียมส่ง',
      ],
    },
  };

  function getSizeConfig(size) {
    return SIZE_CONFIG[size] || SIZE_CONFIG.small;
  }

  function getWorkTypeConfig(workType) {
    return WORK_TYPE_CONFIG[workType] || WORK_TYPE_CONFIG.individual;
  }

  function getMilestoneLabel(workType, totalSessions, startSession, endSession) {
    const wt = workType === 'group' ? 'group' : 'individual';
    const list = MILESTONES[wt][totalSessions] || MILESTONES[wt][1];
    if (startSession === endSession) {
      return list[Math.min(startSession - 1, list.length - 1)];
    }
    const first = list[Math.min(startSession - 1, list.length - 1)];
    const last = list[Math.min(endSession - 1, list.length - 1)];
    if (first === last) return first;
    return `${first} → ${last}`;
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  /**
   * Calculate transparent 4-factor priority score (0–100) for a task.
   * Factors:
   *  1. Deadline & Slack Urgency (up to 50 pts)
   *  2. Subject Credits (up to 24 pts)
   *  3. Project Size: small/medium/large (4 / 10 / 16 pts)
   *  4. Work Type: individual/group (3 / 10 pts)
   */
  function calculatePriority(task, subject, maxCredits, todayISO) {
    const sizeCfg = getSizeConfig(task.size);
    const typeCfg = getWorkTypeConfig(task.workType);

    const credits = Math.max(0.5, Number(subject ? subject.credits : 1.0) || 1.0);
    const refMaxCredit = Math.max(1.0, Number(maxCredits) || 1.0);
    const creditNorm = clamp(credits / refMaxCredit, 0.12, 1.0);

    const totalSessions = sizeCfg.sessions;
    const completedSessions = clamp(Number(task.completedSessions) || 0, 0, totalSessions - 1);
    const remainingSessions = Math.max(1, totalSessions - completedSessions);

    const daysLeft = Dates.diffDays(task.dueDate, todayISO);
    const slack = daysLeft - remainingSessions - typeCfg.coordBufferDays;

    // 1. Urgency & Slack (0..50)
    let urgencyPts = 0;
    let tierBonus = 0;

    if (daysLeft < 0) {
      urgencyPts = 50;
      tierBonus = 70 + Math.min(Math.abs(daysLeft), 10);
    } else if (daysLeft === 0) {
      urgencyPts = 48;
      tierBonus = 28;
    } else if (daysLeft === 1) {
      const slackFactor = slack <= 0 ? 1.0 : 0.72;
      urgencyPts = 38 + 8 * slackFactor; // 43.8..46
      tierBonus = 8;
    } else {
      const deadlineCurve = 1 / (1 + Math.pow(daysLeft / 2.8, 1.55));
      const slackCurve =
        slack <= 0 ? 1.0 : 1 / (1 + Math.pow(slack / 2.2, 1.6));
      urgencyPts = (0.68 * deadlineCurve + 0.32 * slackCurve) * 45;
    }

    // 2. Subject Credits (0..24)
    const creditPts = creditNorm * 24;

    // 3. Project Size (4 / 10 / 16)
    const sizePts = sizeCfg.sizePts;

    // 4. Work Type (3 / 10)
    const workTypePts = typeCfg.typePts;

    const rawScore = urgencyPts + creditPts + sizePts + workTypePts;
    const displayBonus = daysLeft < 0 ? 10 : daysLeft === 0 ? 8 : 0;
    const score = clamp(Math.round(rawScore + displayBonus), 1, 100);
    const sortScore = rawScore + tierBonus;

    let level = 'normal';
    let levelLabel = 'จัดการได้';
    if (daysLeft < 0 || score >= 82) {
      level = 'critical';
      levelLabel = 'ด่วนมาก';
    } else if (score >= 64) {
      level = 'high';
      levelLabel = 'สำคัญสูง';
    } else if (score >= 44) {
      level = 'medium';
      levelLabel = 'ปานกลาง';
    }

    // Plain-Thai concise explanation of primary reason
    let reason = 'ทยอยทำตามคิวได้สบาย';
    if (daysLeft < 0) {
      reason = 'เลยกำหนดส่งแล้ว ควรรีบเคลียร์ทันที';
    } else if (daysLeft === 0) {
      reason = 'กำหนดส่งวันนี้ ทำเป็นอันดับแรก';
    } else if (daysLeft === 1) {
      reason = creditNorm >= 0.75 ? 'ส่งพรุ่งนี้และหน่วยกิตสูง ทำคืนนี้เลย' : 'กำหนดส่งพรุ่งนี้ ควรทำให้จบวันนี้';
    } else if (slack <= 0) {
      if (task.size === 'large' && task.workType === 'group') {
        reason = 'โปรเจกต์ใหญ่ + งานกลุ่ม เหลือเวลาพอดี ต้องเริ่มวันนี้';
      } else if (task.size === 'large') {
        reason = 'โปรเจกต์ใหญ่ต้องใช้หลายวัน ควรเริ่มทำทันที';
      } else {
        reason = 'เวลาเผื่อเหลือน้อย ควรเริ่มลงมือได้เลย';
      }
    } else if (creditNorm >= 0.8 && task.workType === 'group') {
      reason = 'วิชาหน่วยกิตสูง + งานกลุ่ม ควรเริ่มประสานทีมก่อน';
    } else if (creditNorm >= 0.8) {
      reason = `วิชาหน่วยกิตสูง (${credits} นก.) มีผลต่อเกรดมาก`;
    } else if (task.workType === 'group') {
      reason = 'งานกลุ่ม ควรเริ่มก่อนเพื่อเผื่อเวลาคุยและรวมงาน';
    } else if (task.size === 'large') {
      reason = 'งานขนาดใหญ่ ควรแบ่งทยอยทำล่วงหน้า';
    }

    return {
      score,
      sortScore,
      level,
      levelLabel,
      daysLeft,
      slack,
      remainingSessions,
      totalSessions,
      completedSessions,
      reason,
      breakdown: {
        urgency: Math.round(urgencyPts),
        urgencyMax: 50,
        credits: Math.round(creditPts),
        creditsMax: 24,
        size: sizePts,
        sizeMax: 16,
        workType: workTypePts,
        workTypeMax: 10,
      },
    };
  }

  /**
   * Build the full priority-ranked task list and the 7-day (or N-day) daily action schedule.
   * Assumes the user works on homework every single day (all 7 days Mon-Sun).
   */
  function buildSchedule(tasks, subjects, todayISO, horizonDays) {
    const numDays = Math.max(7, Number(horizonDays) || 7);
    const subjectMap = new Map();
    let maxCredits = 1.0;

    (subjects || []).forEach((s) => {
      const cr = Math.max(0.5, Number(s.credits) || 1.0);
      subjectMap.set(s.id, { ...s, credits: cr });
      if (cr > maxCredits) maxCredits = cr;
    });

    const fallbackSubject = {
      id: '__default__',
      name: 'ทั่วไป',
      credits: 1.0,
      color: '#64748B',
    };

    const activeTasks = [];
    const completedTasks = [];

    (tasks || []).forEach((t) => {
      const subject = subjectMap.get(t.subjectId) || fallbackSubject;
      if (t.completed) {
        completedTasks.push({
          ...t,
          subject,
          sizeCfg: getSizeConfig(t.size),
          workTypeCfg: getWorkTypeConfig(t.workType),
        });
      } else {
        const priority = calculatePriority(t, subject, maxCredits, todayISO);
        activeTasks.push({
          ...t,
          subject,
          sizeCfg: getSizeConfig(t.size),
          workTypeCfg: getWorkTypeConfig(t.workType),
          priority,
          scheduledDates: [],
        });
      }
    });

    // Sort active tasks strictly by priority
    activeTasks.sort((a, b) => {
      if (Math.abs(b.priority.sortScore - a.priority.sortScore) > 0.001) {
        return b.priority.sortScore - a.priority.sortScore;
      }
      if (a.priority.daysLeft !== b.priority.daysLeft) {
        return a.priority.daysLeft - b.priority.daysLeft;
      }
      if (b.subject.credits !== a.subject.credits) {
        return b.subject.credits - a.subject.credits;
      }
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });

    // Assign rank 1..N
    activeTasks.forEach((t, idx) => {
      t.rank = idx + 1;
    });

    // Dynamic load tracking per day offset (0 = today, 1 = tomorrow, ...)
    const dayLoad = new Map();
    const dayCount = new Map();
    const dayItemsMap = new Map();
    let maxAssignedOffset = numDays - 1;

    function getLoad(d) {
      return dayLoad.get(d) || 0;
    }
    function getCount(d) {
      return dayCount.get(d) || 0;
    }
    function addDayItem(d, item) {
      if (d > maxAssignedOffset) maxAssignedOffset = d;
      if (!dayItemsMap.has(d)) dayItemsMap.set(d, []);
      dayItemsMap.get(d).push(item);
      dayLoad.set(d, getLoad(d) + item.effortUnits);
      dayCount.set(d, getCount(d) + 1);
    }

    // Schedule each task in priority order across all 7 days a week
    activeTasks.forEach((task) => {
      const {
        daysLeft,
        remainingSessions,
        totalSessions,
        completedSessions,
        score,
      } = task.priority;
      const effortPerSession = task.sizeCfg.effortPerSession;
      const isGroup = task.workType === 'group';

      // Aim to finish by the night BEFORE due date (or today if due today/tomorrow/overdue)
      let lastSafeDay = 0;
      if (daysLeft <= 1) {
        lastSafeDay = 0;
      } else {
        let baseEnd = daysLeft - 1;
        // Group work prefers finishing 1 extra day earlier for team merge/review when feasible
        if (isGroup && baseEnd - 1 >= remainingSessions - 1 && baseEnd >= 2) {
          baseEnd = baseEnd - 1;
        }
        lastSafeDay = Math.max(0, baseEnd);
      }

      // Cap planning window if due date is extremely far (e.g. > 90 days) for performance
      const cappedWindow = Math.min(lastSafeDay, 90);
      const earlinessWeight = 0.35 + (score / 100) * 0.9;

      // Map of dayOffset -> number of sessions placed on that day
      const sessionCountsByDay = new Map();

      if (cappedWindow === 0) {
        sessionCountsByDay.set(0, remainingSessions);
      } else if (cappedWindow + 1 >= remainingSessions) {
        // Pick `remainingSessions` distinct days in [0 .. cappedWindow]
        const chosenDays = [];
        const chosenSet = new Set();
        const allowSpacing = cappedWindow + 1 >= remainingSessions * 2;

        for (let s = 0; s < remainingSessions; s++) {
          let bestDay = 0;
          let bestCost = Infinity;

          for (let d = 0; d <= cappedWindow; d++) {
            if (chosenSet.has(d)) continue;
            let cost =
              getLoad(d) * 2.4 +
              getCount(d) * 0.45 +
              earlinessWeight * d;

            // Gentle spacing preference on multi-day projects when time permits
            if (allowSpacing && chosenDays.length > 0) {
              const isAdjacent = chosenDays.some((cd) => Math.abs(cd - d) === 1);
              if (isAdjacent) cost += 0.42;
            }

            if (cost < bestCost) {
              bestCost = cost;
              bestDay = d;
            }
          }

          chosenSet.add(bestDay);
          chosenDays.push(bestDay);
        }

        chosenDays.sort((a, b) => a - b);
        chosenDays.forEach((d) => sessionCountsByDay.set(d, 1));
      } else {
        // Compressed crunch: more sessions than days left! Spread evenly across [0 .. cappedWindow]
        const basePerDay = Math.floor(remainingSessions / (cappedWindow + 1));
        let extra = remainingSessions % (cappedWindow + 1);

        // Order available days by lowest existing load first (earliest tie-break)
        const candidateDays = [];
        for (let d = 0; d <= cappedWindow; d++) candidateDays.push(d);
        candidateDays.sort((a, b) => {
          const diff = getLoad(a) - getLoad(b);
          if (Math.abs(diff) > 0.01) return diff;
          return a - b;
        });

        for (let d = 0; d <= cappedWindow; d++) {
          sessionCountsByDay.set(d, basePerDay);
        }
        for (let i = 0; i < extra; i++) {
          const d = candidateDays[i];
          sessionCountsByDay.set(d, (sessionCountsByDay.get(d) || 0) + 1);
        }
      }

      // Emit chronologically ordered session blocks
      const assignedOffsets = Array.from(sessionCountsByDay.keys()).sort((a, b) => a - b);
      let cursorSession = completedSessions + 1;

      assignedOffsets.forEach((dayOffset) => {
        const countHere = sessionCountsByDay.get(dayOffset);
        if (!countHere) return;
        const startSession = cursorSession;
        const endSession = cursorSession + countHere - 1;
        cursorSession = endSession + 1;

        const dateISO = Dates.addDays(todayISO, dayOffset);
        task.scheduledDates.push(dateISO);

        addDayItem(dayOffset, {
          taskId: task.id,
          task,
          dayOffset,
          dateISO,
          startSession,
          endSession,
          sessionsInBlock: countHere,
          totalSessions,
          isCompressed: countHere > 1,
          isFinalSession: endSession === totalSessions,
          effortUnits: countHere * effortPerSession,
          milestone: getMilestoneLabel(task.workType, totalSessions, startSession, endSession),
        });
      });
    });

    // Build day buckets for 0 .. maxAssignedOffset
    const allDays = [];
    for (let d = 0; d <= maxAssignedOffset; d++) {
      const dateISO = Dates.addDays(todayISO, d);
      const items = dayItemsMap.get(d) || [];

      // Order items within each day: #1 (do first) -> #N (do later)
      items.sort((a, b) => {
        const aOverdue = a.task.priority.daysLeft < 0 ? 1 : 0;
        const bOverdue = b.task.priority.daysLeft < 0 ? 1 : 0;
        if (aOverdue !== bOverdue) return bOverdue - aOverdue;

        // If task is due today or tomorrow relative to this bucket day, prioritize it first that day
        const aImminent = Dates.diffDays(a.task.dueDate, dateISO) <= 1 ? 1 : 0;
        const bImminent = Dates.diffDays(b.task.dueDate, dateISO) <= 1 ? 1 : 0;
        if (aImminent !== bImminent) return bImminent - aImminent;

        if (Math.abs(b.task.priority.sortScore - a.task.priority.sortScore) > 0.001) {
          return b.task.priority.sortScore - a.task.priority.sortScore;
        }
        return b.task.subject.credits - a.task.subject.credits;
      });

      items.forEach((item, idx) => {
        item.orderInDay = idx + 1;
      });

      const totalEffort = items.reduce((sum, it) => sum + it.effortUnits, 0);
      let loadLevel = 'empty';
      let loadLabel = 'ว่าง';
      if (totalEffort > 3.6) {
        loadLevel = 'heavy';
        loadLabel = 'แน่น';
      } else if (totalEffort > 1.7) {
        loadLevel = 'balanced';
        loadLabel = 'พอดี';
      } else if (totalEffort > 0) {
        loadLevel = 'light';
        loadLabel = 'เบา';
      }

      allDays.push({
        dayOffset: d,
        dateISO,
        isToday: d === 0,
        isTomorrow: d === 1,
        isWeekend: Dates.isWeekend(dateISO),
        dayShort: Dates.getThaiDayShort(dateISO),
        dayFull: Dates.getThaiDayFull(dateISO),
        relativeLabel: Dates.formatRelativeDayLabel(dateISO, todayISO),
        dateShort: Dates.formatDayNumMonth(dateISO),
        items,
        totalEffort: Number(totalEffort.toFixed(2)),
        loadLevel,
        loadLabel,
      });
    }

    // Completed tasks sorted newest completion first
    completedTasks.sort((a, b) =>
      String(b.completedAt || b.createdAt || '').localeCompare(
        String(a.completedAt || a.createdAt || '')
      )
    );

    const overdueTasks = activeTasks.filter((t) => t.priority.daysLeft < 0);
    const urgentTasks = activeTasks.filter((t) => t.priority.daysLeft <= 2);
    const todayBucket = allDays[0] || { items: [] };

    return {
      todayISO,
      rankedTasks: activeTasks,
      completedTasks,
      overdueTasks,
      days: allDays.slice(0, numDays),
      allDays,
      stats: {
        pendingCount: activeTasks.length,
        todayCount: todayBucket.items.length,
        urgentCount: urgentTasks.length,
        overdueCount: overdueTasks.length,
        completedCount: completedTasks.length,
      },
    };
  }

  const api = {
    SIZE_CONFIG,
    WORK_TYPE_CONFIG,
    getSizeConfig,
    getWorkTypeConfig,
    calculatePriority,
    buildSchedule,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.HWPlanner = global.HWPlanner || {};
    global.HWPlanner.Scheduler = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
