const assert = require('assert');
const Dates = require('../js/dates.js');
const Classroom = require('../js/classroom.js');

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

console.log('Running Google Classroom Logic Tests...\n');

runTest('Academic Year: Dec 2026 resolves to 2026–2027 (พ.ศ. 2569)', () => {
  const w = Dates.getAcademicYearWindow('2026-12-14');
  assert.strictEqual(w.startYear, 2026);
  assert.strictEqual(w.endYear, 2027);
  assert.strictEqual(w.thaiBE, 2569);
  assert.strictEqual(w.startISO, '2026-04-15');
  assert.strictEqual(w.endISO, '2027-04-30');
});

runTest('Academic Year: Feb 2027 (Term 2) stays in 2026–2027 (พ.ศ. 2569)', () => {
  const w = Dates.getAcademicYearWindow('2027-02-10');
  assert.strictEqual(w.startYear, 2026);
  assert.strictEqual(w.endYear, 2027);
  assert.strictEqual(w.thaiBE, 2569);
});

runTest('Academic Year: May 2027 advances to 2027–2028 (พ.ศ. 2570)', () => {
  const w = Dates.getAcademicYearWindow('2027-05-15');
  assert.strictEqual(w.startYear, 2027);
  assert.strictEqual(w.endYear, 2028);
  assert.strictEqual(w.thaiBE, 2570);
});

runTest('Room Matching: accurately matches 4/3 variations including Thai numerals and section', () => {
  const positives = [
    { name: '4/3 คณิตศาสตร์เพิ่มเติม' },
    { name: 'ม.4/3 ฟิสิกส์ 1' },
    { name: 'ม. 4/3 เคมี (2569)' },
    { name: 'M.4/3 English Communication' },
    { name: 'สังคมศึกษา ห้อง 4/3' },
    { name: 'คณิต ม.๔/๓' },
    { name: '4-3 ประวัติศาสตร์' },
    { name: 'ชีววิทยาเพิ่มเติม', section: 'ม.4/3' },
  ];
  positives.forEach((c) => {
    assert.strictEqual(Classroom.matchesRoom(c, '4/3'), true, `Should match: ${JSON.stringify(c)}`);
  });
});

runTest('Room Matching: strictly rejects similar-looking wrong rooms (4/30, 4/13, 14/3, 3/3, 4/2)', () => {
  const negatives = [
    { name: 'ม.4/30 ชมรมคอมพิวเตอร์' },
    { name: 'ม.4/13 คณิตศาสตร์' },
    { name: 'ม.14/3 วิชาทดสอบ' },
    { name: 'ม.3/3 คณิตศาสตร์ (ปีที่แล้ว)' },
    { name: 'ม.4/2 ฟิสิกส์' },
    { name: 'ชุมนุมดนตรีสากล' },
  ];
  negatives.forEach((c) => {
    assert.strictEqual(Classroom.matchesRoom(c, '4/3'), false, `Should NOT match: ${JSON.stringify(c)}`);
  });
});

runTest('Subject Name Extraction: strips room tags and academic year cleanly', () => {
  assert.strictEqual(
    Classroom.extractSubjectName({ name: 'ม.4/3 คณิตศาสตร์เพิ่มเติม (2/2569)' }, '4/3'),
    'คณิตศาสตร์เพิ่มเติม'
  );
  assert.strictEqual(
    Classroom.extractSubjectName({ name: '4/3 ฟิสิกส์' }, '4/3'),
    'ฟิสิกส์'
  );
  assert.strictEqual(
    Classroom.extractSubjectName({ name: 'M.4/3 English Reading 2026-2027' }, '4/3'),
    'English Reading'
  );
  assert.strictEqual(
    Classroom.extractSubjectName({ name: 'เคมี ม.4/3 เทอม 1/69' }, '4/3'),
    'เคมี'
  );
});

runTest('Academic Year Filter: accepts May 2026–Apr 2027 and rejects 2025 & Jan–Mar 2026', () => {
  const win = Dates.getAcademicYearWindow('2026-12-14');
  assert.strictEqual(
    Classroom.isWorkInAcademicYear({ dueDate: { year: 2026, month: 6, day: 15 } }, win),
    true
  );
  assert.strictEqual(
    Classroom.isWorkInAcademicYear({ dueDate: { year: 2027, month: 2, day: 20 } }, win),
    true
  );
  assert.strictEqual(
    Classroom.isWorkInAcademicYear({ dueDate: { year: 2025, month: 11, day: 10 } }, win),
    false
  );
  // Feb 2026 belongs to previous academic year 2568 (2025–2026)
  assert.strictEqual(
    Classroom.isWorkInAcademicYear({ dueDate: { year: 2026, month: 2, day: 15 } }, win),
    false
  );
});

runTest('Catalog Filter: keeps only matching room, current academic year, and UNSUBMITTED work', () => {
  const catalog = Classroom.fetchSimulatedClassroomData('4/3', { todayISO: '2026-12-14' });
  assert.strictEqual(catalog.matchedCourses.length, 4, 'Should match exactly 4 courses for 4/3');
  assert.strictEqual(catalog.otherCourses.length, 2, 'Old grade 3/3 and club should be in otherCourses');

  const mathCourse = catalog.matchedCourses.find((c) => c.id === 'gc_math_curr');
  assert.ok(mathCourse);
  // Math had 3 items: 1 unsubmitted 2026, 1 TURNED_IN, 1 old 2025 -> only 1 should remain!
  assert.strictEqual(mathCourse.pendingItems.length, 1);
  assert.strictEqual(mathCourse.pendingItems[0].classroomWorkId, 'cw_m1');
  assert.strictEqual(mathCourse.skippedSubmittedCount, 1);
  assert.strictEqual(mathCourse.skippedOldYearCount, 1);

  // Physics group large project auto-classified properly
  const physCourse = catalog.matchedCourses.find((c) => c.id === 'gc_phys_curr');
  assert.strictEqual(physCourse.pendingItems[0].workType, 'group');
  assert.strictEqual(physCourse.pendingItems[0].size, 'large');
});

runTest('Merge & Sync: imports cleanly, deduplicates on re-sync, and auto-completes TURNED_IN work', () => {
  const state = { version: 1, isDemo: false, subjects: [], tasks: [] };
  const catalog1 = Classroom.fetchSimulatedClassroomData('4/3', { todayISO: '2026-12-14' });
  const configs1 = catalog1.matchedCourses.map((c) => ({
    course: c,
    subjectName: c.suggestedName,
    credits: 3.0,
  }));

  const res1 = Classroom.mergeClassroomIntoState(state, configs1);
  assert.strictEqual(res1.addedSubjects, 4);
  assert.strictEqual(res1.addedTasks, 4);
  assert.strictEqual(state.tasks.length, 4);

  // Re-sync identical catalog -> 0 duplicates!
  const res2 = Classroom.mergeClassroomIntoState(state, configs1);
  assert.strictEqual(res2.addedSubjects, 0);
  assert.strictEqual(res2.addedTasks, 0);
  assert.strictEqual(state.tasks.length, 4);

  // Simulate student turning in Math cw_m1 in Classroom -> auto-completes!
  const mathCfg = {
    course: {
      ...catalog1.matchedCourses.find((c) => c.id === 'gc_math_curr'),
      pendingItems: [],
      submittedWorkIds: ['cw_m1', 'cw_m2'],
    },
    subjectName: 'คณิตศาสตร์เพิ่มเติม',
    credits: 3.0,
  };
  const res3 = Classroom.mergeClassroomIntoState(state, [mathCfg]);
  assert.strictEqual(res3.autoCompletedTasks, 1);
  const mathTask = state.tasks.find((t) => t.classroomWorkId === 'cw_m1');
  assert.strictEqual(mathTask.completed, true);
});

if (!process.exitCode) {
  console.log('\nAll Classroom tests passed! ✅');
}
