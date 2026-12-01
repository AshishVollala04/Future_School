/**
 * Fee reports (FINANCE):
 *   - Unpaid fees: every student who still owes, most overdue first, with class totals and the
 *     parent's mobile for follow-up calls. Downloadable as CSV.
 *   - Day book: every payment received on a day, totals by method and by who recorded it, for
 *     matching the cash drawer at closing time. Downloadable as CSV.
 * Read-only. The server re-checks the permission.
 */
import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { useScope } from '../../../hooks/useScope';
import { useQuery } from '../../../hooks/useQuery';
import { feeDeskService } from '../../../services/feeDeskService';
import { EmptyState, ErrorState, LoadingBlock, Panel, Pill, Section } from '../../../components/common/States';
import { inputClass } from '../../auth/authUi';
import { formatDate, formatINR, todayISO } from '../../../utils/date';
import { downloadCsv } from '../../../utils/csv';

const METHOD: Record<string, string> = { CASH_AT_OFFICE: 'Cash at office', UPI: 'UPI', CARD: 'Card', NETBANKING: 'Net banking' };
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

const Stat: React.FC<{ label: string; value: string; tone?: 'danger' }> = ({ label, value, tone }) => (
  <Panel className="p-4">
    <span className="block text-sm text-slate-500">{label}</span>
    <span className={`block text-xl font-bold ${tone === 'danger' ? 'text-red-700' : ''}`}>{value}</span>
  </Panel>
);

const DownloadButton: React.FC<{ onClick: () => void; disabled?: boolean }> = ({ onClick, disabled }) => (
  <button onClick={onClick} disabled={disabled} className="min-h-11 px-3 rounded-xl text-blue-700 font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
    <Download size={16} /> CSV
  </button>
);

const Dues: React.FC = () => {
  const scope = useScope();
  const q = useQuery(() => feeDeskService.getDues(scope), [scope.schoolId]);
  const [cls, setCls] = useState('');
  if (q.status === 'loading') return <LoadingBlock />;
  if (q.status === 'error') return <ErrorState message={q.error} onRetry={q.reload} />;
  const d = q.data;
  const rows = d.students.filter(r => !cls || `${r.student.grade}-${r.student.section}` === cls);

  const csv = () =>
    downloadCsv(`unpaid-fees-${d.asOf}${cls ? `-${cls}` : ''}.csv`, [
      ['Admission no', 'Student', 'Class', 'Roll', 'Parent', 'Parent mobile', 'Outstanding (INR)', 'Overdue (INR)'],
      ...rows.map(r => [r.student.admissionNo, r.student.name, `${r.student.grade}-${r.student.section}`, r.student.rollNumber, r.parentName, r.parentMobile, r.outstanding, r.overdue])
    ]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Still to collect" value={formatINR(d.totalOutstanding)} />
        <Stat label="Overdue now" value={formatINR(d.totalOverdue)} tone={d.totalOverdue > 0 ? 'danger' : undefined} />
      </div>
      <Section title="By class">
        <Panel className="divide-y divide-slate-100">
          {d.classes.length === 0 && <p className="p-3 text-sm text-slate-500">Nothing outstanding.</p>}
          {d.classes.map(c => (
            <button key={c.label} onClick={() => setCls(x => (x === c.label ? '' : c.label))} aria-pressed={cls === c.label}
              className={`w-full p-3 flex items-center gap-3 text-left min-h-11 ${cls === c.label ? 'bg-blue-50' : ''}`}>
              <span className="flex-1 font-semibold">Class {c.label}</span>
              <span className="text-sm text-slate-500">{c.students} {c.students === 1 ? 'student' : 'students'}</span>
              <span className="w-28 text-right font-semibold">{formatINR(c.outstanding)}</span>
              {c.overdue > 0 && <Pill tone="danger">{formatINR(c.overdue)} overdue</Pill>}
            </button>
          ))}
        </Panel>
      </Section>
      <Section title={`${cls ? `Class ${cls}` : 'All students'} · ${rows.length} owe fees`} action={<DownloadButton onClick={csv} disabled={rows.length === 0} />}>
        {rows.length === 0 ? (
          <EmptyState title="No unpaid fees" hint="Everyone is paid up." />
        ) : (
          <Panel className="divide-y divide-slate-100">
            {rows.map(r => (
              <div key={r.student.id} className="p-3 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold truncate">{r.student.name}</span>
                  <span className="block text-sm text-slate-500">
                    {r.student.grade}-{r.student.section} · Roll {r.student.rollNumber} · {r.student.admissionNo}
                    {r.parentMobile && <> · <a className="text-blue-700" href={`tel:${r.parentMobile}`}>{r.parentName ? `${r.parentName} ` : ''}{r.parentMobile}</a></>}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  {r.overdue > 0 && <Pill tone="danger">{formatINR(r.overdue)} overdue</Pill>}
                  <span className="font-semibold">{formatINR(r.outstanding)}</span>
                </span>
              </div>
            ))}
          </Panel>
        )}
      </Section>
    </div>
  );
};

const DayBook: React.FC = () => {
  const scope = useScope();
  const [date, setDate] = useState(todayISO());
  const q = useQuery(() => feeDeskService.getDayBook(scope, date), [scope.schoolId, date]);

  const header = (
    <label className="flex items-center gap-2 text-sm font-semibold">
      Date
      <input type="date" value={date} max={todayISO()} onChange={e => e.target.value && setDate(e.target.value)} className={`${inputClass} py-2 max-w-[12rem]`} />
    </label>
  );
  if (q.status === 'loading') return <div className="space-y-4">{header}<LoadingBlock /></div>;
  if (q.status === 'error') return <div className="space-y-4">{header}<ErrorState message={q.error} onRetry={q.reload} /></div>;
  const b = q.data;

  const csv = () =>
    downloadCsv(`day-book-${b.date}.csv`, [
      ['Receipt no', 'Time', 'Student', 'Class', 'Amount (INR)', 'Method', 'Recorded by', 'Note'],
      ...b.payments.map(p => [p.receiptNo, time(p.paidAt), p.studentName, p.classLabel, p.amount, METHOD[p.method] ?? p.method, p.recordedBy, p.note]),
      [],
      ['Total', '', '', '', b.total]
    ]);

  return (
    <div className="space-y-4">
      {header}
      <div className="grid grid-cols-2 gap-3">
        <Stat label={`Received ${b.date === todayISO() ? 'today' : `on ${formatDate(b.date)}`}`} value={formatINR(b.total)} />
        <Stat label="Receipts" value={String(b.count)} />
      </div>
      {b.count > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Section title="By method">
            <Panel className="divide-y divide-slate-100">
              {Object.entries(b.byMethod).map(([m, v]) => (
                <div key={m} className="p-3 flex justify-between"><span>{METHOD[m] ?? m}</span><span className="font-semibold">{formatINR(v)}</span></div>
              ))}
            </Panel>
          </Section>
          <Section title="By who recorded it">
            <Panel className="divide-y divide-slate-100">
              {b.byStaff.map(s => (
                <div key={s.name} className="p-3 flex justify-between gap-2"><span className="truncate">{s.name} · {s.count}</span><span className="font-semibold">{formatINR(s.total)}</span></div>
              ))}
            </Panel>
          </Section>
        </div>
      )}
      <Section title="Receipts" action={<DownloadButton onClick={csv} disabled={b.count === 0} />}>
        {b.count === 0 ? (
          <EmptyState title="No payments on this day" />
        ) : (
          <Panel className="divide-y divide-slate-100">
            {b.payments.map(p => (
              <div key={p.receiptNo} className="p-3 flex items-center gap-3">
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold truncate">{p.studentName} <span className="font-normal text-slate-500">· {p.classLabel}</span></span>
                  <span className="block text-sm text-slate-500 truncate">{time(p.paidAt)} · {p.receiptNo} · {METHOD[p.method] ?? p.method} · {p.recordedBy}</span>
                </span>
                <span className="font-semibold">{formatINR(p.amount)}</span>
              </div>
            ))}
          </Panel>
        )}
      </Section>
    </div>
  );
};

export const AdminFeeReports: React.FC = () => {
  const [tab, setTab] = useState<'dues' | 'day'>('dues');
  return (
    <div className="space-y-5 max-w-3xl xl:max-w-5xl">
      <div>
        <h1 className="text-xl font-bold">Fee reports</h1>
        <p className="text-sm text-slate-600">Who still owes, and what was collected each day.</p>
      </div>
      <div role="tablist" className="inline-flex rounded-xl bg-slate-100 p-1">
        {([['dues', 'Unpaid fees'], ['day', 'Day book']] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`min-h-11 px-4 rounded-lg font-semibold ${tab === id ? 'bg-white shadow-sm' : 'text-slate-600'}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'dues' ? <Dues /> : <DayBook />}
    </div>
  );
};
