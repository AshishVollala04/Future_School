/**
 * Parent: early-pickup passes and meetings. Real data only; nothing here is simulated in the UI.
 * A pass needs a fresh OTP; the server makes the code, which is shown once.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyRound } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useScope } from '../../../hooks/useScope';
import { useQuery } from '../../../hooks/useQuery';
import { pickupService, PickupPassView } from '../../../services/pickupService';
import { communicationService } from '../../../services/communicationService';
import { EmptyState, ErrorState, LoadingBlock, Panel, Pill, Section } from '../../../components/common/States';
import { ErrorBox, LinkButton, PrimaryButton, inputClass } from '../../auth/authUi';
import { formatDateTime } from '../../../utils/date';

const PASS_TONE: Record<PickupPassView['status'], 'success' | 'neutral' | 'danger' | 'info'> = { ACTIVE: 'success', USED: 'info', CANCELLED: 'neutral', EXPIRED: 'neutral' };

export const ParentPickupPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const scope = useScope();
  const { currentUser, promptSensitiveActionAuth } = useAuth();
  const q = useQuery(() => pickupService.getMine(scope), [scope.schoolId, scope.studentId]);
  const [form, setForm] = useState({ personName: '', relation: '', mobile: '', reason: '' });
  const [issued, setIssued] = useState<PickupPassView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const issue = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    promptSensitiveActionAuth(
      t('parent.pickup.stepUpTitle'),
      async token => {
        const r = await pickupService.issuePass(scope, form, token);
        if (!r.ok) return setError(r.error);
        setIssued(r.data);
        setForm({ personName: '', relation: '', mobile: '', reason: '' });
        q.reload();
      },
      'PICKUP_AUTHORIZATION'
    );
  };

  const cancel = async (id: string) => {
    const r = await pickupService.cancelPass(scope, id);
    if (!r.ok) setError(r.error);
    q.reload();
  };

  if (q.status === 'loading') return <LoadingBlock />;
  if (q.status === 'error') return <ErrorState message={q.error} onRetry={q.reload} />;
  const guardians = q.data.guardians.length ? q.data.guardians : [{ name: currentUser?.name ?? t('parent.pickup.youFallback'), mobileMasked: '', you: true }];
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [k]: e.target.value.slice(0, k === 'reason' ? 300 : 128) }));
  const lang = i18n.language;

  return (
    <div className="space-y-5">
      <h1 className="text-lg font-bold">{t('parent.more.pickup')}</h1>
      <Section title={t('parent.pickup.guardiansTitle')}>
        <Panel className="divide-y divide-slate-100">
          {guardians.map(g => (
            <div key={g.name} className="p-3 flex items-center justify-between gap-2">
              <span className="font-medium">{g.name}{g.you ? t('parent.pickup.youSuffix') : ''}</span>
              <span className="text-sm text-slate-500">{g.mobileMasked}</span>
            </div>
          ))}
        </Panel>
        <p className="text-xs text-slate-500 mt-1">{t('parent.pickup.guardiansHint')}</p>
      </Section>

      {issued?.code && (
        <Panel className="p-4 space-y-2 border-blue-600">
          <p className="font-semibold flex items-center gap-2"><KeyRound className="w-5 h-5 text-blue-700" /> {t('parent.pickup.passFor', { name: issued.personName })}</p>
          <p className="font-mono text-2xl font-bold tracking-widest text-blue-800">{issued.code}</p>
          <p className="text-sm text-slate-600">
            {t('parent.pickup.passShareNote', {
              name: issued.personName,
              until: formatDateTime(new Date(issued.validUntil).toISOString(), lang)
            })}
          </p>
          <LinkButton onClick={() => setIssued(null)}>{t('parent.pickup.done')}</LinkButton>
        </Panel>
      )}

      <form onSubmit={issue}>
        <Panel className="p-4 space-y-3">
          <p className="font-semibold">{t('parent.pickup.formTitle')}</p>
          <div className="grid sm:grid-cols-2 gap-2">
            <label className="block"><span className="block text-sm font-semibold mb-1">{t('parent.pickup.fullName')}</span><input value={form.personName} onChange={set('personName')} className={inputClass} /></label>
            <label className="block"><span className="block text-sm font-semibold mb-1">{t('parent.pickup.relation')}</span><input value={form.relation} onChange={set('relation')} placeholder={t('parent.pickup.relationPlaceholder')} className={inputClass} /></label>
          </div>
          <label className="block"><span className="block text-sm font-semibold mb-1">{t('parent.pickup.mobile')}</span><input inputMode="numeric" value={form.mobile} onChange={set('mobile')} className={inputClass} /></label>
          <label className="block"><span className="block text-sm font-semibold mb-1">{t('parent.pickup.reason')}</span><input value={form.reason} onChange={set('reason')} className={inputClass} /></label>
          <p className="text-xs text-slate-500">{t('parent.pickup.stepUpHint')}</p>
          <ErrorBox message={error} />
          <PrimaryButton type="submit" disabled={form.personName.trim().length < 3 || form.relation.trim().length < 3 || form.mobile.replace(/\D/g, '').length < 10 || form.reason.trim().length < 5}>
            {t('parent.pickup.submitBtn')}
          </PrimaryButton>
        </Panel>
      </form>

      <Section title={t('parent.pickup.passesTitle')}>
        {q.data.passes.length === 0 ? <EmptyState title={t('parent.pickup.none')} /> : (
          <ul className="space-y-2">
            {q.data.passes.map(p => (
              <li key={p.id}>
                <Panel className="p-3.5 flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{p.personName} · {p.relation}</p>
                    <p className="text-sm text-slate-600">{p.mobileMasked} · {p.reason}</p>
                    <p className="text-xs text-slate-500">
                      {t('parent.pickup.validUntil', { until: formatDateTime(new Date(p.validUntil).toISOString(), lang) })}
                      {p.usedAt ? ` · ${t('parent.pickup.usedAt', { at: formatDateTime(p.usedAt, lang) })}` : ''}
                    </p>
                  </div>
                  <div className="text-right space-y-1">
                    <Pill tone={PASS_TONE[p.status]}>{t(`parent.pickup.status_${p.status}`)}</Pill>
                    {p.status === 'ACTIVE' && <LinkButton onClick={() => cancel(p.id)}>{t('parent.pickup.cancelBtn')}</LinkButton>}
                  </div>
                </Panel>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
};

const MEETING_TONE: Record<string, 'success' | 'warning' | 'neutral' | 'danger'> = {
  CONFIRMED: 'success', REQUESTED: 'warning', RESCHEDULE_PROPOSED: 'warning', COMPLETED: 'neutral', CANCELLED: 'neutral', REJECTED: 'danger'
};

export const ParentMeetingsPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const scope = useScope();
  const q = useQuery(() => communicationService.getMeetings(scope), [scope.schoolId, scope.studentId]);
  if (q.status === 'loading') return <LoadingBlock />;
  if (q.status === 'error') return <ErrorState message={q.error} onRetry={q.reload} />;
  return (
    <div className="space-y-5">
      <h1 className="text-lg font-bold">{t('parent.more.meetings')}</h1>
      {q.data.length === 0 ? <EmptyState title={t('parent.meetings.none')} hint={t('parent.meetings.noneHint')} /> : (
        <ul className="space-y-2">
          {q.data.map(m => (
            <li key={m.id}>
              <Panel className="p-3.5 flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{m.purpose}</p>
                  <p className="text-sm text-slate-600">{m.teacherName} · {formatDateTime(m.at, i18n.language)}</p>
                  {m.parentSummary && <p className="text-sm mt-1">{m.parentSummary}</p>}
                </div>
                <Pill tone={MEETING_TONE[m.status] ?? 'neutral'}>{t(`parent.meetings.status_${m.status}`)}</Pill>
              </Panel>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
