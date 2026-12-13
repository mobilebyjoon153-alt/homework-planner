(function (global) {
  'use strict';

  const Dates = global.HWPlanner.Dates;
  const STORAGE_KEY = 'hw_planner_state_v1';
  const THEME_KEY = 'hw_planner_theme_v1';

  const SUBJECT_COLORS = [
    { name: 'น้ำเงินหม่น', hex: '#3B6EA5' },
    { name: 'เขียวใบไม้', hex: '#3D8B6E' },
    { name: 'อิฐอบอุ่น', hex: '#C86D51' },
    { name: 'มัสตาร์ด', hex: '#B88933' },
    { name: 'ม่วงพลัม', hex: '#7D5BA6' },
    { name: 'ฟ้าอมเขียว', hex: '#2F8F9D' },
    { name: 'ชมพูตุ่น', hex: '#B85D78' },
    { name: 'เทาหิน', hex: '#64748B' },
  ];

  function uid(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function createSampleState(todayISO) {
    const today = todayISO || Dates.todayISO();
    const subjects = [
      { id: 'sub_math', name: 'คณิตศาสตร์เพิ่มเติม', credits: 3.0, color: '#3B6EA5' },
      { id: 'sub_phys', name: 'ฟิสิกส์', credits: 3.0, color: '#7D5BA6' },
      { id: 'sub_chem', name: 'เคมี', credits: 2.5, color: '#2F8F9D' },
      { id: 'sub_eng', name: 'ภาษาอังกฤษ', credits: 2.0, color: '#3D8B6E' },
      { id: 'sub_soc', name: 'สังคมศึกษา', credits: 1.5, color: '#B88933' },
      { id: 'sub_art', name: 'ศิลปะ / ออกแบบ', credits: 1.0, color: '#C86D51' },
    ];

    const nowISO = new Date().toISOString();
    const tasks = [
      {
        id: 'task_demo_1',
        subjectId: 'sub_math',
        title: 'แบบฝึกหัดบทที่ 4 แคลคูลัสเบื้องต้น (15 ข้อ)',
        dueDate: Dates.addDays(today, 1),
        workType: 'individual',
        size: 'small',
        completedSessions: 0,
        completed: false,
        note: 'ทำลงสมุดส่งคาบเช้า',
        createdAt: nowISO,
      },
      {
        id: 'task_demo_2',
        subjectId: 'sub_phys',
        title: 'โครงงานทดลองวงจรไฟฟ้า + สไลด์นำเสนอ',
        dueDate: Dates.addDays(today, 5),
        workType: 'group',
        size: 'large',
        completedSessions: 0,
        completed: false,
        note: 'แบ่งทำสไลด์กับเพื่อน 4 คน',
        createdAt: nowISO,
      },
      {
        id: 'task_demo_3',
        subjectId: 'sub_chem',
        title: 'สรุปรายงานแล็บการไทเทรตกรด-เบส',
        dueDate: Dates.addDays(today, 3),
        workType: 'group',
        size: 'medium',
        completedSessions: 0,
        completed: false,
        note: '',
        createdAt: nowISO,
      },
      {
        id: 'task_demo_4',
        subjectId: 'sub_eng',
        title: 'เขียน Essay 300 คำ เรื่องเทคโนโลยีในชีวิตประจำวัน',
        dueDate: Dates.addDays(today, 4),
        workType: 'individual',
        size: 'medium',
        completedSessions: 0,
        completed: false,
        note: 'ส่งไฟล์ PDF ใน Google Classroom',
        createdAt: nowISO,
      },
      {
        id: 'task_demo_5',
        subjectId: 'sub_soc',
        title: 'สรุปข่าวเศรษฐกิจประจำสัปดาห์ 1 หน้า',
        dueDate: Dates.addDays(today, 6),
        workType: 'individual',
        size: 'small',
        completedSessions: 0,
        completed: false,
        note: '',
        createdAt: nowISO,
      },
      {
        id: 'task_demo_6',
        subjectId: 'sub_art',
        title: 'ออกแบบโปสเตอร์รณรงค์ลดขยะ',
        dueDate: Dates.addDays(today, 7),
        workType: 'individual',
        size: 'small',
        completedSessions: 0,
        completed: false,
        note: '',
        createdAt: nowISO,
      },
    ];

    return {
      version: 1,
      isDemo: true,
      subjects,
      tasks,
      classroom: normalizeClassroomPrefs(),
    };
  }

  const SUBJECT_PRESETS = {
    highschool: [
      { name: 'คณิตศาสตร์', credits: 2.0, color: '#3B6EA5' },
      { name: 'ฟิสิกส์', credits: 2.0, color: '#7D5BA6' },
      { name: 'เคมี', credits: 1.5, color: '#2F8F9D' },
      { name: 'ชีววิทยา', credits: 1.5, color: '#3D8B6E' },
      { name: 'ภาษาอังกฤษ', credits: 1.5, color: '#B85D78' },
      { name: 'ภาษาไทย', credits: 1.0, color: '#C86D51' },
      { name: 'สังคมศึกษา', credits: 1.0, color: '#B88933' },
      { name: 'คอมพิวเตอร์', credits: 1.0, color: '#64748B' },
    ],
    university: [
      { name: 'วิชาเอกบังคับ 1', credits: 3.0, color: '#3B6EA5' },
      { name: 'วิชาเอกบังคับ 2', credits: 3.0, color: '#7D5BA6' },
      { name: 'แคลคูลัส / สถิติ', credits: 3.0, color: '#2F8F9D' },
      { name: 'ปฏิบัติการ (Lab)', credits: 1.0, color: '#C86D51' },
      { name: 'ภาษาอังกฤษสื่อสาร', credits: 3.0, color: '#3D8B6E' },
      { name: 'วิชาศึกษาทั่วไป (GenEd)', credits: 2.0, color: '#B88933' },
    ],
  };

  const DEFAULT_CLASSROOM_PREFS = {
    grade: '4',
    room: '3',
    customRoom: '',
    includeNoDueDate: true,
    lastSyncedAt: '',
    courseCredits: {},
    courseNames: {},
  };

  function normalizeClassroomPrefs(raw) {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_CLASSROOM_PREFS, courseCredits: {}, courseNames: {} };
    return {
      grade: typeof raw.grade === 'string' ? raw.grade : '4',
      room: typeof raw.room === 'string' ? raw.room : '3',
      customRoom: typeof raw.customRoom === 'string' ? raw.customRoom : '',
      includeNoDueDate: raw.includeNoDueDate !== false,
      lastSyncedAt: typeof raw.lastSyncedAt === 'string' ? raw.lastSyncedAt : '',
      courseCredits: raw.courseCredits && typeof raw.courseCredits === 'object' ? { ...raw.courseCredits } : {},
      courseNames: raw.courseNames && typeof raw.courseNames === 'object' ? { ...raw.courseNames } : {},
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const sample = createSampleState();
        sample.classroom = normalizeClassroomPrefs();
        saveState(sample);
        return sample;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.subjects) || !Array.isArray(parsed.tasks)) {
        const sample = createSampleState();
        sample.classroom = normalizeClassroomPrefs();
        saveState(sample);
        return sample;
      }
      return {
        version: 1,
        isDemo: Boolean(parsed.isDemo),
        subjects: parsed.subjects,
        tasks: parsed.tasks,
        classroom: normalizeClassroomPrefs(parsed.classroom),
      };
    } catch (_) {
      const sample = createSampleState();
      sample.classroom = normalizeClassroomPrefs();
      return sample;
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // Ignore storage quota errors cleanly
    }
  }

  function loadTheme() {
    try {
      return localStorage.getItem(THEME_KEY) || 'light';
    } catch (_) {
      return 'light';
    }
  }

  function saveTheme(theme) {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (_) {}
  }

  function validateImportedData(data) {
    if (!data || typeof data !== 'object') return null;
    if (!Array.isArray(data.subjects) || !Array.isArray(data.tasks)) return null;

    const cleanSubjects = data.subjects
      .filter((s) => s && typeof s.name === 'string' && s.name.trim())
      .map((s, idx) => ({
        id: String(s.id || uid('sub')),
        name: s.name.trim().slice(0, 80),
        credits: Math.max(0.5, Math.min(12, Number(s.credits) || 1.0)),
        color: typeof s.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.color)
          ? s.color
          : SUBJECT_COLORS[idx % SUBJECT_COLORS.length].hex,
        ...(s.classroomCourseId ? { classroomCourseId: String(s.classroomCourseId) } : {}),
      }));

    const validSizes = new Set(['small', 'medium', 'large']);
    const validTypes = new Set(['individual', 'group']);

    const cleanTasks = data.tasks
      .filter((t) => t && typeof t.title === 'string' && t.title.trim())
      .map((t) => ({
        id: String(t.id || uid('task')),
        subjectId: String(t.subjectId || (cleanSubjects[0] ? cleanSubjects[0].id : '')),
        title: t.title.trim().slice(0, 160),
        dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(t.dueDate))
          ? String(t.dueDate)
          : Dates.addDays(Dates.todayISO(), 2),
        workType: validTypes.has(t.workType) ? t.workType : 'individual',
        size: validSizes.has(t.size) ? t.size : 'small',
        completedSessions: Math.max(0, Math.floor(Number(t.completedSessions) || 0)),
        completed: Boolean(t.completed),
        note: typeof t.note === 'string' ? t.note.trim().slice(0, 300) : '',
        createdAt: t.createdAt || new Date().toISOString(),
        completedAt: t.completedAt || undefined,
        ...(t.source ? { source: String(t.source) } : {}),
        ...(t.classroomCourseId ? { classroomCourseId: String(t.classroomCourseId) } : {}),
        ...(t.classroomWorkId ? { classroomWorkId: String(t.classroomWorkId) } : {}),
        ...(t.classroomLink ? { classroomLink: String(t.classroomLink) } : {}),
        ...(t.classroomDueTime ? { classroomDueTime: String(t.classroomDueTime) } : {}),
      }));

    return {
      version: 1,
      isDemo: false,
      subjects: cleanSubjects,
      tasks: cleanTasks,
      classroom: normalizeClassroomPrefs(data.classroom),
    };
  }

  global.HWPlanner = global.HWPlanner || {};
  global.HWPlanner.Storage = {
    SUBJECT_COLORS,
    SUBJECT_PRESETS,
    uid,
    createSampleState,
    loadState,
    saveState,
    loadTheme,
    saveTheme,
    validateImportedData,
  };
})(window);
