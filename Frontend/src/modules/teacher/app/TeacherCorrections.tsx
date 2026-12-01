/**
 * Published-result corrections from the teacher side.
 *  My Teaching: raise a correction for MY subject on a published result.
 *  My Class Teacher Responsibility: verify corrections for my class, and republish after Principal approval.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useScope } from '../../../hooks/useScope';
import { useQuery } from '../../../hooks/useQuery';
import { academicsService } from '../../../services/academicsService';
import { correctionService, CorrectableRow } from '../../../services/correctionService';
import { EmptyState, ErrorState, LoadingBlock, Panel, Pill, Section } from '../../../components/common/States';
import { ErrorBox, PrimaryButton, LinkButton, inputClass } from '../../auth/authUi';
import { MarkValue } from '../../../types/domain';

export const TeacherCorrections: React.FC = () => {
  const { t } = useTranslation();
  const scope = useScope();
  const a = useQuery(() => academicsService.getTeacherAssignments(scope), [scope.schoolId, scope.userId]);
  const rows = useQuery(() => correctionService.listCorrectable(scope), [scope.schoolId, scope.userId]);
  const ct = a.data?.classTeacherOf ?? null;
  const mine = useQuery(
    () => correctionService.listForClassTeacher(scope, ct!.id),
    [scope.schoolId, ct?.id],
    { enabled: Boolean(ct) }
  );
  const [filter, setFilter] = useState<'WAITING' | 'ALL'>('WAITING');
  const [target, setTarget] = useState<CorrectableRow | null>(null);
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const reloadAll = () => {
    rows.reload();
    if (ct) mine.reload();
  };

  const raise = async () => {
    if (!target) return;
    setError(null);
    const trimmed = value.trim().toUpperCase();
    const to: MarkValue = trimmed === 'A' || trimmed === 'AB' ? 'AB' : Number(trimmed);
    const validNum = typeof to === 'number' && Number.isInteger(to) && to >= 0 && to <= target.maxInternal;
    if (to !== 'AB' && !validNum) {
      return setError(t('teacher.corrections.valueError', { max: target.maxInternal }));
    }
    setBusy('raise');
    const r = await correctionService.raise(scope, { resultId: target.resultId, subject: target.subject, field: 'internal', to, reason });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setDone(t('teacher.corrections.raisedMsg'));
    setTarget(null);
    setValue('');
    setReason('');
    reloadAll();
  };

  const act = async (id: string, fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) => {
    setError(null);
    setDone(null);
    setBusy(id);
    const r = await fn();
    setBusy(null);
    if (!r.ok) setError(r.error ?? t('common.retry'));
    else setDone(msg);
    reloadAll();
  };

  if (a.status === 'loading') return <LoadingBlock />;

  const ctItems = mine.data ?? [];
  const ctVisible = filter === 'ALL' ? ctItems : ctItems.filter(c => c.status === 'RAISED' || c.status === 'APPROVED');

  return (
    <div className="space-y-6 max-w-3xl xl:max-w-6xl">
      <div>
        <h1 className="text-xl font-bold">{t('teacher.corrections.title')}</h1>
        <p className="text-sm text-slate-600">{t('teacher.corrections.subtitle')}</p>
      </div>
      <ErrorBox message={error} />
      {done && <p role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">{done}</p>}

      {ct && (
        <Section title={t('teacher.corrections.classSectionTitle', { grade: ct.grade, section: ct.section })}>
          {ctItems.length > 0 && (
            <div className="inline-grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70">
              {(['WAITING', 'ALL'] as const).map(f => (
                <button key={f} type="button" onClick={() => setFilter(f)} className={`min-h-10 px-4 rounded-lg text-sm font-semibold ${filter === f ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600'}`}>
                  {f === 'WAITING' ? t('teacher.corrections.filterWaiting') : t('teacher.corrections.filterAll')}
                </button>
              ))}
            </div>
          )}
          {mine.status === 'loading' ? (
            <LoadingBlock lines={1} />
          ) : mine.status === 'error' ? (
            <ErrorState message={mine.error} onRetry={mine.reload} />
          ) : ctItems.length === 0 ? (
            <EmptyState title={t('teacher.corrections.noClassCorrections')} />
          ) : ctVisible.length === 0 ? (
            <EmptyState title={t('teacher.corrections.noneInFilter')} />
          ) : (
            <ul className="space-y-2">
              {ctVisible.map(c => (
                <li key={c.id}>
                  <Panel className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold">{c.rollNumber}. {c.studentName} · {c.examName} {c.subject}</p>
                      <Pill tone={c.status === 'APPROVED' ? 'warning' : c.status === 'REPUBLISHED' ? 'success' : c.status === 'REJECTED' ? 'danger' : 'info'}>{t(`teacher.corrections.status.${c.status}`)}</Pill>
                    </div>
                    <p><span className="font-mono line-through text-slate-500">{String(c.from)}</span> → <span className="font-mono font-bold">{String(c.to)}</span></p>
                    <p className="text-sm text-slate-600">{c.reason}</p>
                    {c.status === 'RAISED' && (
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input value={notes[c.id] ?? ''} onChange={e => setNotes(n => ({ ...n, [c.id]: e.target.value.slice(0, 200) }))} placeholder={t('teacher.corrections.notePlaceholder')} className={`${inputClass} py-2 flex-1`} />
                        <button
                          onClick={() => {
                            if ((notes[c.id] ?? '').trim().length < 5) return setError(t('teacher.leave.rejectMin'));
                            return act(c.id, () => correctionService.verify(scope, c.id, 'REJECT', notes[c.id] ?? ''), t('teacher.corrections.rejectedMsg'));
                          }}
                          disabled={busy === c.id}
                          className="min-h-11 px-4 rounded-xl border border-rose-300 text-rose-800 font-semibold disabled:opacity-50"
                        >
                          {t('teacher.corrections.reject')}
                        </button>
                        <button
                          onClick={() => act(c.id, () => correctionService.verify(scope, c.id, 'VERIFY', notes[c.id] ?? ''), t('teacher.corrections.verifiedMsg'))}
                          disabled={busy === c.id}
                          className="min-h-11 px-4 rounded-xl bg-blue-700 text-white font-semibold disabled:opacity-50"
                        >
                          {t('teacher.corrections.verify')}
                        </button>
                      </div>
                    )}
                    {c.status === 'APPROVED' && (
                      <PrimaryButton loading={busy === c.id} onClick={() => act(c.id, () => correctionService.republish(scope, c.id), t('teacher.corrections.republishedMsg'))}>
                        {t('teacher.corrections.republish')}
                      </PrimaryButton>
                    )}
                  </Panel>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      <Section title={t('teacher.corrections.raiseTitle')}>
        {rows.status === 'loading' ? (
          <LoadingBlock />
        ) : rows.status === 'error' ? (
          <ErrorState message={rows.error} onRetry={rows.reload} />
        ) : rows.data.length === 0 ? (
          <EmptyState title={t('teacher.corrections.noPublishedResults')} />
        ) : (
          <Panel className="divide-y divide-slate-100">
            {rows.data.map(r => (
              <div key={r.resultId + r.subject} className="p-3 flex items-center gap-3">
                <span className="flex-1 min-w-0">
                  <span className="block font-medium truncate">{r.rollNumber}. {r.studentName}</span>
                  <span className="block text-sm text-slate-500">{t('teacher.corrections.versionSub', { exam: r.examName, version: r.version, subject: r.subject })}</span>
                </span>
                <span className="font-mono">{String(r.internal)}/{r.maxInternal}</span>
                {r.openCorrection ? (
                  <Pill tone="info">{t(`teacher.corrections.status.${r.openCorrection}`)}</Pill>
                ) : (
                  <button onClick={() => { setTarget(r); setDone(null); setError(null); }} className="min-h-10 px-3 rounded-lg border border-slate-300 text-sm font-semibold">{t('teacher.corrections.correctBtn')}</button>
                )}
              </div>
            ))}
          </Panel>
        )}
      </Section>

      {target && (
        <Panel className="p-4 space-y-3 border-blue-600">
          <p className="font-semibold">{t('teacher.corrections.formTitle', { student: target.studentName, exam: target.examName, subject: target.subject, value: String(target.internal), max: target.maxInternal })}</p>
          <label className="block">
            <span className="block text-sm font-semibold text-slate-700 mb-1">{t('teacher.corrections.valueLabel')}</span>
            <input value={value} onChange={e => setValue(e.target.value.slice(0, 3))} className={`${inputClass} max-w-[8rem]`} />
          </label>
          <label className="block">
            <span className="block text-sm font-semibold text-slate-700 mb-1">{t('teacher.corrections.reasonLabel')}</span>
            <textarea value={reason} onChange={e => setReason(e.target.value.slice(0, 300))} rows={2} placeholder={t('teacher.corrections.reasonPlaceholder')} className={inputClass} />
          </label>
          <div className="flex gap-2">
            <PrimaryButton loading={busy === 'raise'} onClick={raise} disabled={!value || reason.trim().length < 10}>{t('teacher.corrections.raiseBtn')}</PrimaryButton>
          </div>
          <LinkButton onClick={() => setTarget(null)}>{t('common.cancel')}</LinkButton>
        </Panel>
      )}
    </div>
  );
};
