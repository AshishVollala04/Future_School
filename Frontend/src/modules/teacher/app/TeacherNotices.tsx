/**
 * Teacher notices: read every school and class notice (priority + audience badges), and post a
 * Normal or Important notice to the classes you are assigned to. Parents of those classes see it
 * immediately on their notice board. Emergency notices and whole-school notices stay with the
 * Principal / Admin. The service re-checks all of this and writes an audit event.
 */
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Megaphone, Send } from 'lucide-react';
import { useScope } from '../../../hooks/useScope';
import { useQuery } from '../../../hooks/useQuery';
import { academicsService } from '../../../services/academicsService';
import { communicationService } from '../../../services/communicationService';
import { notifyStaffDataChanged } from '../../../app/staffEvents';
import { EmptyState, ErrorState, LoadingBlock, Panel, Pill, Section } from '../../../components/common/States';
import { ErrorBox, PrimaryButton, inputClass } from '../../auth/authUi';
import { ClassSection, Notice } from '../../../types/domain';
import { formatDateTime } from '../../../utils/date';

const PRIORITY_TONE: Record<Notice['priority'], 'danger' | 'warning' | 'neutral'> = {
  EMERGENCY: 'danger',
  IMPORTANT: 'warning',
  NORMAL: 'neutral'
};

const classLabel = (c: Pick<ClassSection, 'grade' | 'section'>) => `${c.grade}-${c.section}`;

export const TeacherNotices: React.FC = () => {
  const { t, i18n } = useTranslation();
  const scope = useScope();
  const mine = [scope.schoolId, scope.userId];
  const notices = useQuery(() => communicationService.getNotices(scope), mine);
  const assignments = useQuery(() => academicsService.getTeacherAssignments(scope), mine);
  const classes = useQuery(() => academicsService.listClasses(scope), [scope.schoolId]);

  // Classes this teacher may post to: Class Teacher class + every class they teach a subject in.
  const assigned = useMemo(() => {
    const map = new Map<string, ClassSection>();
    const d = assignments.data;
    if (d?.classTeacherOf) map.set(d.classTeacherOf.id, d.classTeacherOf);
    for (const item of d?.teaching ?? []) map.set(item.classSection.id, item.classSection);
    return [...map.values()].sort((x, y) => x.grade - y.grade || x.section.localeCompare(y.section));
  }, [assignments.data]);

  const labelFor = (id: string) => {
    const c = (classes.data ?? []).find(x => x.id === id) ?? assigned.find(x => x.id === id);
    return c ? t('teacher.notices.classOption', { label: classLabel(c) }) : id;
  };

  const [audience, setAudience] = useState<string[]>([]);
  const [priority, setPriority] = useState<'NORMAL' | 'IMPORTANT'>('NORMAL');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const toggleClass = (id: string) => setAudience(a => (a.includes(id) ? a.filter(x => x !== id) : [...a, id]));
  const canPost = audience.length > 0 && title.trim().length >= 3 && body.trim().length >= 5 && !busy;

  const post = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPost) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const r = await communicationService.postNotice(scope, { audience, title, body, priority });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setDone(t('teacher.notices.postedMsg', { classes: audience.map(labelFor).join(', ') }));
    setTitle('');
    setBody('');
    setPriority('NORMAL');
    setAudience([]);
    notices.reload();
    notifyStaffDataChanged();
  };

  const list = [...(notices.data ?? [])].sort((x, y) => Date.parse(y.publishedAt) - Date.parse(x.publishedAt));

  return (
    <div className="space-y-6 max-w-3xl xl:max-w-6xl">
      <div>
        <h1 className="text-xl font-bold">{t('teacher.notices.title')}</h1>
        <p className="text-sm text-slate-600">{t('teacher.notices.subtitle')}</p>
      </div>

      <Section title={t('teacher.notices.postTitle')}>
        {assignments.status === 'loading' ? (
          <LoadingBlock lines={1} />
        ) : assigned.length === 0 ? (
          <EmptyState title={t('teacher.notices.noAssigned')} />
        ) : (
          <form onSubmit={post}>
            <Panel className="p-4 space-y-3">
              <fieldset>
                <legend className="block text-sm font-semibold mb-1.5">{t('teacher.notices.sendTo')}</legend>
                <div className="flex flex-wrap gap-2">
                  {assigned.map(c => {
                    const on = audience.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleClass(c.id)}
                        className={`min-h-10 px-3.5 rounded-xl border text-sm font-semibold transition ${on ? 'bg-blue-700 border-blue-700 text-white' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'}`}
                      >
                        {t('teacher.notices.classOption', { label: classLabel(c) })}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <fieldset>
                <legend className="block text-sm font-semibold mb-1.5">{t('teacher.notices.priority')}</legend>
                <div className="inline-grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70">
                  {(['NORMAL', 'IMPORTANT'] as const).map(p => (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={priority === p}
                      onClick={() => setPriority(p)}
                      className={`min-h-10 px-4 rounded-lg text-sm font-semibold ${priority === p ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600'}`}
                    >
                      {t(`teacher.notices.priorityLabel.${p}`)}
                    </button>
                  ))}
                </div>
              </fieldset>
              <label className="block">
                <span className="block text-sm font-semibold mb-1">{t('teacher.notices.titleLabel')}</span>
                <input value={title} onChange={e => setTitle(e.target.value.slice(0, 200))} placeholder={t('teacher.notices.titlePlaceholder')} className={inputClass} />
              </label>
              <label className="block">
                <span className="block text-sm font-semibold mb-1">{t('teacher.notices.bodyLabel')}</span>
                <textarea value={body} onChange={e => setBody(e.target.value.slice(0, 2000))} rows={4} placeholder={t('teacher.notices.bodyPlaceholder')} className={inputClass} />
              </label>
              <p className="text-xs text-slate-500">{t('teacher.notices.leadershipNote')}</p>
              <ErrorBox message={error} />
              {done && <div role="status" className="p-3 rounded-xl text-sm bg-emerald-50 text-emerald-900 border border-emerald-200">{done}</div>}
              <PrimaryButton type="submit" loading={busy} disabled={!canPost}>
                <Send className="w-4 h-4" /> {t('teacher.notices.postBtn')}
              </PrimaryButton>
            </Panel>
          </form>
        )}
      </Section>

      <Section title={t('teacher.notices.allTitle')}>
        {notices.status === 'loading' ? (
          <LoadingBlock />
        ) : notices.status === 'error' ? (
          <ErrorState message={notices.error} onRetry={notices.reload} />
        ) : list.length === 0 ? (
          <EmptyState title={t('teacher.notices.none')} />
        ) : (
          <ul className="space-y-2.5">
            {list.map(n => (
              <li key={n.id}>
                <Panel className={`p-4 space-y-1.5 ${n.priority === 'EMERGENCY' ? 'border-rose-300' : n.priority === 'IMPORTANT' ? 'border-amber-300' : ''}`}>
                  <div className="flex items-start gap-2">
                    <Megaphone className="w-4 h-4 mt-1 shrink-0 text-rose-600" />
                    <p className="flex-1 font-semibold">{n.title}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Pill tone={PRIORITY_TONE[n.priority]}>{t(`teacher.notices.priorityLabel.${n.priority}`)}</Pill>
                    {n.audience === 'ALL' ? (
                      <Pill tone="info">{t('teacher.notices.wholeSchool')}</Pill>
                    ) : (
                      n.audience.map(id => <Pill key={id} tone="info">{labelFor(id)}</Pill>)
                    )}
                  </div>
                  <p className="text-sm text-slate-700 whitespace-pre-line">{n.body}</p>
                  <p className="text-xs text-slate-500">{formatDateTime(n.publishedAt, i18n.language)}</p>
                </Panel>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
};
