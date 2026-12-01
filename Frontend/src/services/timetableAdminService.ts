/**
 * Timetable editor (Admin with ACADEMIC_OPS).
 *  - Bell times are school-wide: every class uses the same periods.
 *  - A period is one of the class's subjects; its teacher is that subject's teacher
 *    (set on Students & onboarding), so a timetable never names someone outside the class.
 *  - A teacher can never be in two classes in the same period: the whole save is refused.
 * Teachers' "my periods", parents' timetable and substitution all read these timetables.
 * Production: the backend re-checks every rule (/api/office/timetable).
 */
import type { Scope } from '../hooks/useScope';
import { Result } from '../types/session';
import { ClassSection, TimetableSlot } from '../types/domain';
import { getDb, saveDb } from '../mock/db';
import { SchoolDb } from '../mock/db/seed';
import { AccessDenied, guarded, RuleError } from './mock/guard';
import { requireAdmin } from './mock/permissions';
import { auditService } from './auditService';
import { USE_BACKEND } from '../app/backendConfig';
import { api } from './api/http';

export interface BellPeriod {
  period: number;
  start: string;
  end: string;
}

export interface TimetableOverview {
  bell: BellPeriod[];
  classes: { id: string; label: string; classTeacherName?: string; filled: number; total: number }[];
}

export interface TimetableCell {
  day: number; // 1 = Monday .. 6 = Saturday
  period: number;
  subject: string;
  teacherId?: string;
  teacherName?: string;
  room?: string;
}

export interface ClassTimetable {
  classId: string;
  label: string;
  bell: BellPeriod[];
  subjects: { subject: string; staffId: string; name: string }[];
  cells: TimetableCell[];
  /** When this class's teachers are teaching another class. */
  busy: { day: number; period: number; staffId: string; classLabel: string }[];
}

export interface TimetableAdminService {
  overview(scope: Scope): Promise<Result<TimetableOverview>>;
  getClass(scope: Scope, classId: string): Promise<Result<ClassTimetable>>;
  saveClass(scope: Scope, classId: string, cells: { day: number; period: number; subject: string }[]): Promise<Result<ClassTimetable>>;
  saveBell(scope: Scope, periods: { start: string; end: string }[]): Promise<Result<TimetableOverview>>;
}

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DEFAULT_BELL = [['09:00', '09:45'], ['09:45', '10:30'], ['10:45', '11:30'], ['11:30', '12:15'], ['13:00', '13:45'], ['13:45', '14:30']];
const MAX_PERIODS = 10;
const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const label = (cs: ClassSection) => `${cs.grade}-${cs.section}`;
const teacherOf = (cs: ClassSection, subject: string) => cs.subjectTeachers.find(t => t.subject.toLowerCase() === subject.toLowerCase());

function bellOf(db: SchoolDb): BellPeriod[] {
  if (db.bell?.length) return db.bell.map((b, i) => ({ period: i + 1, ...b }));
  const byPeriod = new Map<number, BellPeriod>();
  Object.values(db.timetables).flat().forEach(s => {
    if (!byPeriod.has(s.period)) byPeriod.set(s.period, { period: s.period, start: s.start, end: s.end });
  });
  if (byPeriod.size === 0) return DEFAULT_BELL.map(([start, end], i) => ({ period: i + 1, start, end }));
  const last = Math.max(...byPeriod.keys());
  return Array.from({ length: last }, (_, i) => byPeriod.get(i + 1) ?? { period: i + 1, start: '', end: '' });
}

function classOrThrow(db: SchoolDb, classId: string): ClassSection {
  const cs = db.classSections.find(c => c.id === classId);
  if (!cs) throw new AccessDenied('Class not found in this school.');
  return cs;
}

function overviewOf(db: SchoolDb): TimetableOverview {
  const bell = bellOf(db);
  return {
    bell,
    classes: [...db.classSections]
      .sort((a, b) => a.grade - b.grade || a.section.localeCompare(b.section))
      .map(cs => ({ id: cs.id, label: label(cs), classTeacherName: cs.classTeacherName, filled: (db.timetables[cs.id] ?? []).length, total: bell.length * 6 }))
  };
}

function classView(db: SchoolDb, cs: ClassSection): ClassTimetable {
  const busy: ClassTimetable['busy'] = [];
  db.classSections.filter(o => o.id !== cs.id).forEach(o => {
    (db.timetables[o.id] ?? []).forEach(s => {
      const t = teacherOf(o, s.subject);
      if (t) busy.push({ day: s.day, period: s.period, staffId: t.staffId, classLabel: label(o) });
    });
  });
  const order = (a: { day: number; period: number }, b: { day: number; period: number }) => a.day - b.day || a.period - b.period;
  return {
    classId: cs.id,
    label: label(cs),
    bell: bellOf(db),
    subjects: cs.subjectTeachers.map(t => ({ subject: t.subject, staffId: t.staffId, name: t.name })),
    cells: (db.timetables[cs.id] ?? []).map(s => ({ day: s.day, period: s.period, subject: s.subject, teacherId: teacherOf(cs, s.subject)?.staffId, teacherName: s.teacherName })).sort(order),
    busy: busy.sort(order)
  };
}

class MockTimetableAdminService implements TimetableAdminService {
  overview(scope: Scope) {
    return guarded(() => {
      requireAdmin(scope, 'ACADEMIC_OPS');
      return overviewOf(getDb(scope.schoolId));
    });
  }

  getClass(scope: Scope, classId: string) {
    return guarded(() => {
      requireAdmin(scope, 'ACADEMIC_OPS');
      const db = getDb(scope.schoolId);
      return classView(db, classOrThrow(db, classId));
    });
  }

  saveClass(scope: Scope, classId: string, cells: { day: number; period: number; subject: string }[]) {
    return guarded(() => {
      requireAdmin(scope, 'ACADEMIC_OPS');
      const db = getDb(scope.schoolId);
      const cs = classOrThrow(db, classId);
      const bell = bellOf(db);
      const wanted = new Map<string, { day: number; period: number; subject: string }>();
      for (const c of cells) {
        if (!(c.day >= 1 && c.day <= 6)) throw new RuleError('Periods run Monday to Saturday.', 'BAD_DAY');
        if (!(c.period >= 1 && c.period <= bell.length)) throw new RuleError(`Period ${c.period} is not in the bell times.`, 'BAD_PERIOD');
        const subject = c.subject?.trim();
        if (!subject) continue;
        if (!teacherOf(cs, subject)) throw new RuleError(`${subject} has no subject teacher in Class ${label(cs)}. Assign one on Students & onboarding first.`, 'BAD_SUBJECT');
        const k = `${c.day}-${c.period}`;
        if (wanted.has(k)) throw new RuleError(`${DAY_NAMES[c.day - 1]} period ${c.period} is listed twice.`, 'DUPLICATE');
        wanted.set(k, { day: c.day, period: c.period, subject });
      }
      const elsewhere = new Map<string, string>();
      classView(db, cs).busy.forEach(b => elsewhere.set(`${b.staffId}|${b.day}|${b.period}`, b.classLabel));
      const clashes: string[] = [];
      wanted.forEach(c => {
        const t = teacherOf(cs, c.subject)!;
        const other = elsewhere.get(`${t.staffId}|${c.day}|${c.period}`);
        if (other) clashes.push(`${t.name} already teaches Class ${other} on ${DAY_NAMES[c.day - 1]} period ${c.period}.`);
      });
      if (clashes.length) throw new RuleError(clashes.slice(0, 3).join(' ') + (clashes.length > 3 ? ` (+${clashes.length - 3} more)` : ''), 'CLASH');

      const before = (db.timetables[cs.id] ?? []).length;
      db.timetables[cs.id] = [...wanted.values()]
        .sort((a, b) => a.day - b.day || a.period - b.period)
        .map(c => {
          const t = teacherOf(cs, c.subject)!;
          return { day: c.day as TimetableSlot['day'], period: c.period, start: bell[c.period - 1].start, end: bell[c.period - 1].end, subject: t.subject, teacherName: t.name };
        });
      saveDb(db);
      const cleared = Math.max(0, before - wanted.size);
      auditService.record({
        schoolId: scope.schoolId, action: 'TIMETABLE_UPDATED', actorId: scope.userId, actorRole: scope.role, targetId: cs.id,
        details: `Class ${label(cs)}: ${wanted.size} periods a week${cleared ? `, ${cleared} cleared` : ''}.`
      });
      return classView(db, cs);
    });
  }

  saveBell(scope: Scope, periods: { start: string; end: string }[]) {
    return guarded(() => {
      requireAdmin(scope, 'ACADEMIC_OPS');
      const db = getDb(scope.schoolId);
      const clean: { start: string; end: string }[] = [];
      let prevEnd: string | null = null;
      for (const row of periods) {
        const n = clean.length + 1;
        const start = row?.start?.trim() ?? '';
        const end = row?.end?.trim() ?? '';
        if (!isTime(start) || !isTime(end)) throw new RuleError(`Period ${n}: enter times as HH:MM (24-hour), e.g. 09:00.`, 'BAD_TIME');
        if (start >= end) throw new RuleError(`Period ${n} must end after it starts.`, 'BAD_TIME');
        if (prevEnd && start < prevEnd) throw new RuleError(`Period ${n} starts before period ${n - 1} ends.`, 'OVERLAP');
        prevEnd = end;
        clean.push({ start, end });
      }
      if (clean.length === 0 || clean.length > MAX_PERIODS) throw new RuleError(`A school day has 1 to ${MAX_PERIODS} periods.`, 'BAD_COUNT');
      for (const cs of db.classSections) {
        const used = (db.timetables[cs.id] ?? []).find(s => s.period > clean.length);
        if (used) throw new RuleError(`Class ${label(cs)} still has a lesson in period ${used.period}. Clear periods after ${clean.length} in every class first.`, 'PERIODS_IN_USE');
      }
      Object.values(db.timetables).forEach(slots => slots.forEach(s => {
        s.start = clean[s.period - 1].start;
        s.end = clean[s.period - 1].end;
      }));
      db.bell = clean;
      saveDb(db);
      auditService.record({
        schoolId: scope.schoolId, action: 'BELL_TIMES_UPDATED', actorId: scope.userId, actorRole: scope.role, targetId: scope.schoolId,
        details: `${clean.length} periods, ${clean[0].start} to ${clean[clean.length - 1].end}.`
      });
      return overviewOf(db);
    });
  }
}

class ApiTimetableAdminService implements TimetableAdminService {
  overview = (_s: Scope) => api.get<TimetableOverview>('/api/office/timetable');
  getClass = (_s: Scope, classId: string) => api.get<ClassTimetable>(`/api/office/timetable/class/${encodeURIComponent(classId)}`);
  saveClass = (_s: Scope, classId: string, cells: { day: number; period: number; subject: string }[]) =>
    api.put<ClassTimetable>(`/api/office/timetable/class/${encodeURIComponent(classId)}`, { cells });
  saveBell = (_s: Scope, periods: { start: string; end: string }[]) => api.put<TimetableOverview>('/api/office/timetable/bell', { periods });
}

export const timetableAdminService: TimetableAdminService = USE_BACKEND ? new ApiTimetableAdminService() : new MockTimetableAdminService();
