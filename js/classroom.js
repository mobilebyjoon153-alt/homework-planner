(function (global) {
  'use strict';

  const Dates =
    typeof module !== 'undefined' && module.exports
      ? require('./dates.js')
      : global.HWPlanner.Dates;

  const CLIENT_ID_STORAGE_KEY = 'hw_planner_google_client_id_v1';
  const CLASSROOM_SCOPES = [
    'https://www.googleapis.com/auth/classroom.courses.readonly',
    'https://www.googleapis.com/auth/classroom.coursework.me.readonly',
    'https://www.googleapis.com/auth/userinfo.profile',
    'https://www.googleapis.com/auth/userinfo.email',
  ].join(' ');

  const SUBMITTED_STATES = new Set(['TURNED_IN', 'RETURNED']);

  const THAI_DIGIT_MAP = {
    '๐': '0',
    '๑': '1',
    '๒': '2',
    '๓': '3',
    '๔': '4',
    '๕': '5',
    '๖': '6',
    '๗': '7',
    '๘': '8',
    '๙': '9',
  };

  function normalizeThaiDigits(str) {
    return String(str || '').replace(/[๐-๙]/g, (ch) => THAI_DIGIT_MAP[ch] || ch);
  }

  function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * Build normalized room code from grade + room (e.g. grade='4', room='3' -> '4/3')
   * or from a custom query string (e.g. '4/3' or 'ป.6/2').
   */
  function buildRoomCode(grade, room, customQuery) {
    if (grade === 'custom') {
      return normalizeThaiDigits(String(customQuery || '')).trim();
    }
    const g = normalizeThaiDigits(String(grade || '')).replace(/[^\d]/g, '');
    const r = normalizeThaiDigits(String(room || '')).replace(/[^\d]/g, '');
    if (!g && !r) return '';
    if (g && r) return `${g}/${r}`;
    return g || r;
  }

  /**
   * Check whether a Google Classroom course belongs to the student's grade/room.
   * Boundary-safe: '4/3' matches 'ม.4/3 คณิต', '4/3 ฟิสิกส์', 'M.4/3', 'ม. ๔/๓', '4-3'
   * and strictly rejects '4/30', '4/13', '14/3', '3/3', '4/2'.
   */
  function matchesRoom(course, roomCode) {
    const cleanCode = normalizeThaiDigits(String(roomCode || '')).trim();
    if (!cleanCode) return true;

    const haystack = normalizeThaiDigits(
      `${course.name || ''} ${course.section || ''} ${course.room || ''}`
    );

    const slashMatch = cleanCode.match(/^(\d+)\s*[/\-]\s*(\d+)$/);
    if (slashMatch) {
      const g = slashMatch[1];
      const r = slashMatch[2];
      // Require non-digit before grade and non-digit after room
      const re = new RegExp(`(?:^|[^\\d])${g}\\s*[/\\-]\\s*${r}(?=$|[^\\d])`);
      return re.test(haystack);
    }

    // Fallback for custom room/section text (e.g. "CS101" or "ป.6/2")
    const normalizedNeedle = cleanCode.replace(/\s+/g, '\\s*');
    const customRe = new RegExp(
      `(?:^|[^\\da-zA-Zก-๙])${escapeRegex(cleanCode).replace(/\\ /g, '\\s*')}(?=$|[^\\da-zA-Zก-๙])`,
      'i'
    );
    return customRe.test(haystack) || haystack.toLowerCase().includes(cleanCode.toLowerCase()) && normalizedNeedle.length >= 3;
  }

  /**
   * Clean Classroom title into a readable subject name by stripping room tag and academic year noise.
   * e.g., "ม.4/3 คณิตศาสตร์เพิ่มเติม (1/2569)" -> "คณิตศาสตร์เพิ่มเติม"
   */
  function extractSubjectName(course, roomCode) {
    let name = normalizeThaiDigits(String((course && course.name) || '')).trim();
    const cleanCode = normalizeThaiDigits(String(roomCode || '')).trim();

    if (cleanCode) {
      const slashMatch = cleanCode.match(/^(\d+)\s*[/\-]\s*(\d+)$/);
      if (slashMatch) {
        const g = slashMatch[1];
        const r = slashMatch[2];
        const roomRe = new RegExp(
          `(?:ชั้น\\s*)?(?:ม\\.?|ป\\.?|M\\.?|ห้อง\\s*)?\\s*${g}\\s*[/\\-]\\s*${r}(?=$|[^\\d])`,
          'gi'
        );
        name = name.replace(roomRe, ' ');
      } else {
        name = name.replace(new RegExp(escapeRegex(cleanCode), 'gi'), ' ');
      }
    }

    // Remove trailing/parenthesized academic year patterns e.g. (2569), 1/2569, 2/2569, (2026-2027), เทอม 1/69
    name = name
      .replace(/\(?\s*(?:ภาคเรียน(?:ที่)?|เทอม)\s*[12]\s*(?:[/\-]\s*(?:25\d{2}|20\d{2}|\d{2}))?\s*\)?/gi, ' ')
      .replace(/\(?\s*[12]\s*\/\s*(?:25\d{2}|20\d{2})\s*\)?/g, ' ')
      .replace(/\(?\s*(?:ปีการศึกษา\s*)?(?:25\d{2}|20\d{2})(?:\s*[-–/]\s*(?:25\d{2}|20\d{2}))?\s*\)?/g, ' ')
      .replace(/^[\s\-–—:|/()[\]]+|[\s\-–—:|/()[\]]+$/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    return name || (course && course.name) || 'วิชาจาก Classroom';
  }

  /**
   * Convert Google Classroom dueDate (+ optional UTC dueTime) to local YYYY-MM-DD and HH:mm.
   * When dueTime is present, Google stores it in UTC, so convert UTC -> local date accurately.
   */
  function parseClassroomDueDate(cw) {
    if (!cw || !cw.dueDate || !cw.dueDate.year || !cw.dueDate.month || !cw.dueDate.day) {
      return { dueISO: null, dueTimeStr: '' };
    }
    const { year, month, day } = cw.dueDate;
    if (cw.dueTime && (typeof cw.dueTime.hours === 'number' || typeof cw.dueTime.minutes === 'number')) {
      const h = Number(cw.dueTime.hours) || 0;
      const m = Number(cw.dueTime.minutes) || 0;
      const dt = new Date(Date.UTC(year, month - 1, day, h, m));
      const pad = (n) => (n < 10 ? '0' + n : '' + n);
      return {
        dueISO: Dates.toISO(dt),
        dueTimeStr: `${pad(dt.getHours())}:${pad(dt.getMinutes())}`,
      };
    }
    // Date-only deadline: preserve calendar date directly
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    return {
      dueISO: `${year}-${pad(month)}-${pad(day)}`,
      dueTimeStr: '',
    };
  }

  function parseCreationISO(cw) {
    if (!cw || !cw.creationTime) return null;
    const dt = new Date(cw.creationTime);
    if (isNaN(dt.getTime())) return null;
    return Dates.toISO(dt);
  }

  /**
   * Determine if a coursework item belongs to the target overlapping 2-year academic year
   * (e.g., Academic Year 2569 = 2026–2027 -> window 2026-04-15 .. 2027-04-30).
   */
  function isWorkInAcademicYear(cw, academicWindow) {
    const { dueISO } = parseClassroomDueDate(cw);
    const createdISO = parseCreationISO(cw);
    const refISO = dueISO || createdISO;
    if (!refISO) return false;
    return refISO >= academicWindow.startISO && refISO <= academicWindow.endISO;
  }

  /**
   * Check whether a course itself is NOT clearly from a past academic year based on explicit year in title.
   * Allows courses with no year in title (very common) or matching startYear/endYear/BE year.
   */
  function isCourseCompatibleWithYear(course, academicWindow) {
    const text = normalizeThaiDigits(`${course.name || ''} ${course.section || ''}`);
    const allowedYears = new Set([
      academicWindow.startYear,
      academicWindow.endYear,
      academicWindow.thaiBE,
      academicWindow.thaiBE + 1,
    ]);

    const foundYears = [];
    const matches = text.match(/(?:25\d{2}|20\d{2})/g);
    if (matches) {
      matches.forEach((y) => foundYears.push(Number(y)));
    }
    if (foundYears.length === 0) return true;
    return foundYears.some((y) => allowedYears.has(y));
  }

  /**
   * Returns true if the student has NOT submitted the assignment yet.
   * TURNED_IN and RETURNED count as submitted.
   */
  function isUnsubmittedSubmission(submission) {
    if (!submission || !submission.state) return true;
    return !SUBMITTED_STATES.has(submission.state);
  }

  function isSubmittedSubmission(submission) {
    return Boolean(submission && submission.state && SUBMITTED_STATES.has(submission.state));
  }

  /**
   * Infer sensible defaults for workType ('group' | 'individual') and size ('small' | 'medium' | 'large')
   * from Thai/English assignment title & description.
   */
  function inferTaskAttributes(cw) {
    const text = `${(cw && cw.title) || ''} ${(cw && cw.description) || ''}`.toLowerCase();

    const groupKeywords = ['กลุ่ม', 'group', 'team', 'ทีม', 'จับคู่', 'คู่ละ', 'ช่วยกัน', 'ร่วมกัน'];
    const largeKeywords = ['โครงงาน', 'โปรเจกต์', 'โปรเจค', 'project', 'วิจัย', 'สไลด์', 'นำเสนอ', 'presentation', 'slide', 'วิดีโอ', 'คลิป', 'นิทรรศการ'];
    const mediumKeywords = ['รายงาน', 'report', 'แล็บ', 'lab', 'ทดลอง', 'essay', 'เรียงความ', 'สรุปบท', 'วิเคราะห์', 'ออกแบบ', 'โปสเตอร์', 'poster', 'บทความ'];

    const workType = groupKeywords.some((k) => text.includes(k)) ? 'group' : 'individual';
    let size = 'small';
    if (largeKeywords.some((k) => text.includes(k))) {
      size = 'large';
    } else if (mediumKeywords.some((k) => text.includes(k))) {
      size = 'medium';
    }
    return { workType, size };
  }

  /**
   * Filter raw Classroom courses + courseWork + submissions for a student's room & academic year.
   * Pure function — easy to unit test and reuse for both real Google API and Demo simulation!
   */
  function filterClassroomCatalog(rawCourses, workByCourseId, subsByCourseId, options) {
    const todayISO = options.todayISO || Dates.todayISO();
    const roomCode = options.roomCode || '';
    const academicWindow =
      options.academicWindow || Dates.getAcademicYearWindow(todayISO, options.academicStartYear);
    const includeNoDueDate = options.includeNoDueDate !== false;

    const matchedCourses = [];
    const otherCourses = [];

    (rawCourses || []).forEach((course) => {
      if (course.courseState && course.courseState !== 'ACTIVE') return;

      const roomMatched = matchesRoom(course, roomCode);
      const yearMatched = isCourseCompatibleWithYear(course, academicWindow);
      const workList = workByCourseId.get(course.id) || [];
      const subsList = subsByCourseId.get(course.id) || [];

      const subByWorkId = new Map();
      subsList.forEach((s) => {
        if (s && s.courseWorkId) subByWorkId.set(s.courseWorkId, s);
      });

      const pendingItems = [];
      const submittedWorkIds = [];
      let skippedOldYearCount = 0;
      let skippedSubmittedCount = 0;

      workList.forEach((cw) => {
        if (cw.state && cw.state !== 'PUBLISHED') return;
        const sub = subByWorkId.get(cw.id);
        const inYear = isWorkInAcademicYear(cw, academicWindow);

        if (isSubmittedSubmission(sub)) {
          skippedSubmittedCount += 1;
          submittedWorkIds.push(cw.id);
          return;
        }

        if (!inYear) {
          skippedOldYearCount += 1;
          return;
        }

        const { dueISO, dueTimeStr } = parseClassroomDueDate(cw);
        if (!dueISO && !includeNoDueDate) return;

        const inferred = inferTaskAttributes(cw);
        pendingItems.push({
          classroomCourseId: course.id,
          classroomWorkId: cw.id,
          title: (cw.title || 'งานไม่มีชื่อ').trim(),
          description: (cw.description || '').trim(),
          dueDate: dueISO || Dates.addDays(todayISO, 7),
          hasExplicitDueDate: Boolean(dueISO),
          dueTimeStr,
          alternateLink: cw.alternateLink || course.alternateLink || '',
          submissionState: (sub && sub.state) || 'NEW',
          workType: inferred.workType,
          size: inferred.size,
        });
      });

      const entry = {
        id: course.id,
        rawName: course.name || '',
        section: course.section || '',
        suggestedName: extractSubjectName(course, roomCode),
        alternateLink: course.alternateLink || '',
        roomMatched,
        yearMatched,
        pendingItems,
        submittedWorkIds,
        skippedOldYearCount,
        skippedSubmittedCount,
      };

      if (roomMatched && yearMatched) {
        matchedCourses.push(entry);
      } else {
        otherCourses.push(entry);
      }
    });

    return {
      academicWindow,
      roomCode,
      matchedCourses,
      otherCourses,
    };
  }

  /**
   * Merge selected Classroom courses & pending items into app state cleanly:
   * - Creates/links subjects with user-chosen credits
   * - Imports new unsubmitted assignments (deduped by classroomWorkId)
   * - Updates due dates/links for existing Classroom tasks
   * - Auto-completes previously imported tasks that are now TURNED_IN / RETURNED in Classroom
   */
  function mergeClassroomIntoState(state, selectedCourseConfigs, colorPalette, uidFn) {
    const colors = colorPalette || ['#3B6EA5', '#3D8B6E', '#C86D51', '#B88933', '#7D5BA6', '#2F8F9D', '#B85D78', '#64748B'];
    const makeId = uidFn || ((p) => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);

    let addedSubjects = 0;
    let addedTasks = 0;
    let updatedTasks = 0;
    let autoCompletedTasks = 0;

    // Build lookup for existing Classroom tasks
    const taskByWorkKey = new Map();
    state.tasks.forEach((t) => {
      if (t.classroomCourseId && t.classroomWorkId) {
        taskByWorkKey.set(`${t.classroomCourseId}:${t.classroomWorkId}`, t);
      }
    });

    selectedCourseConfigs.forEach((cfg) => {
      const { course, subjectName, credits } = cfg;
      const cleanCredits = Math.max(0.5, Math.min(12, Number(credits) || 1.0));
      const cleanName = (subjectName || course.suggestedName || course.rawName || 'วิชาจาก Classroom').trim();

      // Find existing linked subject (by classroomCourseId first, then exact name)
      let subject = state.subjects.find((s) => s.classroomCourseId === course.id);
      if (!subject) {
        subject = state.subjects.find(
          (s) => s.name.trim().toLowerCase() === cleanName.toLowerCase()
        );
      }

      if (subject) {
        subject.classroomCourseId = course.id;
        subject.credits = cleanCredits;
        subject.name = cleanName;
      } else {
        subject = {
          id: makeId('sub'),
          name: cleanName,
          credits: cleanCredits,
          color: colors[state.subjects.length % colors.length],
          classroomCourseId: course.id,
        };
        state.subjects.push(subject);
        addedSubjects += 1;
      }

      // Auto-complete tasks that have since been submitted in Classroom
      (course.submittedWorkIds || []).forEach((cwId) => {
        const key = `${course.id}:${cwId}`;
        const existing = taskByWorkKey.get(key);
        if (existing && !existing.completed) {
          existing.completed = true;
          existing.completedAt = new Date().toISOString();
          autoCompletedTasks += 1;
        }
      });

      // Import or update unsubmitted items
      (course.pendingItems || []).forEach((item) => {
        const key = `${item.classroomCourseId}:${item.classroomWorkId}`;
        const existing = taskByWorkKey.get(key);
        const dueNote = !item.hasExplicitDueDate
          ? 'ยังไม่ระบุวันส่งใน Classroom (ตั้งไว้ +7 วันชั่วคราว)'
          : item.dueTimeStr
            ? `กำหนดส่งเวลา ${item.dueTimeStr} น.`
            : '';

        if (existing) {
          // Keep user's manual edits to size/workType/progress, refresh title/due/link
          existing.subjectId = subject.id;
          existing.title = item.title;
          if (item.hasExplicitDueDate) {
            existing.dueDate = item.dueDate;
          }
          existing.classroomLink = item.alternateLink;
          existing.classroomDueTime = item.dueTimeStr || '';
          existing.noExplicitDueDate = !item.hasExplicitDueDate;
          // If student unsubmitted (RECLAIMED_BY_STUDENT), bring it back if it was auto-completed
          if (existing.completed && item.submissionState === 'RECLAIMED_BY_STUDENT') {
            existing.completed = false;
            delete existing.completedAt;
          }
          updatedTasks += 1;
        } else {
          const newTask = {
            id: makeId('task'),
            subjectId: subject.id,
            title: item.title,
            dueDate: item.dueDate,
            workType: item.workType,
            size: item.size,
            completedSessions: 0,
            completed: false,
            note: dueNote,
            createdAt: new Date().toISOString(),
            source: 'classroom',
            classroomCourseId: item.classroomCourseId,
            classroomWorkId: item.classroomWorkId,
            classroomLink: item.alternateLink,
            classroomDueTime: item.dueTimeStr || '',
            noExplicitDueDate: !item.hasExplicitDueDate,
          };
          state.tasks.push(newTask);
          taskByWorkKey.set(key, newTask);
          addedTasks += 1;
        }
      });
    });

    return {
      addedSubjects,
      addedTasks,
      updatedTasks,
      autoCompletedTasks,
    };
  }

  // =========================================================================
  // Browser-Only Google OAuth2 (GIS) & Classroom REST API v1 Client
  // =========================================================================

  let activeAccessToken = null;
  let activeUser = null;
  let isSimulatedSession = false;

  function getConfiguredClientId() {
    // 1. Check URL parameter ?gclient=... (useful for sharing configured links)
    try {
      const params = new URLSearchParams(global.location ? global.location.search : '');
      const fromUrl = (params.get('gclient') || '').trim();
      if (fromUrl && fromUrl.endsWith('.apps.googleusercontent.com')) {
        localStorage.setItem(CLIENT_ID_STORAGE_KEY, fromUrl);
        return fromUrl;
      }
    } catch (_) {}

    // 2. Check repo config.js (primary way when owner deploys for all friends)
    const fromConfig =
      global.HW_PLANNER_CONFIG && typeof global.HW_PLANNER_CONFIG.GOOGLE_CLIENT_ID === 'string'
        ? global.HW_PLANNER_CONFIG.GOOGLE_CLIENT_ID.trim()
        : '';
    if (fromConfig) return fromConfig;

    // 3. Check localStorage override
    try {
      return (localStorage.getItem(CLIENT_ID_STORAGE_KEY) || '').trim();
    } catch (_) {
      return '';
    }
  }

  function saveCustomClientId(clientId) {
    try {
      const clean = String(clientId || '').trim();
      if (clean) localStorage.setItem(CLIENT_ID_STORAGE_KEY, clean);
      else localStorage.removeItem(CLIENT_ID_STORAGE_KEY);
    } catch (_) {}
  }

  function hasBakedClientId() {
    return Boolean(
      global.HW_PLANNER_CONFIG &&
        typeof global.HW_PLANNER_CONFIG.GOOGLE_CLIENT_ID === 'string' &&
        global.HW_PLANNER_CONFIG.GOOGLE_CLIENT_ID.trim()
    );
  }

  function getSession() {
    return {
      connected: Boolean(activeAccessToken || isSimulatedSession),
      isSimulated: isSimulatedSession,
      user: activeUser,
    };
  }

  function signOut() {
    if (activeAccessToken && global.google && global.google.accounts && global.google.accounts.oauth2) {
      try {
        global.google.accounts.oauth2.revoke(activeAccessToken, () => {});
      } catch (_) {}
    }
    activeAccessToken = null;
    activeUser = null;
    isSimulatedSession = false;
  }

  function requestGoogleSignIn(clientId) {
    return new Promise((resolve, reject) => {
      const cid = (clientId || getConfiguredClientId() || '').trim();
      if (!cid) {
        reject(new Error('NO_CLIENT_ID'));
        return;
      }
      if (!global.google || !global.google.accounts || !global.google.accounts.oauth2) {
        reject(new Error('GIS_NOT_LOADED'));
        return;
      }

      const tokenClient = global.google.accounts.oauth2.initTokenClient({
        client_id: cid,
        scope: CLASSROOM_SCOPES,
        callback: async (resp) => {
          if (resp.error) {
            reject(new Error(resp.error_description || resp.error));
            return;
          }
          activeAccessToken = resp.access_token;
          isSimulatedSession = false;
          try {
            const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
              headers: { Authorization: `Bearer ${activeAccessToken}` },
            });
            if (profileRes.ok) {
              activeUser = await profileRes.json();
            } else {
              activeUser = { name: 'บัญชี Google', email: '' };
            }
          } catch (_) {
            activeUser = { name: 'บัญชี Google', email: '' };
          }
          resolve({ accessToken: activeAccessToken, user: activeUser });
        },
        error_callback: (err) => {
          reject(new Error((err && err.message) || 'การเข้าสู่ระบบถูกยกเลิก'));
        },
      });

      tokenClient.requestAccessToken({ prompt: activeAccessToken ? '' : 'select_account' });
    });
  }

  async function fetchPaginated(baseUrl, arrayKey, accessToken) {
    const all = [];
    let pageToken = '';
    for (let page = 0; page < 15; page++) {
      const sep = baseUrl.includes('?') ? '&' : '?';
      const url = pageToken
        ? `${baseUrl}${sep}pageToken=${encodeURIComponent(pageToken)}`
        : baseUrl;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        if (res.status === 401) {
          activeAccessToken = null;
          throw new Error('TOKEN_EXPIRED');
        }
        const errText = await res.text().catch(() => '');
        throw new Error(`Classroom API error (${res.status}): ${errText.slice(0, 140)}`);
      }
      const data = await res.json();
      if (Array.isArray(data[arrayKey])) {
        all.push(...data[arrayKey]);
      }
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return all;
  }

  async function runWithConcurrency(items, limit, worker) {
    const results = new Array(items.length);
    let idx = 0;
    async function next() {
      while (idx < items.length) {
        const cur = idx++;
        results[cur] = await worker(items[cur], cur);
      }
    }
    const runners = [];
    for (let i = 0; i < Math.min(limit, items.length); i++) {
      runners.push(next());
    }
    await Promise.all(runners);
    return results;
  }

  /**
   * Fetch all active courses, coursework, and student submissions from live Google Classroom API v1.
   */
  async function fetchLiveClassroomData(roomCode, options) {
    if (!activeAccessToken) throw new Error('NOT_SIGNED_IN');
    const onProgress = (options && options.onProgress) || (() => {});

    onProgress('กำลังดึงรายชื่อห้องเรียนจาก Google Classroom...');
    const rawCourses = await fetchPaginated(
      'https://classroom.googleapis.com/v1/courses?studentId=me&courseStates=ACTIVE&pageSize=100',
      'courses',
      activeAccessToken
    );

    const todayISO = (options && options.todayISO) || Dates.todayISO();
    const academicWindow = Dates.getAcademicYearWindow(todayISO, options && options.academicStartYear);

    // Fetch coursework & submissions for room-matched courses first (plus optionally others if requested)
    const targetCourses = rawCourses.filter(
      (c) => matchesRoom(c, roomCode) && isCourseCompatibleWithYear(c, academicWindow)
    );
    // Also fetch all remaining active courses (up to 25) so user can tick extra rooms if teacher forgot "4/3"
    const extraCourses = rawCourses
      .filter((c) => !targetCourses.includes(c))
      .slice(0, 25);
    const coursesToInspect = [...targetCourses, ...extraCourses];

    const workByCourseId = new Map();
    const subsByCourseId = new Map();
    let doneCount = 0;

    await runWithConcurrency(coursesToInspect, 4, async (course) => {
      try {
        const [work, subs] = await Promise.all([
          fetchPaginated(
            `https://classroom.googleapis.com/v1/courses/${encodeURIComponent(course.id)}/courseWork?courseWorkStates=PUBLISHED&pageSize=100`,
            'courseWork',
            activeAccessToken
          ),
          fetchPaginated(
            `https://classroom.googleapis.com/v1/courses/${encodeURIComponent(course.id)}/courseWork/-/studentSubmissions?userId=me&pageSize=100`,
            'studentSubmissions',
            activeAccessToken
          ),
        ]);
        workByCourseId.set(course.id, work);
        subsByCourseId.set(course.id, subs);
      } catch (err) {
        if (err.message === 'TOKEN_EXPIRED') throw err;
        workByCourseId.set(course.id, []);
        subsByCourseId.set(course.id, []);
      } finally {
        doneCount += 1;
        onProgress(`กำลังตรวจสอบงานค้าง (${doneCount}/${coursesToInspect.length} ห้อง)...`);
      }
    });

    return filterClassroomCatalog(rawCourses, workByCourseId, subsByCourseId, {
      todayISO,
      roomCode,
      academicWindow,
      includeNoDueDate: options && options.includeNoDueDate,
    });
  }

  /**
   * Generate realistic Thai High School Classroom mock data for testing the full flow
   * before configuring a Google Cloud Client ID.
   */
  function startSimulatedSignIn(roomCode) {
    isSimulatedSession = true;
    activeAccessToken = null;
    activeUser = {
      name: 'นักเรียนทดสอบ (Demo)',
      email: 'student.demo@school.ac.th',
      picture: '',
    };
    return activeUser;
  }

  function fetchSimulatedClassroomData(roomCode, options) {
    const todayISO = (options && options.todayISO) || Dates.todayISO();
    const academicWindow = Dates.getAcademicYearWindow(todayISO, options && options.academicStartYear);
    const displayRoom = roomCode || '4/3';
    const prevGrade = (() => {
      const m = displayRoom.match(/^(\d+)\/(\d+)$/);
      return m ? `${Math.max(1, Number(m[1]) - 1)}/${m[2]}` : '3/3';
    })();

    function dueObj(offsetDays, utcHour) {
      const iso = Dates.addDays(todayISO, offsetDays);
      const [y, m, d] = iso.split('-').map(Number);
      return {
        dueDate: { year: y, month: m, day: d },
        dueTime: { hours: typeof utcHour === 'number' ? utcHour : 16, minutes: 59 },
      };
    }

    const rawCourses = [
      {
        id: 'gc_math_curr',
        name: `ม.${displayRoom} คณิตศาสตร์เพิ่มเติม 2/${academicWindow.thaiBE}`,
        section: `ห้อง ${displayRoom}`,
        courseState: 'ACTIVE',
        alternateLink: 'https://classroom.google.com/',
      },
      {
        id: 'gc_phys_curr',
        name: `${displayRoom} ฟิสิกส์`,
        section: `ม.${displayRoom}`,
        courseState: 'ACTIVE',
        alternateLink: 'https://classroom.google.com/',
      },
      {
        id: 'gc_chem_curr',
        name: `เคมี ม.${displayRoom}`,
        section: `ปีการศึกษา ${academicWindow.thaiBE}`,
        courseState: 'ACTIVE',
        alternateLink: 'https://classroom.google.com/',
      },
      {
        id: 'gc_eng_curr',
        name: `M.${displayRoom} English Communication`,
        section: '',
        courseState: 'ACTIVE',
        alternateLink: 'https://classroom.google.com/',
      },
      {
        id: 'gc_old_grade',
        name: `ม.${prevGrade} คณิตศาสตร์ (ปีที่แล้ว)`,
        section: `${academicWindow.thaiBE - 1}`,
        courseState: 'ACTIVE',
        alternateLink: 'https://classroom.google.com/',
      },
      {
        id: 'gc_club',
        name: 'ชุมนุมหุ่นยนต์และเขียนโปรแกรม',
        section: 'ทุกห้อง',
        courseState: 'ACTIVE',
        alternateLink: 'https://classroom.google.com/',
      },
    ];

    const workByCourseId = new Map([
      [
        'gc_math_curr',
        [
          {
            id: 'cw_m1',
            title: 'แบบฝึกหัดเมทริกซ์ ชุดที่ 3',
            state: 'PUBLISHED',
            creationTime: `${academicWindow.startYear}-11-10T03:00:00Z`,
            ...dueObj(1),
            alternateLink: 'https://classroom.google.com/',
          },
          {
            id: 'cw_m2',
            title: 'แบบฝึกหัดฟังก์ชันเอกซ์โพเนนเชียล (ส่งแล้ว)',
            state: 'PUBLISHED',
            creationTime: `${academicWindow.startYear}-10-05T03:00:00Z`,
            ...dueObj(-5),
            alternateLink: 'https://classroom.google.com/',
          },
          {
            id: 'cw_m_old',
            title: 'งานเก่าปีการศึกษาที่แล้ว (ควรถูกกรองออก)',
            state: 'PUBLISHED',
            creationTime: `${academicWindow.startYear - 1}-11-01T03:00:00Z`,
            dueDate: { year: academicWindow.startYear - 1, month: 11, day: 20 },
            alternateLink: 'https://classroom.google.com/',
          },
        ],
      ],
      [
        'gc_phys_curr',
        [
          {
            id: 'cw_p1',
            title: 'โครงงานกลุ่มทดลองเรื่องคลื่นและเสียง + สไลด์นำเสนอ',
            description: 'ทำงานกลุ่มละ 4 คน ส่งไฟล์สไลด์ก่อนนำเสนอ',
            state: 'PUBLISHED',
            creationTime: `${academicWindow.startYear}-12-01T03:00:00Z`,
            ...dueObj(5),
            alternateLink: 'https://classroom.google.com/',
          },
        ],
      ],
      [
        'gc_chem_curr',
        [
          {
            id: 'cw_c1',
            title: 'รายงานแล็บอัตราการเกิดปฏิกิริยาเคมี (งานกลุ่ม)',
            state: 'PUBLISHED',
            creationTime: `${academicWindow.startYear}-12-02T03:00:00Z`,
            ...dueObj(3),
            alternateLink: 'https://classroom.google.com/',
          },
        ],
      ],
      [
        'gc_eng_curr',
        [
          {
            id: 'cw_e1',
            title: 'Write a 250-word Essay on AI in Education',
            state: 'PUBLISHED',
            creationTime: `${academicWindow.startYear}-12-05T03:00:00Z`,
            ...dueObj(4),
            alternateLink: 'https://classroom.google.com/',
          },
        ],
      ],
      [
        'gc_old_grade',
        [
          {
            id: 'cw_old1',
            title: 'งานค้างสมัยปีก่อน (ต้องไม่ถูกดึง)',
            state: 'PUBLISHED',
            creationTime: `${academicWindow.startYear - 1}-08-01T03:00:00Z`,
            dueDate: { year: academicWindow.startYear - 1, month: 9, day: 15 },
          },
        ],
      ],
      [
        'gc_club',
        [
          {
            id: 'cw_club1',
            title: 'ส่งแบบร่างหุ่นยนต์กู้ภัย',
            state: 'PUBLISHED',
            creationTime: `${academicWindow.startYear}-12-01T03:00:00Z`,
            ...dueObj(6),
            alternateLink: 'https://classroom.google.com/',
          },
        ],
      ],
    ]);

    const subsByCourseId = new Map([
      [
        'gc_math_curr',
        [
          { courseWorkId: 'cw_m1', state: 'CREATED' },
          { courseWorkId: 'cw_m2', state: 'TURNED_IN' },
          { courseWorkId: 'cw_m_old', state: 'NEW' },
        ],
      ],
      ['gc_phys_curr', [{ courseWorkId: 'cw_p1', state: 'NEW' }]],
      ['gc_chem_curr', [{ courseWorkId: 'cw_c1', state: 'CREATED' }]],
      ['gc_eng_curr', [{ courseWorkId: 'cw_e1', state: 'RECLAIMED_BY_STUDENT' }]],
      ['gc_old_grade', [{ courseWorkId: 'cw_old1', state: 'NEW' }]],
      ['gc_club', [{ courseWorkId: 'cw_club1', state: 'NEW' }]],
    ]);

    return filterClassroomCatalog(rawCourses, workByCourseId, subsByCourseId, {
      todayISO,
      roomCode: displayRoom,
      academicWindow,
      includeNoDueDate: options && options.includeNoDueDate,
    });
  }

  const api = {
    CLASSROOM_SCOPES,
    normalizeThaiDigits,
    buildRoomCode,
    matchesRoom,
    extractSubjectName,
    parseClassroomDueDate,
    isWorkInAcademicYear,
    isCourseCompatibleWithYear,
    isUnsubmittedSubmission,
    isSubmittedSubmission,
    inferTaskAttributes,
    filterClassroomCatalog,
    mergeClassroomIntoState,
    getConfiguredClientId,
    saveCustomClientId,
    hasBakedClientId,
    getSession,
    signOut,
    requestGoogleSignIn,
    fetchLiveClassroomData,
    startSimulatedSignIn,
    fetchSimulatedClassroomData,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.HWPlanner = global.HWPlanner || {};
    global.HWPlanner.Classroom = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
