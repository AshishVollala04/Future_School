/**
 * Timetable editor (ACADEMIC_OPS): school-wide bell times and each class's week.
 * A period is one of the class's subjects; its teacher comes from Students & onboarding.
 * Teachers busy in another class at that time are shown and cannot be picked; the server
 * re-checks every clash and refuses the whole save if one slips through.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Plus, Trash2 } from 'lucide-react';
import { useScope } from '../../../hooks/useScope';
import { useQuery } from '../../../hooks/useQuery';
import { ClassTimetable, DAY_NAMES, timetableAdminService } from '../../../services/timetableAdminService';
import { ErrorState, LoadingBlock, Panel, Pill, Section } from '../../../components/common/States';
import { ErrorBox, inputClass } from '../../auth/authUi';

type Grid = Record<string, string>; // "day-period" -> subject ('' = free)
const k = (day: number, period: number) => `${day}-${period}`;
const gridOf = (t: ClassTimetable): Grid => Object.fromEntries(t.cells.map(c => [k(c.day, c.period), c.subject]));

const BellEditor: React.FC<{ bell: { start: string; end: string }[]; onSaved: () => void }> = ({ bell, onSaved }) => {
  const scope = useScope();
  const [rows, setRows] = useState(bell);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => setRows(bell), [bell]);
  const dirty = JSON.stringify(rows) !== JSON.stringify(bell);

  const save = async () => {
    setBusy(true);
    setError(null);
    setDone(false);
    const r = await timetableAdminService.saveBell(scope, rows);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setDone(true);
    onSaved();
  };

  return (
    <Panel className="p-4 space-y-3">
      <p className="text-sm text-slate-600">The same periods for every class. Changing a time updates every class's timetable, the teachers' day and the parents' view.</p>
      <ErrorBox message={error} />
      {done && !dirty && <p className="text-sm text-emerald-700">Bell times saved.</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        {rows.map((r, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-8 text-sm font-semibold text-slate-500">P{i + 1}</span>
            <input type="time" aria-label={`Period ${i + 1} starts`} value={r.start} onChange={e => setRows(rs => rs.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} className={`${inputClass} py-2 flex-1`} />
            <span className="text-slate-400">–</span>
            <input type="time" aria-label={`Period ${i + 1} ends`} value={r.end} onChange={e => setRows(rs => rs.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} className={`${inputClass} py-2 flex-1`} />
            {i === rows.length - 1 && rows.length > 1 && (
              <button aria-label="Remove last period" onClick={() => setRows(rs => rs.slice(0, -1))} className="min-h-11 min-w-11 grid place-items-center rounded-xl text-slate-500 hover:bg-slate-100">
                <Trash2 size={18} />
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {rows.length < 10 && (
          <button onClick={() => setRows(rs => [...rs, { start: rs[rs.length - 1]?.end ?? '09:00', end: '' }])} className="min-h-11 px-4 rounded-xl border border-slate-200 font-semibold inline-flex items-center gap-2">
            <Plus size={16} /> Add period
          </button>
        )}
        <button onClick={save} disabled={!dirty || busy} className="min-h-11 px-4 rounded-xl bg-blue-700 text-white font-semibold disabled:opacity-50">
          {busy ? 'Saving…' : 'Save bell times'}
        </button>
        {dirty && <button onClick={() => setRows(bell)} className="min-h-11 px-4 rounded-xl text-slate-600 font-semibold">Discard</button>}
      </div>
    </Panel>
  );
};

const ClassWeek: React.FC<{ classId: string; onSaved: () => void }> = ({ classId, onSaved }) => {
  const scope = useScope();
  const q = useQuery(() => timetableAdminService.getClass(scope, classId), [scope.schoolId, classId]);
  const [grid, setGrid] = useState<Grid>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const saved = useMemo(() => (q.data ? gridOf(q.data) : {}), [q.data]);
  useEffect(() => {
    setGrid(saved);
    setError(null);
  }, [saved]);

  if (q.status === 'loading') return <LoadingBlock />;
  if (q.status === 'error') return <ErrorState message={q.error} onRetry={q.reload} />;
  const t = q.data;

  const busyAt = new Map<string, string>(); // "staffId|day|period" -> other class
  t.busy.forEach(b => busyAt.set(`${b.staffId}|${b.day}|${b.period}`, b.classLabel));
  const teacher = (subject: string) => t.subjects.find(s => s.subject === subject);
  const dirty = JSON.stringify(Object.entries(grid).filter(([, v]) => v).sort()) !== JSON.stringify(Object.entries(saved).filter(([, v]) => v).sort());
  const filled = Object.values(grid).filter(Boolean).length;

  const save = async () => {
    setBusy(true);
    setError(null);
    setDone(false);
    const cells = Object.entries(grid).filter(([, subject]) => subject).map(([key, subject]) => {
      const [day, period] = key.split('-').map(Number);
      return { day, period, subject };
    });
    const r = await timetableAdminService.saveClass(scope, classId, cells);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setDone(true);
    q.reload();
    onSaved();
  };

  if (t.subjects.length === 0) {
    return <Panel className="p-4 text-sm text-slate-600">Class {t.label} has no subject teachers yet. Assign them on Students &amp; onboarding first.</Panel>;
  }

  return (
    <div className="space-y-3">
      <ErrorBox message={error} />
      {done && !dirty && <p className="text-sm text-emerald-700">Timetable for Class {t.label} saved. Teachers and parents see it now.</p>}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="min-w-[760px] w-full text-sm">
          <thead>
            <tr className="bg-slate-50 text-left">
              <th className="p-2 w-24 font-semibold text-slate-500">Period</th>
              {DAY_NAMES.map(d => <th key={d} className="p-2 font-semibold">{d}</th>)}
            </tr>
          </thead>
          <tbody>
            {t.bell.map(b => (
              <tr key={b.period} className="border-t border-slate-100 align-top">
                <td className="p-2 text-slate-500">
                  <span className="block font-semibold text-slate-700">P{b.period}</span>
                  <span className="text-xs">{b.start}–{b.end}</span>
                </td>
                {DAY_NAMES.map((d, i) => {
                  const day = i + 1;
                  const value = grid[k(day, b.period)] ?? '';
                  const who = value ? teacher(value) : undefined;
                  const clash = who ? busyAt.get(`${who.staffId}|${day}|${b.period}`) : undefined;
                  return (
                    <td key={d} className="p-1.5">
                      <select
                        aria-label={`${d} period ${b.period}`}
                        value={value}
                        onChange={e => setGrid(g => ({ ...g, [k(day, b.period)]: e.target.value }))}
                        className={`w-full rounded-lg border px-2 py-2 bg-white ${clash ? 'border-red-400' : value ? 'border-slate-200' : 'border-dashed border-slate-200 text-slate-400'}`}
                      >
                        <option value="">Free</option>
                        {t.subjects.map(s => {
                          const other = busyAt.get(`${s.staffId}|${day}|${b.period}`);
                          return (
                            <option key={s.subject} value={s.subject} disabled={!!other && s.subject !== value}>
                              {s.subject}{other ? ` (in ${other})` : ''}
                            </option>
                          );
                        })}
                      </select>
                      {who && <span className={`block mt-0.5 text-xs truncate ${clash ? 'text-red-600' : 'text-slate-500'}`}>{clash ? `${who.name} is in ${clash}` : who.name}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={save} disabled={!dirty || busy} className="min-h-11 px-4 rounded-xl bg-blue-700 text-white font-semibold disabled:opacity-50">
          {busy ? 'Saving…' : `Save Class ${t.label}`}
        </button>
        {dirty && <button onClick={() => setGrid(saved)} className="min-h-11 px-4 rounded-xl text-slate-600 font-semibold">Discard changes</button>}
        <span className="text-sm text-slate-500">{filled} of {t.bell.length * 6} periods set</span>
      </div>
    </div>
  );
};

export const AdminTimetable: React.FC = () => {
  const scope = useScope();
  const q = useQuery(() => timetableAdminService.overview(scope), [scope.schoolId]);
  const [classId, setClassId] = useState<string | null>(null);
  const [showBell, setShowBell] = useState(false);

  if (q.status === 'loading') return <LoadingBlock />;
  if (q.status === 'error') return <ErrorState message={q.error} onRetry={q.reload} />;
  const o = q.data;
  const current = classId ?? o.classes[0]?.id ?? null;
  const bell = o.bell.map(b => ({ start: b.start, end: b.end }));

  return (
    <div className="space-y-5 max-w-3xl xl:max-w-6xl">
      <div>
        <h1 className="text-xl font-bold">Timetable</h1>
        <p className="text-sm text-slate-600">Set each class's week. A teacher can't be in two classes in the same period.</p>
      </div>

      <Section
        title={`Bell times · ${o.bell.length} periods${o.bell.length ? `, ${o.bell[0].start}–${o.bell[o.bell.length - 1].end}` : ''}`}
        action={
          <button onClick={() => setShowBell(s => !s)} className="min-h-11 px-3 rounded-xl text-blue-700 font-semibold inline-flex items-center gap-1.5">
            <Clock size={16} /> {showBell ? 'Close' : 'Edit'}
          </button>
        }
      >
        {showBell && <BellEditor bell={bell} onSaved={q.reload} />}
      </Section>

      <Section title="Classes">
        <div className="flex flex-wrap gap-2">
          {o.classes.map(c => (
            <button
              key={c.id}
              onClick={() => setClassId(c.id)}
              aria-pressed={c.id === current}
              className={`min-h-11 px-4 rounded-xl border font-semibold inline-flex items-center gap-2 ${c.id === current ? 'bg-blue-700 border-blue-700 text-white' : 'bg-white border-slate-200'}`}
            >
              {c.label}
              {c.filled === 0 ? <Pill tone="warning">empty</Pill> : <span className={`text-xs ${c.id === current ? 'text-blue-100' : 'text-slate-500'}`}>{c.filled}/{c.total}</span>}
            </button>
          ))}
        </div>
      </Section>

      {current && <ClassWeek key={current} classId={current} onSaved={q.reload} />}
    </div>
  );
};
