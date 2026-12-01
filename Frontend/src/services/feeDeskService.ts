/**
 * FeeDeskService: the school office (Admin with FINANCE permission).
 *  - Look up a student's fee account.
 *  - Record a CASH payment received at the counter (allocated oldest-due first).
 *
 * Concessions, refunds and waivers are NOT done here: they go through governance
 * (Admin drafts -> Principal approves -> Admin executes).
 * Recording a payment never releases a hall ticket; the Class Teacher still releases it.
 * No card, UPI PIN, bank password or OTP is ever collected or stored.
 */
import type { Scope } from '../hooks/useScope';
import { Result } from '../types/session';
import { FeeSummary, Payment, Refund, StudentRecord } from '../types/domain';
import { getDb, saveDb } from '../mock/db';
import { allocate, computeFeeLines, summarise } from './feeService';
import { AccessDenied, guarded, RuleError } from './mock/guard';
import { requireAdmin } from './mock/permissions';
import { auditService } from './auditService';
import { USE_BACKEND } from '../app/backendConfig';
import { todayISO } from '../utils/date';
import { ApiFeeDeskService } from './api/governanceApiServices';

export interface StudentFeeRow {
  student: Pick<StudentRecord, 'id' | 'name' | 'grade' | 'section' | 'rollNumber' | 'admissionNo'>;
  outstanding: number;
  overdue: number;
}

export interface StudentFeeAccount {
  student: StudentFeeRow['student'];
  summary: FeeSummary;
  payments: Payment[];
  refunds: Refund[];
}

export interface FeePaymentAlert {
  id: string;
  action: string;
  studentId: string;
  details: string;
  at: string;
}

/** Unpaid fees: every student who still owes, most overdue first. */
export interface FeeDuesReport {
  asOf: string;
  studentsWithDues: number;
  totalOutstanding: number;
  totalOverdue: number;
  classes: { label: string; students: number; outstanding: number; overdue: number }[];
  students: (StudentFeeRow & { parentName?: string; parentMobile?: string })[];
}

/** Day book: every payment received on one day, with totals. */
export interface FeeDayBook {
  date: string;
  count: number;
  total: number;
  byMethod: Record<string, number>;
  byStaff: { name: string; count: number; total: number }[];
  payments: { receiptNo: string; paidAt: string; studentId: string; studentName: string; classLabel: string; amount: number; method: string; recordedBy: string; note?: string }[];
}

export interface FeeDeskService {
  search(scope: Scope, query: string): Promise<Result<StudentFeeRow[]>>;
  getAccount(scope: Scope, studentId: string): Promise<Result<StudentFeeAccount>>;
  recordCashPayment(scope: Scope, studentId: string, amount: number, note: string): Promise<Result<Payment>>;
  getPaymentAlerts?(scope: Scope): Promise<Result<FeePaymentAlert[]>>;
  getDues(scope: Scope): Promise<Result<FeeDuesReport>>;
  getDayBook(scope: Scope, date?: string): Promise<Result<FeeDayBook>>;
}

const pick = (s: StudentRecord): StudentFeeRow['student'] => ({ id: s.id, name: s.name, grade: s.grade, section: s.section, rollNumber: s.rollNumber, admissionNo: s.admissionNo });

class MockFeeDeskService implements FeeDeskService {
  search(scope: Scope, query: string) {
    return guarded(() => {
      requireAdmin(scope, 'FINANCE');
      const db = getDb(scope.schoolId);
      const q = query.trim().toLowerCase();
      return db.students
        .filter(s => !q || s.name.toLowerCase().includes(q) || s.admissionNo.toLowerCase().includes(q) || `${s.grade}-${s.section}`.toLowerCase() === q)
        .map(s => {
          const lines = computeFeeLines(db, s.id);
          return {
            student: pick(s),
            outstanding: lines.reduce((a, l) => a + l.outstanding, 0),
            overdue: lines.filter(l => l.overdue).reduce((a, l) => a + l.outstanding, 0)
          };
        })
        .sort((a, b) => b.student.grade - a.student.grade || a.student.section.localeCompare(b.student.section) || a.student.rollNumber.localeCompare(b.student.rollNumber));
    });
  }

  getAccount(scope: Scope, studentId: string) {
    return guarded(() => {
      requireAdmin(scope, 'FINANCE');
      const db = getDb(scope.schoolId);
      const s = db.students.find(x => x.id === studentId);
      if (!s) throw new AccessDenied('Student not found in this school.');
      const payments = db.payments.filter(p => p.studentId === s.id).sort((a, b) => b.paidAt.localeCompare(a.paidAt));
      const ids = new Set(payments.map(p => p.id));
      return { student: pick(s), summary: summarise(db, s.id), payments, refunds: db.refunds.filter(r => ids.has(r.paymentId)) };
    });
  }

  getDues(scope: Scope) {
    return guarded(() => {
      requireAdmin(scope, 'FINANCE');
      const db = getDb(scope.schoolId);
      const rows = db.students
        .map(s => {
          const lines = computeFeeLines(db, s.id);
          return {
            student: pick(s),
            outstanding: lines.reduce((a, l) => a + l.outstanding, 0),
            overdue: lines.filter(l => l.overdue).reduce((a, l) => a + l.outstanding, 0)
          };
        })
        .filter(r => r.outstanding > 0)
        .sort((a, b) => b.overdue - a.overdue || b.outstanding - a.outstanding);
      const byClass = new Map<string, { grade: number; label: string; students: number; outstanding: number; overdue: number }>();
      rows.forEach(r => {
        const label = `${r.student.grade}-${r.student.section}`;
        const c = byClass.get(label) ?? { grade: r.student.grade, label, students: 0, outstanding: 0, overdue: 0 };
        c.students += 1;
        c.outstanding += r.outstanding;
        c.overdue += r.overdue;
        byClass.set(label, c);
      });
      return {
        asOf: todayISO(),
        studentsWithDues: rows.length,
        totalOutstanding: rows.reduce((a, r) => a + r.outstanding, 0),
        totalOverdue: rows.reduce((a, r) => a + r.overdue, 0),
        classes: [...byClass.values()].sort((a, b) => a.grade - b.grade || a.label.localeCompare(b.label)).map(({ grade: _g, ...c }) => c),
        students: rows
      };
    });
  }

  getDayBook(scope: Scope, date?: string) {
    return guarded(() => {
      requireAdmin(scope, 'FINANCE');
      const today = todayISO();
      const day = (date ?? '').trim() || today;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new RuleError('Choose a date.', 'BAD_DATE');
      if (day > today) throw new RuleError('That date is in the future.', 'BAD_DATE');
      const db = getDb(scope.schoolId);
      const name = (s: string) => db.students.find(x => x.id === s);
      const payments = db.payments
        .filter(p => todayISO(new Date(p.paidAt)) === day)
        .sort((a, b) => a.paidAt.localeCompare(b.paidAt))
        .map(p => {
          const s = name(p.studentId);
          return {
            receiptNo: p.receiptNo, paidAt: p.paidAt, studentId: p.studentId, studentName: s?.name ?? p.studentId,
            classLabel: s ? `${s.grade}-${s.section}` : '', amount: p.amount, method: p.method,
            recordedBy: p.recordedByStaffId ? (p.recordedByStaffId === scope.userId ? 'You' : p.recordedByStaffId) : 'Parent (online)', note: p.providerRef
          };
        });
      const byMethod: Record<string, number> = {};
      const byStaff = new Map<string, { name: string; count: number; total: number }>();
      payments.forEach(p => {
        byMethod[p.method] = (byMethod[p.method] ?? 0) + p.amount;
        const st = byStaff.get(p.recordedBy) ?? { name: p.recordedBy, count: 0, total: 0 };
        st.count += 1;
        st.total += p.amount;
        byStaff.set(p.recordedBy, st);
      });
      return { date: day, count: payments.length, total: payments.reduce((a, p) => a + p.amount, 0), byMethod, byStaff: [...byStaff.values()], payments };
    });
  }

  recordCashPayment(scope: Scope, studentId: string, amount: number, note: string) {
    return guarded(() => {
      requireAdmin(scope, 'FINANCE');
      const db = getDb(scope.schoolId);
      const s = db.students.find(x => x.id === studentId);
      if (!s) throw new AccessDenied('Student not found in this school.');
      const amt = Math.floor(amount);
      if (!Number.isFinite(amt) || amt <= 0) throw new RuleError('Enter the amount received.', 'BAD_AMOUNT');
      const lines = computeFeeLines(db, s.id);
      const outstanding = lines.reduce((a, l) => a + l.outstanding, 0);
      if (outstanding <= 0) throw new RuleError('Nothing is outstanding for this student.', 'NOTHING_DUE');
      if (amt > outstanding) throw new RuleError('Amount is more than the outstanding balance. Do not collect extra.', 'BAD_AMOUNT');
      const payment: Payment = {
        id: `PAY-${scope.schoolId}-${Date.now().toString(36)}`,
        schoolId: scope.schoolId,
        studentId: s.id,
        amount: amt,
        method: 'CASH_AT_OFFICE',
        providerRef: `office-cash${note.trim() ? ` · ${note.trim().slice(0, 80)}` : ''}`,
        paidAt: new Date().toISOString(),
        recordedByStaffId: scope.userId,
        receiptNo: `${scope.schoolId}/2026-27/${db.payments.length + 1001}`,
        allocations: allocate(lines, amt),
        isMock: true
      };
      db.payments.push(payment);
      saveDb(db);
      auditService.record({
        schoolId: scope.schoolId, action: 'FEE_CASH_RECORDED', actorId: scope.userId, actorRole: scope.role, targetId: s.id,
        details: `Prototype / mock: cash ₹${amt} recorded at office, receipt ${payment.receiptNo}.`
      });
      return payment;
    });
  }
}

export const feeDeskService: FeeDeskService = USE_BACKEND ? new ApiFeeDeskService() : new MockFeeDeskService();
