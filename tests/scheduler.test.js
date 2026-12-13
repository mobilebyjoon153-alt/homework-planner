const assert = require('assert');
const Dates = require('../js/dates.js');
const Scheduler = require('../js/scheduler.js');

const TODAY = '2026-12-14'; // Monday

const subjects = [
  { id: 'math', name: 'คณิตศาสตร์', credits: 3.0, color: '#3B6EA5' },
  { id: 'phys', name: 'ฟิสิกส์', credits: 3.0, color: '#7D5BA6' },
  { id: 'eng', name: 'ภาษาอังกฤษ', credits: 2.0, color: '#3D8B6E' },
  { id: 'art', name: 'ศิลปะ', credits: 1.0, color: '#C86D51' },
];

function runTest(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

console.log('Running Dates & Scheduler Tests...\n');

runTest('Dates: diffDays and addDays are timezone-safe across months/years', () => {
  assert.strictEqual(Dates.diffDays('2026-12-14', '2026-12-14'), 0);
  assert.strictEqual(Dates.diffDays('2026-12-15', '2026-12-14'), 1);
  assert.strictEqual(Dates.diffDays('2026-12-13', '2026-12-14'), -1);
  assert.strictEqual(Dates.addDays('2026-12-30', 3), '2027-01-02');
  assert.strictEqual(Dates.diffDays('2027-01-02', '2026-12-30'), 3);
});

runTest('Priority: higher credit subject outranks lower credit with identical deadline/size/type', () => {
  const tasks = [
    { id: 't_art', subjectId: 'art', title: 'งานศิลปะ', dueDate: '2026-12-17', workType: 'individual', size: 'small', completed: false },
    { id: 't_math', subjectId: 'math', title: 'งานคณิต', dueDate: '2026-12-17', workType: 'individual', size: 'small', completed: false },
  ];
  const res = Scheduler.buildSchedule(tasks, subjects, TODAY, 7);
  assert.strictEqual(res.rankedTasks[0].id, 't_math');
  assert.strictEqual(res.rankedTasks[1].id, 't_art');
  assert.ok(res.rankedTasks[0].priority.score > res.rankedTasks[1].priority.score);
});

runTest('Priority: group work outranks individual work when credits/size/deadline match', () => {
  const tasks = [
    { id: 't_indiv', subjectId: 'math', title: 'งานเดี่ยว', dueDate: '2026-12-19', workType: 'individual', size: 'medium', completed: false },
    { id: 't_group', subjectId: 'math', title: 'งานกลุ่ม', dueDate: '2026-12-19', workType: 'group', size: 'medium', completed: false },
  ];
  const res = Scheduler.buildSchedule(tasks, subjects, TODAY, 7);
  assert.strictEqual(res.rankedTasks[0].id, 't_group');
});

runTest('Priority: large project outranks small project when credits/type/deadline match', () => {
  const tasks = [
    { id: 't_small', subjectId: 'eng', title: 'งานเล็ก', dueDate: '2026-12-19', workType: 'individual', size: 'small', completed: false },
    { id: 't_large', subjectId: 'eng', title: 'งานใหญ่', dueDate: '2026-12-19', workType: 'individual', size: 'large', completed: false },
  ];
  const res = Scheduler.buildSchedule(tasks, subjects, TODAY, 7);
  assert.strictEqual(res.rankedTasks[0].id, 't_large');
});

runTest('Priority: due TODAY task outranks comfortable 6-day large group project', () => {
  const tasks = [
    { id: 't_future', subjectId: 'phys', title: 'โปรเจกต์ฟิสิกส์ใหญ่', dueDate: '2026-12-20', workType: 'group', size: 'large', completed: false },
    { id: 't_today', subjectId: 'eng', title: 'งานอังกฤษส่งวันนี้', dueDate: '2026-12-14', workType: 'individual', size: 'small', completed: false },
  ];
  const res = Scheduler.buildSchedule(tasks, subjects, TODAY, 7);
  assert.strictEqual(res.rankedTasks[0].id, 't_today');
});

runTest('Priority: overdue task always sits at #1 and schedules on Today', () => {
  const tasks = [
    { id: 't_today', subjectId: 'math', title: 'งานส่งวันนี้', dueDate: '2026-12-14', workType: 'group', size: 'large', completed: false },
    { id: 't_late', subjectId: 'art', title: 'งานเลยกำหนด', dueDate: '2026-12-12', workType: 'individual', size: 'small', completed: false },
  ];
  const res = Scheduler.buildSchedule(tasks, subjects, TODAY, 7);
  assert.strictEqual(res.rankedTasks[0].id, 't_late');
  assert.strictEqual(res.days[0].items[0].taskId, 't_late');
});

runTest('Scheduler: due tomorrow schedules work TODAY (night before submission)', () => {
  const tasks = [
    { id: 't_tmr', subjectId: 'math', title: 'แบบฝึกหัดส่งพรุ่งนี้', dueDate: '2026-12-15', workType: 'individual', size: 'small', completed: false },
  ];
  const res = Scheduler.buildSchedule(tasks, subjects, TODAY, 7);
  assert.deepStrictEqual(res.rankedTasks[0].scheduledDates, ['2026-12-14']);
});

runTest('Scheduler: large 4-session project spreads across 4 distinct days BEFORE due date', () => {
  const tasks = [
    { id: 't_big', subjectId: 'phys', title: 'โครงงานใหญ่', dueDate: '2026-12-20', workType: 'individual', size: 'large', completed: false },
  ];
  const res = Scheduler.buildSchedule(tasks, subjects, TODAY, 7);
  const dates = res.rankedTasks[0].scheduledDates;
  assert.strictEqual(dates.length, 4, `Expected 4 distinct days, got ${dates.length}: ${dates}`);
  // Every scheduled date must be strictly before due date (2026-12-20)
  dates.forEach((d) => {
    assert.ok(Dates.diffDays(d, '2026-12-20') <= -1, `Scheduled on/after due date: ${d}`);
  });
});

runTest('Scheduler: works across all 7 days including Saturday and Sunday without skipping weekends', () => {
  // 2026-12-14 is Monday; 19=Sat, 20=Sun
  const tasks = [
    { id: 't1', subjectId: 'math', title: 'งาน 1', dueDate: '2026-12-21', workType: 'individual', size: 'large', completed: false },
    { id: 't2', subjectId: 'phys', title: 'งาน 2', dueDate: '2026-12-21', workType: 'group', size: 'large', completed: false },
    { id: 't3', subjectId: 'eng', title: 'งาน 3', dueDate: '2026-12-21', workType: 'individual', size: 'medium', completed: false },
    { id: 't4', subjectId: 'art', title: 'งาน 4', dueDate: '2026-12-21', workType: 'individual', size: 'medium', completed: false },
  ];
  const res = Scheduler.buildSchedule(tasks, subjects, TODAY, 7);
  const sat = res.days.find((d) => d.dateISO === '2026-12-19');
  const sun = res.days.find((d) => d.dateISO === '2026-12-20');
  assert.ok(sat && sat.isWeekend && sat.items.length > 0, 'Saturday should be scheduled');
  assert.ok(sun && sun.isWeekend && sun.items.length > 0, 'Sunday should be scheduled');
});

runTest('Scheduler: compressed large task due in 2 days never schedules past deadline', () => {
  const tasks = [
    { id: 't_crunch', subjectId: 'phys', title: 'โปรเจกต์เร่งด่วน', dueDate: '2026-12-16', workType: 'individual', size: 'large', completed: false },
  ];
  const res = Scheduler.buildSchedule(tasks, subjects, TODAY, 7);
  const allScheduled = res.allDays.flatMap((d) => d.items).filter((i) => i.taskId === 't_crunch');
  const totalScheduledSessions = allScheduled.reduce((s, i) => s + i.sessionsInBlock, 0);
  assert.strictEqual(totalScheduledSessions, 4);
  allScheduled.forEach((it) => {
    assert.ok(Dates.diffDays(it.dateISO, '2026-12-16') <= -1, `Should finish before due date, got ${it.dateISO}`);
  });
});

runTest('Scheduler: partial progress (completedSessions) reduces remaining scheduled days', () => {
  const tasks = [
    { id: 't_prog', subjectId: 'phys', title: 'โครงงานคืบหน้าแล้ว 2 ช่วง', dueDate: '2026-12-20', workType: 'individual', size: 'large', completedSessions: 2, completed: false },
  ];
  const res = Scheduler.buildSchedule(tasks, subjects, TODAY, 7);
  assert.strictEqual(res.rankedTasks[0].scheduledDates.length, 2);
});

if (!process.exitCode) {
  console.log('\nAll tests passed! ✅');
}
