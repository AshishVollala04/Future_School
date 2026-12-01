/**
 * WhatsApp alerts: what went (or would go) to parents, the school's on/off settings, and
 * fee reminders (FINANCE). The server re-checks every permission.
 * Honest status: with no WhatsApp account connected nothing is delivered, and the page says so.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BellRing, CheckCircle2, MessageCircle, Send, TriangleAlert } from 'lucide-react';
import { useScope } from '../../../hooks/useScope';
import { useQuery } from '../../../hooks/useQuery';
import { adminService } from '../../../services/adminService';
import { alertService, AlertStatus, FeeRun } from '../../../services/alertService';
import { EmptyState, ErrorState, LoadingBlock, Panel, Pill, Section } from '../../../components/common/States';
import { ErrorBox } from '../../auth/authUi';
import { formatDateTime } from '../../../utils/date';

const STATUS_TONE: Record<AlertStatus, 'neutral' | 'warning' | 'info' | 'danger' | 'success'> = {
  QUEUED: 'info',
  SENT: 'success',
  FAILED: 'danger',
  LOGGED: 'warning',
  CANCELLED: 'neutral',
  SKIPPED: 'neutral'
};

const Toggle: React.FC<{ on: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string; hint: string }> = ({ on, disabled, onChange, label, hint }) => (
  <label className={`flex items-start justify-between gap-4 p-3.5 ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
    <span>
      <span className="block font-semibold">{label}</span>
      <span className="block text-sm text-slate-600">{hint}</span>
    </span>
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`shrink-0 mt-0.5 w-12 h-7 rounded-full transition-colors relative ${on ? 'bg-blue-600' : 'bg-slate-300'}`}
    >
      <span className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-all ${on ? 'left-[1.375rem]' : 'left-0.5'}`} />
    </button>
  </label>
);

export const AdminAlerts: React.FC = () => {
  const { t: tr, i18n } = useTranslation();
  const scope = useScope();
  const q = useQuery(() => alertService.overview(), [scope.schoolId]);
  const access = useQuery(() => adminService.getAccess(scope), [scope.schoolId, scope.userId]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<FeeRun | null>(null);
  const [filter, setFilter] = useState<'ALL' | 'ABSENT' | 'FEE_DUE'>('ALL');

  const isAdmin = scope.role === 'ADMIN';
  const finance = access.status === 'ready' && access.data.permissions.includes('FINANCE');

  const change = async (s: { absenceAlerts?: boolean; feeReminders?: boolean }) => {
    setError(null);
    const r = await alertService.updateSettings(s);
    if (!r.ok) setError(r.error);
    q.reload();
  };

  const remind = async () => {
    setError(null);
    setBusy(true);
    const r = await alertService.sendFeeReminders();
    setBusy(false);
    if (r.ok) setRun(r.data);
    else setError(r.error);
    q.reload();
  };

  if (q.status === 'loading') return <LoadingBlock />;
  if (q.status === 'error') return <ErrorState message={q.error} onRetry={q.reload} />;
  const o = q.data;
  const shown = o.recent.filter(a => filter === 'ALL' || a.kind === filter);
  const counts = o.today;

  return (
    <div className="space-y-6 max-w-4xl xl:max-w-6xl">
      <div>
        <h1 className="text-xl font-bold flex items-center gap-2"><MessageCircle className="w-5 h-5 text-emerald-600" /> {tr('alerts.title')}</h1>
        <p className="text-sm text-slate-600">{tr('alerts.subtitle')}</p>
      </div>

      {o.connected ? (
        <Panel className="p-4 flex items-start gap-3 border-emerald-200 bg-emerald-50">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
          <p className="text-sm text-emerald-900"><b>{tr('alerts.connectedTitle')}</b> {tr('alerts.connectedBody')}</p>
        </Panel>
      ) : (
        <Panel className="p-4 flex items-start gap-3 border-amber-200 bg-amber-50">
          <TriangleAlert className="w-5 h-5 text-amber-700 mt-0.5 shrink-0" />
          <p className="text-sm text-amber-900">
            <b>{tr('alerts.notConnectedTitle')}</b> {tr('alerts.notConnectedBody')}
          </p>
        </Panel>
      )}

      <ErrorBox message={error} />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { k: tr('alerts.statSent'), v: counts.SENT ?? 0 },
          { k: tr('alerts.statWaiting'), v: counts.QUEUED ?? 0 },
          { k: o.connected ? tr('alerts.statFailed') : tr('alerts.statRecorded'), v: o.connected ? (counts.FAILED ?? 0) : (counts.LOGGED ?? 0) },
          { k: tr('alerts.statNotSent'), v: (counts.SKIPPED ?? 0) + (counts.CANCELLED ?? 0) }
        ].map(x => (
          <Panel key={x.k} className="p-4">
            <p className="text-2xl font-extrabold tabular-nums">{x.v}</p>
            <p className="text-xs text-slate-500">{x.k}</p>
          </Panel>
        ))}
      </div>

      <Section title={tr('alerts.settingsTitle')}>
        <Panel className="divide-y divide-slate-100">
          <Toggle
            label={tr('alerts.absenceLabel')}
            hint={tr('alerts.absenceHint', { minutes: o.holdMinutes })}
            on={o.absenceAlerts}
            disabled={!isAdmin}
            onChange={v => change({ absenceAlerts: v })}
          />
          <Toggle
            label={tr('alerts.feeLabel')}
            hint={tr('alerts.feeHint')}
            on={o.feeReminders}
            disabled={!isAdmin}
            onChange={v => change({ feeReminders: v })}
          />
        </Panel>
        {!isAdmin && <p className="mt-2 text-xs text-slate-500">{tr('alerts.adminOnly')}</p>}
      </Section>

      {finance && (
        <Section title={tr('alerts.feeTitle')}>
          <Panel className="p-4 space-y-3">
            <p className="text-sm text-slate-600">{tr('alerts.feeSendDesc')}</p>
            <button
              type="button"
              onClick={remind}
              disabled={busy || !o.feeReminders}
              className="min-h-11 px-4 rounded-xl bg-blue-700 text-white font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Send className="w-4 h-4" /> {busy ? tr('alerts.sending') : tr('alerts.sendOverdueBtn')}
            </button>
            {run && (
              <p className="text-sm">
                {tr('alerts.runSummary', { queued: run.queued, skipped: run.skipped, alreadyToday: run.alreadyToday })}
                {run.note && <span className="block text-amber-800 mt-1">{run.note}</span>}
              </p>
            )}
          </Panel>
        </Section>
      )}

      <Section
        title={tr('alerts.recentTitle')}
        action={
          <div className="flex gap-1 text-sm">
            {(['ALL', 'ABSENT', 'FEE_DUE'] as const).map(f => (
              <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-lg font-medium ${filter === f ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
                {f === 'ALL' ? tr('alerts.filterAll') : tr(`alerts.kind.${f}`)}
              </button>
            ))}
          </div>
        }
      >
        {shown.length === 0 ? (
          <EmptyState title={tr('alerts.noneTitle')} hint={tr('alerts.noneHint')} icon={<BellRing className="w-6 h-6" />} />
        ) : (
          <ul className="space-y-2">
            {shown.map(a => (
              <li key={a.id}>
                <Panel className="p-3.5 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold">{a.studentName} · <span className="text-slate-600 font-medium">{tr(`alerts.kind.${a.kind}`, { defaultValue: a.kind })}</span></p>
                    <Pill tone={STATUS_TONE[a.status]}>{tr(`alerts.status.${a.status}`)}</Pill>
                  </div>
                  <p className="text-sm text-slate-700 bg-emerald-50/60 border border-emerald-100 rounded-xl px-3 py-2">{a.preview}</p>
                  <p className="text-xs text-slate-500">
                    {tr('alerts.metaTo', { mobile: a.mobile, at: formatDateTime(a.createdAt, i18n.language) })}
                    {a.sentAt ? tr('alerts.metaSent', { at: formatDateTime(a.sentAt, i18n.language) }) : ''}
                  </p>
                  {a.error && <p className="text-xs text-slate-600">{a.error}</p>}
                </Panel>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
};
