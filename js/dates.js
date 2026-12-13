(function (global) {
  'use strict';

  const THAI_DAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  const THAI_DAYS_FULL = [
    'วันอาทิตย์',
    'วันจันทร์',
    'วันอังคาร',
    'วันพุธ',
    'วันพฤหัสบดี',
    'วันศุกร์',
    'วันเสาร์',
  ];
  const THAI_MONTHS_SHORT = [
    'ม.ค.',
    'ก.พ.',
    'มี.ค.',
    'เม.ย.',
    'พ.ค.',
    'มิ.ย.',
    'ก.ค.',
    'ส.ค.',
    'ก.ย.',
    'ต.ค.',
    'พ.ย.',
    'ธ.ค.',
  ];
  const THAI_MONTHS_FULL = [
    'มกราคม',
    'กุมภาพันธ์',
    'มีนาคม',
    'เมษายน',
    'พฤษภาคม',
    'มิถุนายน',
    'กรกฎาคม',
    'สิงหาคม',
    'กันยายน',
    'ตุลาคม',
    'พฤศจิกายน',
    'ธันวาคม',
  ];

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  /** Format a local Date into YYYY-MM-DD */
  function toISO(date) {
    const d = date instanceof Date ? date : parseISO(date);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  /** Parse YYYY-MM-DD as local midnight to avoid UTC offset bugs */
  function parseISO(isoStr) {
    if (isoStr instanceof Date) {
      return new Date(isoStr.getFullYear(), isoStr.getMonth(), isoStr.getDate());
    }
    const parts = String(isoStr).split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) {
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    }
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  /** Return today's YYYY-MM-DD in local time */
  function todayISO() {
    const now = new Date();
    return toISO(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  }

  /** Add calendar days to an ISO date string */
  function addDays(isoStr, days) {
    const d = parseISO(isoStr);
    d.setDate(d.getDate() + days);
    return toISO(d);
  }

  /** Difference in whole calendar days: target - base */
  function diffDays(targetISO, baseISO) {
    const a = parseISO(targetISO);
    const b = parseISO(baseISO);
    const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((utcA - utcB) / 86400000);
  }

  function formatThaiHeaderDate(isoStr) {
    const d = parseISO(isoStr);
    const dayName = THAI_DAYS_FULL[d.getDay()];
    const monthName = THAI_MONTHS_FULL[d.getMonth()];
    const beYear = d.getFullYear() + 543;
    return `${dayName}ที่ ${d.getDate()} ${monthName} ${beYear}`;
  }

  function formatThaiShort(isoStr) {
    const d = parseISO(isoStr);
    return `${THAI_DAYS_SHORT[d.getDay()]} ${d.getDate()} ${THAI_MONTHS_SHORT[d.getMonth()]}`;
  }

  function formatDayNumMonth(isoStr) {
    const d = parseISO(isoStr);
    return `${d.getDate()} ${THAI_MONTHS_SHORT[d.getMonth()]}`;
  }

  function getThaiDayShort(isoStr) {
    return THAI_DAYS_SHORT[parseISO(isoStr).getDay()];
  }

  function getThaiDayFull(isoStr) {
    return THAI_DAYS_FULL[parseISO(isoStr).getDay()];
  }

  function isWeekend(isoStr) {
    const dow = parseISO(isoStr).getDay();
    return dow === 0 || dow === 6;
  }

  function formatRelativeDue(dueISO, baseISO) {
    const diff = diffDays(dueISO, baseISO);
    if (diff < 0) return { text: `เลยกำหนด ${Math.abs(diff)} วัน`, tone: 'overdue', daysLeft: diff };
    if (diff === 0) return { text: 'ส่งวันนี้', tone: 'today', daysLeft: 0 };
    if (diff === 1) return { text: 'ส่งพรุ่งนี้', tone: 'soon', daysLeft: 1 };
    if (diff === 2) return { text: 'อีก 2 วัน', tone: 'soon', daysLeft: 2 };
    if (diff <= 5) return { text: `อีก ${diff} วัน`, tone: 'upcoming', daysLeft: diff };
    return { text: `อีก ${diff} วัน`, tone: 'normal', daysLeft: diff };
  }

  function formatRelativeDayLabel(isoStr, baseISO) {
    const diff = diffDays(isoStr, baseISO);
    if (diff === 0) return 'วันนี้';
    if (diff === 1) return 'พรุ่งนี้';
    if (diff === 2) return 'มะรืน';
    return getThaiDayFull(isoStr);
  }

  /**
   * Compute Thai Academic Year window overlapping 2 calendar years (e.g., 2026–2027 = ปีการศึกษา 2569).
   * Thai schools start Term 1 around May of startYear and end Term 2 around March/April of endYear.
   * Uses April 15 (startYear) .. April 30 (endYear) to tolerate early pre-term assignments while
   * strictly excluding previous academic year's Term 2 (Jan–Mar of startYear) and prior years.
   */
  function getAcademicYearWindow(refISO, overrideStartYear) {
    const d = parseISO(refISO || todayISO());
    let startYear;
    if (typeof overrideStartYear === 'number' && !isNaN(overrideStartYear)) {
      startYear = overrideStartYear;
    } else {
      const month = d.getMonth() + 1; // 1..12
      startYear = month >= 5 ? d.getFullYear() : d.getFullYear() - 1;
    }
    const endYear = startYear + 1;
    const thaiBE = startYear + 543;
    return {
      startYear,
      endYear,
      thaiBE,
      startISO: `${startYear}-04-15`,
      endISO: `${endYear}-04-30`,
      label: `ปีการศึกษา ${thaiBE} (${startYear}–${endYear})`,
      shortLabel: `${startYear}–${endYear}`,
    };
  }

  const api = {
    toISO,
    parseISO,
    todayISO,
    addDays,
    diffDays,
    formatThaiHeaderDate,
    formatThaiShort,
    formatDayNumMonth,
    getThaiDayShort,
    getThaiDayFull,
    isWeekend,
    formatRelativeDue,
    formatRelativeDayLabel,
    getAcademicYearWindow,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.HWPlanner = global.HWPlanner || {};
    global.HWPlanner.Dates = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
