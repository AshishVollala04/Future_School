/** Teacher's own leave: apply and track the Principal's decision. */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../../context/AuthContext';
import { useScope } from '../../../hooks/useScope';
import { useQuery } from '../../../hooks/useQuery';
import { staffService } from '../../../services/staffService';
import { EmptyState, ErrorState, LoadingBlock, Panel, Pill, Section } from '../../../components/common/States';
import { ErrorBox, PrimaryButton, inputClass } from '../../auth/authUi';
import { TeacherLeave } from '../../../types/domain';
import { addDaysISO, formatDate } from '../../../utils/date';

export const TeacherMyLeave: React.FC = () => {
  const { t, i18n } = useTranslation();
  const scope = useScope();
  const { currentUser } = useAuth();
  const q = useQuery(() => staffService.myLeaves(scope), [scope.schoolId, scope.userId]);
  const [from, setFrom] = useState(addDaysISO(1));
  const [to, setTo] = useState(addDaysISO(1));
  const [kind, setKind] = useState<TeacherLeave['kind']>('CASUAL');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const invalidDates = Boolean(from && to && to < from);
  const canSubmit = Boolean(from && to && !invalidDates && reason.trim().length >= 5 && !busy);

  const apply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalidDates) return setError(t('teacher.myLeave.dateError'));
    setBusy(true);
    setError(null);
    const r = await staffService.applyLeave(scope, { fromDate: from, toDate: to, kind, reason }, currentUser?.name ?? '');
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setReason('');
    q.reload();
  };

  return (
    <div className="space-y-5 max-w-2xl xl:max-w-6xl">
      <h1 className="text-xl font-bold">{t('teacher.myLeave.title')}</h1>
      <form onSubmit={apply}>
        <Panel className="p-4 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="block text-sm font-semibold mb-1">{t('teacher.myLeave.from')}</span>
              <input type="date" value={from} onChange={e => { setFrom(e.target.value); setError(null); }} className={`${inputClass} py-2`} />
            </label>
            <label className="block">
              <span className="block text-sm font-semibold mb-1">{t('teacher.myLeave.to')}</span>
              <input type="date" value={to} min={from} onChange={e => { setTo(e.target.value); setError(null); }} className={`${inputClass} py-2 ${invalidDates ? 'border-rose-500' : ''}`} />
            </label>
          </div>
          {invalidDates && <p role="alert" className="text-xs font-medium text-rose-700">{t('teacher.myLeave.dateError')}</p>}
          <label className="block">
            <span className="block text-sm font-semibold mb-1">{t('teacher.myLeave.type')}</span>
            <select value={kind} onChange={e => setKind(e.target.value as TeacherLeave['kind'])} className={inputClass}>
              <option value="CASUAL">{t('teacher.myLeave.kind.CASUAL')}</option>
              <option value="SICK">{t('teacher.myLeave.kind.SICK')}</option>
              <option value="TRAINING">{t('teacher.myLeave.kind.TRAINING')}</option>
              <option value="OTHER">{t('teacher.myLeave.kind.OTHER')}</option>
            </select>
          </label>
          <label className="block">
            <span className="block text-sm font-semibold mb-1">{t('teacher.myLeave.reason')}</span>
            <textarea value={reason} onChange={e => setReason(e.target.value.slice(0, 500))} rows={2} placeholder={t('teacher.myLeave.reasonPlaceholder')} className={inputClass} />
          </label>
          <ErrorBox message={error} />
          <PrimaryButton type="submit" loading={busy} disabled={!canSubmit}>{t('teacher.myLeave.submit')}</PrimaryButton>
        </Panel>
      </form>
      <Section title={t('teacher.myLeave.requestsTitle')}>
        {q.status === 'loading' ? <LoadingBlock lines={1} /> : q.status === 'error' ? <ErrorState message={q.error} onRetry={q.reload} /> : q.data.length === 0 ? <EmptyState title={t('teacher.myLeave.none')} /> : (
          <ul className="space-y-2">
            {q.data.map(l => (
              <li key={l.id}>
                <Panel className="p-3.5 flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{formatDate(l.fromDate, i18n.language)}{l.toDate !== l.fromDate ? ` – ${formatDate(l.toDate, i18n.language)}` : ''}</p>
                    <p className="text-sm text-slate-600">{t(`teacher.myLeave.kind.${l.kind}`, { defaultValue: l.kind })} · {l.reason}</p>
                    {l.decision?.note && <p className="text-sm">{t('teacher.myLeave.principalNote', { note: l.decision.note })}</p>}
                  </div>
                  <Pill tone={l.status === 'APPROVED' ? 'success' : l.status === 'REJECTED' ? 'danger' : 'warning'}>{t(`teacher.myLeave.status.${l.status}`)}</Pill>
                </Panel>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
};
