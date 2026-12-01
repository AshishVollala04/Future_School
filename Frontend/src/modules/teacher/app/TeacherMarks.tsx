/**
 * My Teaching -> Marks entry. Only sheets for my assigned class + subject appear.
 * Grid: type a number or "AB" (or just "a") for absent. Enter moves down. 0 means attended and scored zero.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, FileEdit } from 'lucide-react';
import { useScope } from '../../../hooks/useScope';
import { useQuery } from '../../../hooks/useQuery';
import { marksService, SheetView } from '../../../services/marksService';
import { EmptyState, ErrorState, LoadingBlock, Panel, Pill } from '../../../components/common/States';
import { ErrorBox, PrimaryButton } from '../../auth/authUi';
import { MarkValue, MarksSheet, SheetStatus } from '../../../types/domain';

export const STATUS_TONE: Record<SheetStatus, 'neutral' | 'warning' | 'info' | 'danger' | 'success'> = {
  NOT_STARTED: 'neutral',
  DRAFT: 'warning',
  SUBMITTED: 'info',
  RETURNED: 'danger',
  ACCEPTED: 'success'
};

export const TeacherMarks: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const sheetId = params.get('sheet');
  return sheetId ? <SheetEditor sheetId={sheetId} onBack={() => setParams({})} /> : <SheetList onOpen={id => setParams({ sheet: id })} />;
};

/** Shortcut to Result corrections: handy inside Marks pages too. */
export const CorrectionsLink: React.FC = () => {
  const { t } = useTranslation();
  return (
    <Link
      to="/teacher/corrections"
      className="min-h-10 px-3.5 rounded-xl border border-blue-200 bg-white text-blue-800 text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-blue-50 shrink-0"
    >
      <FileEdit className="w-4 h-4" /> {t('teacher.nav.corrections')}
    </Link>
  );
};

const SheetList: React.FC<{ onOpen: (id: string) => void }> = ({ onOpen }) => {
  const { t } = useTranslation();
  const scope = useScope();
  const q = useQuery(() => marksService.listMySheets(scope), [scope.schoolId, scope.userId]);
  if (q.status === 'loading') return <LoadingBlock />;
  if (q.status === 'error') return <ErrorState message={q.error} onRetry={q.reload} />;
  return (
    <div className="space-y-4 max-w-3xl xl:max-w-6xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-blue-800">{t('teacher.nav.teaching')}</p>
          <h1 className="text-xl font-bold">{t('teacher.marks.title')}</h1>
          <p className="text-sm text-slate-600">{t('teacher.marks.subtitle')}</p>
        </div>
        <CorrectionsLink />
      </div>
      {q.data.length === 0 ? (
        <EmptyState title={t('teacher.marks.noSheets')} />
      ) : (
        <ul className="space-y-2">
          {q.data.map(s => (
            <li key={s.sheet.id}>
              <button onClick={() => onOpen(s.sheet.id)} className="w-full text-left">
                <Panel className={`p-3.5 flex items-center gap-3 ${s.sheet.status === 'RETURNED' ? 'border-rose-300' : ''}`}>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold">
                      {s.assessment.name} · {s.sheet.subject} · {t('teacher.today.classLabel', { label: `${s.classSection.grade}-${s.classSection.section}` })}
                    </span>
                    <span className="block text-sm text-slate-500">
                      {t('teacher.marks.sheetMeta', { entered: s.entered, total: s.total })}
                      {s.sheet.status === 'RETURNED' && s.sheet.returnReason ? t('teacher.marks.returnedSuffix', { reason: s.sheet.returnReason }) : ''}
                    </span>
                  </span>
                  <Pill tone={STATUS_TONE[s.sheet.status]}>{t(`teacher.marks.status.${s.sheet.status}`)}</Pill>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </Panel>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const toText = (v: MarkValue | null) => (v === null ? '' : String(v));
function parse(text: string): MarkValue | null | 'INVALID' {
  const trimmed = text.trim().toUpperCase();
  if (trimmed === '') return null;
  if (trimmed === 'A' || trimmed === 'AB') return 'AB';
  if (/^\d{1,3}$/.test(trimmed)) return Number(trimmed);
  return 'INVALID';
}
const isInvalidCell = (parsed: MarkValue | null | 'INVALID', max: number) =>
  parsed === 'INVALID' || (typeof parsed === 'number' && parsed > max);

/** Read-only or editable grid, shared with the Class Teacher review screen. */
export const SheetGrid: React.FC<{ view: SheetView; values?: Record<string, { internal: string; external: string }>; onChange?: (id: string, col: 'internal' | 'external', v: string) => void }> = ({ view, values, onChange }) => {
  const { t } = useTranslation();
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const { assessment: a } = view;
  const cols: ('internal' | 'external')[] = a.maxExternal > 0 ? ['internal', 'external'] : ['internal'];
  return (
    <Panel className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-slate-500 border-b border-slate-200">
          <tr>
            <th className="p-2.5 font-medium w-14">{t('teacher.marks.roll')}</th>
            <th className="p-2.5 font-medium">{t('teacher.marks.student')}</th>
            {cols.map(c => (
              <th key={c} className="p-2.5 font-medium text-right w-28">
                {c === 'internal' ? t('teacher.marks.internal') : t('teacher.marks.external')} /{c === 'internal' ? a.maxInternal : a.maxExternal}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {view.students.map((s, ri) => (
            <tr key={s.id}>
              <td className="p-2.5 font-mono text-slate-500">{s.rollNumber}</td>
              <td className="p-2.5">{s.name}</td>
              {cols.map((c, ci) => {
                const raw = values ? values[s.id]?.[c] ?? '' : toText(view.sheet.rows[s.id]?.[c] ?? null);
                const p = parse(raw);
                const max = c === 'internal' ? a.maxInternal : a.maxExternal;
                const bad = isInvalidCell(p, max);
                return (
                  <td key={c} className="p-1.5 text-right">
                    {onChange ? (
                      <div className="inline-flex flex-col items-end">
                        <input
                          ref={el => {
                            refs.current[ri * cols.length + ci] = el;
                          }}
                          value={raw}
                          inputMode="text"
                          aria-invalid={bad}
                          aria-label={`${s.name} ${c}`}
                          onChange={e => onChange(s.id, c, e.target.value.slice(0, 3))}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === 'ArrowDown') {
                              e.preventDefault();
                              refs.current[(ri + 1) * cols.length + ci]?.focus();
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              refs.current[(ri - 1) * cols.length + ci]?.focus();
                            }
                          }}
                          className={`w-20 min-h-11 px-2 text-right font-mono text-base rounded-lg border ${bad ? 'border-rose-500 bg-rose-50 text-rose-900' : p === 'AB' ? 'border-amber-400 bg-amber-50' : 'border-slate-300'} focus:outline-none focus:ring-2 focus:ring-blue-600/30`}
                        />
                        {bad && <span className="text-[11px] font-semibold text-rose-700 mt-0.5">0–{max} / AB</span>}
                      </div>
                    ) : (
                      <span className={`font-mono ${raw === 'AB' ? 'text-amber-700 font-semibold' : ''}`}>{raw || '—'}</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
};

const SheetEditor: React.FC<{ sheetId: string; onBack: () => void }> = ({ sheetId, onBack }) => {
  const { t } = useTranslation();
  const scope = useScope();
  const q = useQuery(() => marksService.getSheet(scope, sheetId), [scope.schoolId, sheetId], { autoRefresh: false });
  const [values, setValues] = useState<Record<string, { internal: string; external: string }>>({});
  const [busy, setBusy] = useState<'save' | 'submit' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!q.data) return;
    const v: typeof values = {};
    q.data.students.forEach(s => (v[s.id] = { internal: toText(q.data!.sheet.rows[s.id]?.internal ?? null), external: toText(q.data!.sheet.rows[s.id]?.external ?? null) }));
    setValues(v);
  }, [q.data]);

  if (q.status === 'loading') return <LoadingBlock />;
  if (q.status === 'error') return <ErrorState message={q.error} onRetry={q.reload} />;
  const view = q.data;
  const needExternal = view.assessment.maxExternal > 0;

  let invalidCount = 0;
  let validEnteredCount = 0;
  let hasAnyValue = false;
  for (const s of view.students) {
    const rawI = values[s.id]?.internal ?? '';
    const rawX = values[s.id]?.external ?? '';
    if (rawI.trim() || (needExternal && rawX.trim())) hasAnyValue = true;
    const pi = parse(rawI);
    const px = parse(rawX);
    const badI = isInvalidCell(pi, view.assessment.maxInternal);
    const badX = needExternal && isInvalidCell(px, view.assessment.maxExternal);
    if (badI) invalidCount += 1;
    if (badX) invalidCount += 1;
    if (!badI && pi !== null && (!needExternal || (!badX && px !== null))) {
      validEnteredCount += 1;
    }
  }

  const save = async (submit: boolean) => {
    setError(null);
    setDone(null);
    const rows: MarksSheet['rows'] = {};
    for (const s of view.students) {
      const i = parse(values[s.id]?.internal ?? '');
      const x = parse(values[s.id]?.external ?? '');
      if (isInvalidCell(i, view.assessment.maxInternal)) {
        return setError(t('teacher.marks.invalidCell', { roll: s.rollNumber, max: view.assessment.maxInternal, field: t('teacher.marks.internal') }));
      }
      if (needExternal && isInvalidCell(x, view.assessment.maxExternal)) {
        return setError(t('teacher.marks.invalidCell', { roll: s.rollNumber, max: view.assessment.maxExternal, field: t('teacher.marks.external') }));
      }
      rows[s.id] = { internal: i as MarkValue | null, external: needExternal ? (x as MarkValue | null) : null };
    }
    setBusy(submit ? 'submit' : 'save');
    const r = await marksService.saveSheet(scope, sheetId, rows, submit);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setDone(submit ? t('teacher.marks.submittedToCt') : t('teacher.marks.savedDraft'));
    q.reload();
  };

  const canSaveDraft = !busy && invalidCount === 0 && (hasAnyValue || view.sheet.status !== 'NOT_STARTED');
  const canSubmit = !busy && invalidCount === 0 && validEnteredCount === view.students.length;

  return (
    <div className="space-y-4 max-w-3xl xl:max-w-6xl">
      <button onClick={onBack} className="min-h-11 flex items-center gap-1 text-sm font-semibold text-blue-800">
        <ChevronLeft className="w-4 h-4" /> {t('teacher.marks.backToSheets')}
      </button>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">
            {view.assessment.name} · {view.sheet.subject} · {t('teacher.today.classLabel', { label: `${view.classSection.grade}-${view.classSection.section}` })}
          </h1>
          <p className="text-sm text-slate-600">{t('teacher.marks.gridHelp')}</p>
        </div>
        <Pill tone={STATUS_TONE[view.sheet.status]}>{t(`teacher.marks.status.${view.sheet.status}`)}</Pill>
      </div>
      {view.sheet.status === 'RETURNED' && view.sheet.returnReason && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-900">{t('teacher.marks.returnedBanner', { reason: view.sheet.returnReason })}</div>
      )}
      <SheetGrid
        view={view}
        values={view.canEdit ? values : undefined}
        onChange={view.canEdit ? (id, c, v) => { setError(null); setValues(p => ({ ...p, [id]: { ...p[id], [c]: v } })); } : undefined}
      />
      {view.canEdit ? (
        <div className="space-y-2">
          <p className="text-sm text-slate-600">{t('teacher.marks.sheetMeta', { entered: validEnteredCount, total: view.students.length })}</p>
          {invalidCount > 0 && (
            <p role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 font-medium">
              {t('teacher.marks.invalidCount', { count: invalidCount })}
            </p>
          )}
          {invalidCount === 0 && validEnteredCount < view.students.length && (
            <p className="text-xs text-slate-500">
              {t('teacher.marks.completeToSubmit', { total: view.students.length, remaining: view.students.length - validEnteredCount })}
            </p>
          )}
          <ErrorBox message={error} />
          {done && <p role="status" className="text-sm text-emerald-800">{done}</p>}
          <div className="grid sm:grid-cols-2 gap-2">
            <button onClick={() => save(false)} disabled={!canSaveDraft} className="min-h-12 rounded-xl border border-slate-300 bg-white font-semibold disabled:opacity-50">
              {t('teacher.marks.saveDraft')}
            </button>
            <PrimaryButton onClick={() => save(true)} loading={busy === 'submit'} disabled={!canSubmit}>
              {t('teacher.marks.submitToCt')}
            </PrimaryButton>
          </div>
        </div>
      ) : (
        <p className="text-sm text-slate-600">
          {view.sheet.status === 'SUBMITTED' ? t('teacher.marks.waitingCt') : view.sheet.status === 'ACCEPTED' ? t('teacher.marks.acceptedHint') : t('teacher.marks.readOnly')}
        </p>
      )}
    </div>
  );
};
