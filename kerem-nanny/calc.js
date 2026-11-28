// calc.js — מנוע החישוב (פונקציות טהורות, ללא תלות ב-DOM או ב-Firebase)

export const pad = (n) => String(n).padStart(2, '0');

/** "HH:MM" -> דקות מחצות. מחזיר NaN אם הפורמט שגוי. */
export function toMin(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(typeof t === 'string' ? t : '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}

/** דקות -> "HH:MM" (שעות יכולות לעלות על 24). */
export function fmtMin(min) {
  const total = Math.max(0, Math.round(min || 0));
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

export const round2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

/** דקות -> שעות עשרוניות כטקסט (210 -> "3.5"). */
export function hoursDecimal(min) {
  return String(round2((min || 0) / 60));
}

/** דקות -> "X שעות ו-Y דקות" */
export function fmtHoursText(min) {
  const total = Math.max(0, Math.round(min || 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h && m) return `${h} שעות ו-${m} דקות`;
  if (h) return `${h} שעות`;
  return `${m} דקות`;
}

export const fmtNum = (n) =>
  new Intl.NumberFormat('he-IL', { maximumFractionDigits: 2 }).format(round2(n));

export const fmtMoney = (n) => `₪${fmtNum(n)}`;

export function daysInMonth(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/** כמה ימי עבודה (לפי workDays, 0=ראשון) יש בחודש. */
export function countWorkDays(monthKey, workDays) {
  const [y, m] = monthKey.split('-').map(Number);
  let c = 0;
  for (let d = 1; d <= daysInMonth(monthKey); d++) {
    if (workDays.includes(new Date(y, m - 1, d).getDay())) c++;
  }
  return c;
}

/**
 * חישוב יום בודד.
 * - דקות בתוך חלון התקן => baseMinutes; מחוץ לחלון => rawOvertimeMinutes (מסוכם לכל היום)
 * - זמן חסד: raw <= grace => 0, אחרת כל ה-raw
 * - עיגול כלפי מעלה לכפולת interval
 */
export function calcDay(rec, s) {
  const out = {
    status: rec.status || 'present',
    presenceMin: 0,
    baseMin: 0,
    rawOvertimeMin: 0,
    overtimeMin: 0,
    hasSessions: false,
    open: false,
  };
  if (out.status !== 'present') return out;

  const stdStart = toMin(s.standardStart);
  const stdEnd = toMin(s.standardEnd);
  let raw = 0;

  for (const ss of rec.sessions || []) {
    if (!ss || !ss.checkIn) continue;
    if (!ss.checkOut) {
      out.open = true;
      continue;
    }
    const a = toMin(ss.checkIn);
    const b = toMin(ss.checkOut);
    if (!(b > a)) continue;
    const inside = Math.max(0, Math.min(b, stdEnd) - Math.max(a, stdStart));
    out.presenceMin += b - a;
    out.baseMin += inside;
    raw += b - a - inside;
    out.hasSessions = true;
  }

  out.rawOvertimeMin = raw;
  let ot = raw <= (s.graceMinutes || 0) ? 0 : raw;
  const interval = Number(s.roundingInterval) || 0;
  if (interval > 0 && ot > 0) ot = Math.ceil(ot / interval) * interval;
  out.overtimeMin = ot;
  return out;
}

/** חישוב חודשי מלא כולל פירוט כספי. records = מערך מסמכי נוכחות של החודש. */
export function calcMonth(monthKey, records, s, summary = {}) {
  const days = records
    .filter((r) => r.date && r.date.startsWith(monthKey))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((rec) => ({ rec, calc: calcDay(rec, s) }));

  const k = {
    attendanceDays: 0,
    presenceMin: 0,
    baseMin: 0,
    overtimeMin: 0,
    sickDays: 0,
    paidVacationDays: 0,
    unpaidVacationDays: 0,
    holidayDays: 0,
  };
  for (const { calc } of days) {
    if (calc.status === 'present') {
      if (calc.hasSessions) k.attendanceDays++;
      k.presenceMin += calc.presenceMin;
      k.baseMin += calc.baseMin;
      k.overtimeMin += calc.overtimeMin;
    } else if (calc.status === 'sick') k.sickDays++;
    else if (calc.status === 'paid_vacation') k.paidVacationDays++;
    else if (calc.status === 'unpaid_vacation') k.unpaidVacationDays++;
    else if (calc.status === 'holiday') k.holidayDays++;
  }
  k.absenceDays = k.sickDays + k.paidVacationDays + k.unpaidVacationDays;
  k.overtimeHours = k.overtimeMin / 60;
  k.workDaysInMonth = countWorkDays(monthKey, s.workDays || []);
  k.entitledDays =
    k.attendanceDays + k.paidVacationDays + k.holidayDays + (s.sickPaid !== false ? k.sickDays : 0);

  const rate = Number(s.baseRate) || 0;
  const otRate = Number(s.overtimeRate) || 0;
  const fixed = Number(s.fixedAddition) || 0;
  const manual = Number(summary.manualAdjustment) || 0;
  const lines = [];

  if (s.billingModel === 'hourly') {
    lines.push({
      kind: 'base',
      label: 'שכר לפי שעות נוכחות',
      detail: `${hoursDecimal(k.presenceMin)} שעות × ${fmtMoney(rate)}`,
      amount: round2((k.presenceMin / 60) * rate),
    });
  } else if (s.billingModel === 'daily') {
    lines.push({
      kind: 'base',
      label: 'שכר יומי',
      detail: `${k.entitledDays} ימים מזכים × ${fmtMoney(rate)}`,
      amount: round2(k.entitledDays * rate),
    });
    lines.push({
      kind: 'overtime',
      label: 'תוספת שעות נוספות',
      detail: `${hoursDecimal(k.overtimeMin)} שעות × ${fmtMoney(otRate)}`,
      amount: round2(k.overtimeHours * otRate),
    });
  } else {
    lines.push({ kind: 'base', label: 'שכר בסיס חודשי', detail: '', amount: round2(rate) });
    lines.push({
      kind: 'overtime',
      label: 'תוספת שעות נוספות',
      detail: `${hoursDecimal(k.overtimeMin)} שעות × ${fmtMoney(otRate)}`,
      amount: round2(k.overtimeHours * otRate),
    });
    if (k.unpaidVacationDays > 0 && k.workDaysInMonth > 0) {
      const deduction = Math.min(rate, (rate / k.workDaysInMonth) * k.unpaidVacationDays);
      lines.push({
        kind: 'deduction',
        label: 'קיזוז חופשה ללא תשלום',
        detail: `${k.unpaidVacationDays} ימים מתוך ${k.workDaysInMonth} ימי עבודה`,
        amount: -round2(deduction),
      });
    }
  }
  if (fixed !== 0) {
    lines.push({ kind: 'fixed', label: 'תוספת חודשית קבועה', detail: '', amount: round2(fixed) });
  }
  if (manual !== 0) {
    lines.push({
      kind: 'manual',
      label: 'התאמה ידנית',
      detail: summary.adjustmentNote || '',
      amount: round2(manual),
    });
  }

  const total = round2(lines.reduce((sum, l) => sum + l.amount, 0));
  return { days, kpis: k, lines, total };
}
