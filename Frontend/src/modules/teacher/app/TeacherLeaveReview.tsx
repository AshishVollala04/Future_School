/** Class Teacher: review student leave for my class. Approval does not change attendance by itself. */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../../context/AuthContext';
import { useScope } from '../../../hooks/useScope';
import { useQuery } from '../../../hooks/useQuery';
import { academicsService } from '../../../services/academicsService';
import { leaveService } from '../../../services/leaveService';
import { EmptyState, ErrorState, LoadingBlock, Panel, Pill } from '../../../components/common/States';
import { ErrorBox, inputClass } from '../../auth/authUi';
import { formatDate, formatDateTime } from '../../../utils/date';

export const TeacherLeaveReview: React.FC = () => {
  const { t, i18n } = useTranslation();
  const scope = useScope();
  const { currentUser } = useAuth();
  const a = useQuery(() => academicsService.getTeacherAssignments(scope), [scope.schoolId, scope.userId]);
  const ct = a.data?.classTeacherOf ?? null;
  const q = useQuery(() => leaveService.listForClass(scope, ct!.id), [scope.schoolId, ct?.id], { enabled: Boolean(ct) });
  const [filter, setFilter] = useState<'PENDING' | 'ALL'>('PENDING');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (a.status === 'loading') return <LoadingBlock />;
  if (!ct) return <EmptyState title={t('teacher.leave.onlyCt')} />;

  const decide = async (id: string, d: 'APPROVED' | 'REJECTED') => {
    if (d === 'REJECTED' && (notes[id] ?? '').trim().length < 5) {
      return setError(t('teacher.leave.rejectMin'));
    }
    setBusy(id);
    setError(null);
    const r = await leaveService.decide(scope, id, d, notes[id], currentUser?.name);
    setBusy(null);
    if (!r.ok) setError(r.error);
    q.reload();
  };

  const all = q.data ?? [];
  const items = filter === 'ALL' ? all : all.filter(l => l.status === 'PENDING');

  return (
    <div className="space-y-4 max-w-3xl xl:max-w-6xl">
      <div>
        <p className="text-sm font-semibold text-blue-800">{t('teacher.nav.ctBadge')}</p>
        <h1 className="text-xl font-bold">{t('teacher.leave.title', { grade: ct.grade, section: ct.section })}</h1>
        <p className="text-sm text-slate-600">{t('teacher.leave.subtitle')}</p>
      </div>
      {all.length > 0 && (
        <div className="inline-grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70">
          {(['PENDING', 'ALL'] as const).map(f => (
            <button key={f} type="button" onClick={() => setFilter(f)} className={`min-h-10 px-4 rounded-lg text-sm font-semibold ${filter === f ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600'}`}>
              {f === 'PENDING' ? t('teacher.leave.filterPending') : t('teacher.leave.filterAll')}
            </button>
          ))}
        </div>
      )}
      <ErrorBox message={error} />
      {q.status === 'loading' ? (
        <LoadingBlock />
      ) : q.status === 'error' ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : all.length === 0 ? (
        <EmptyState title={t('teacher.leave.none')} />
      ) : items.length === 0 ? (
        <EmptyState title={t('teacher.leave.noneWaiting')} />
      ) : (
        <ul className="space-y-2.5">
          {items.map(l => (
            <li key={l.id}>
              <Panel className="p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{l.rollNumber}. {l.studentName}</p>
                    <p className="text-sm text-slate-600">
                      {formatDate(l.fromDate, i18n.language)}{l.toDate !== l.fromDate ? ` – ${formatDate(l.toDate, i18n.language)}` : ''} · {t(`teacher.leave.kind.${l.kind}`, { defaultValue: l.kind })}
                    </p>
                  </div>
                  <Pill tone={l.status === 'APPROVED' ? 'success' : l.status === 'REJECTED' ? 'danger' : 'warning'}>{t(`teacher.leave.status.${l.status}`)}</Pill>
                </div>
                <p className="text-sm">{l.reason}</p>
                <p className="text-xs text-slate-500">{t('teacher.leave.requestedAt', { at: formatDateTime(l.requestedAt, i18n.language) })}</p>
                {l.status === 'PENDING' ? (
                  <>
                    <input value={notes[l.id] ?? ''} onChange={e => setNotes(n => ({ ...n, [l.id]: e.target.value.slice(0, 200) }))} placeholder={t('teacher.leave.notePlaceholder')} className={`${inputClass} py-2`} />
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={() => decide(l.id, 'REJECTED')} disabled={busy === l.id} className="min-h-11 rounded-xl border border-rose-300 text-rose-800 font-semibold disabled:opacity-50">{t('teacher.leave.reject')}</button>
                      <button onClick={() => decide(l.id, 'APPROVED')} disabled={busy === l.id} className="min-h-11 rounded-xl bg-blue-700 text-white font-semibold disabled:opacity-50">{t('teacher.leave.approve')}</button>
                    </div>
                  </>
                ) : (
                  l.decision && <p className="text-xs text-slate-500">{l.decision.byName || t('teacher.leave.ctFallback')} · {formatDateTime(l.decision.at, i18n.language)}{l.decision.note ? ` · ${l.decision.note}` : ''}</p>
                )}
              </Panel>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
