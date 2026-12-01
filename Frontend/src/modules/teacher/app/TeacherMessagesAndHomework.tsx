/**
 * Teacher: messages from parents (reply only to threads addressed to me) and homework
 * (post for a class + subject I teach; mark each student pending / submitted / checked).
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useScope } from '../../../hooks/useScope';
import { useQuery } from '../../../hooks/useQuery';
import { academicsService } from '../../../services/academicsService';
import { teacherCommsService } from '../../../services/teacherCommsService';
import { EmptyState, ErrorState, LoadingBlock, Panel, Pill, Section } from '../../../components/common/States';
import { ErrorBox, PrimaryButton, inputClass } from '../../auth/authUi';
import { HomeworkItem, HomeworkStatus } from '../../../types/domain';
import { addDaysISO, formatDate, formatDateTime, todayISO } from '../../../utils/date';

export const TeacherMessages: React.FC = () => {
  const { t, i18n } = useTranslation();
  const scope = useScope();
  const q = useQuery(() => teacherCommsService.inbox(scope), [scope.schoolId, scope.userId]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (q.status === 'loading') return <LoadingBlock />;
  if (q.status === 'error') return <ErrorState message={q.error} onRetry={q.reload} />;

  const send = async (id: string) => {
    setBusy(id);
    setError(null);
    const r = await teacherCommsService.reply(scope, id, drafts[id] ?? '');
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setDrafts(d => ({ ...d, [id]: '' }));
    q.reload();
  };

  return (
    <div className="space-y-4 max-w-3xl xl:max-w-6xl">
      <div>
        <h1 className="text-xl font-bold">{t('teacher.messages.title')}</h1>
        <p className="text-sm text-slate-600">{t('teacher.messages.subtitle')}</p>
      </div>
      <ErrorBox message={error} />
      {q.data.length === 0 ? <EmptyState title={t('teacher.messages.none')} /> : (
        <ul className="space-y-3">
          {q.data.map(th => (
            <li key={th.id}>
              <Panel className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{th.subject}</p>
                    <p className="text-sm text-slate-500">
                      {th.studentName ?? th.studentId}{th.classLabel ? ` (${th.classLabel})` : ''} · {t(`teacher.messages.category.${th.category}`, { defaultValue: th.category })}
                    </p>
                  </div>
                  {th.messages[th.messages.length - 1]?.from === 'PARENT' && <Pill tone="warning">{t('teacher.messages.waitingReply')}</Pill>}
                </div>
                <ul className="space-y-2">
                  {th.messages.map((m, i) => (
                    <li key={i} className={`p-2.5 rounded-xl text-sm ${m.from === 'TEACHER' ? 'bg-blue-50 ml-6' : 'bg-slate-50 mr-6'}`}>
                      <p className="text-xs text-slate-500">{m.from === 'TEACHER' ? t('teacher.messages.you') : m.author || t('teacher.messages.parentFallback')} · {formatDateTime(m.at, i18n.language)}</p>
                      <p>{m.body}</p>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea aria-label={t('teacher.messages.replyLabel')} value={drafts[th.id] ?? ''} onChange={e => setDrafts(d => ({ ...d, [th.id]: e.target.value.slice(0, 1000) }))} rows={2}
                    placeholder={t('teacher.messages.replyPlaceholder')} className={`${inputClass} flex-1`} />
                  <button onClick={() => send(th.id)} disabled={!(drafts[th.id] ?? '').trim() || busy === th.id}
                    className="min-h-11 px-4 rounded-xl bg-blue-700 text-white font-semibold disabled:opacity-50">{t('teacher.messages.send')}</button>
                </div>
              </Panel>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const STATUS_TONE: Record<HomeworkStatus, 'neutral' | 'info' | 'success'> = { PENDING: 'neutral', SUBMITTED: 'info', CHECKED: 'success' };
const NEXT: Record<HomeworkStatus, HomeworkStatus> = { PENDING: 'SUBMITTED', SUBMITTED: 'CHECKED', CHECKED: 'PENDING' };

export const TeacherHomework: React.FC = () => {
  const { t, i18n } = useTranslation();
  const scope = useScope();
  const a = useQuery(() => academicsService.getTeacherAssignments(scope), [scope.schoolId, scope.userId]);
  const q = useQuery(() => teacherCommsService.myHomework(scope), [scope.schoolId, scope.userId]);
  const [target, setTarget] = useState('');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dueOn, setDueOn] = useState(addDaysISO(2));
  const [type, setType] = useState<HomeworkItem['submissionType']>('NOTEBOOK');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (a.status === 'loading') return <LoadingBlock />;
  if (a.status === 'error') return <ErrorState message={a.error} onRetry={a.reload} />;
  const teaching = a.data.teaching;

  const post = async (e: React.FormEvent) => {
    e.preventDefault();
    const pick = teaching.find(x => `${x.classSection.id}|${x.subject}` === target);
    if (!pick) return setError(t('teacher.homework.chooseError'));
    setBusy(true);
    setError(null);
    setDone(null);
    const r = await teacherCommsService.postHomework(scope, { classSectionId: pick.classSection.id, subject: pick.subject, title, instructions, dueOn, submissionType: type });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setTitle('');
    setInstructions('');
    setDone(t('teacher.homework.postedMsg', { grade: pick.classSection.grade, section: pick.classSection.section }));
    q.reload();
  };

  const toggle = async (hwId: string, studentId: string, current: HomeworkStatus) => {
    setError(null);
    const r = await teacherCommsService.setStatus(scope, hwId, studentId, NEXT[current]);
    if (!r.ok) setError(r.error);
    q.reload();
  };

  return (
    <div className="space-y-6 max-w-3xl xl:max-w-6xl">
      <div>
        <p className="text-sm font-semibold text-blue-800">{t('teacher.nav.teaching')}</p>
        <h1 className="text-xl font-bold">{t('teacher.homework.title')}</h1>
      </div>
      {teaching.length === 0 ? <EmptyState title={t('teacher.homework.noTeaching')} /> : (
        <form onSubmit={post}>
          <Panel className="p-4 space-y-3">
            <label className="block">
              <span className="block text-sm font-semibold mb-1">{t('teacher.homework.classAndSubject')}</span>
              <select value={target} onChange={e => setTarget(e.target.value)} className={inputClass}>
                <option value="">{t('teacher.homework.choose')}</option>
                {teaching.map(x => (
                  <option key={x.classSection.id + x.subject} value={`${x.classSection.id}|${x.subject}`}>
                    {t('teacher.today.classLabel', { label: `${x.classSection.grade}-${x.classSection.section}` })} · {x.subject}
                  </option>
                ))}
              </select>
            </label>
            <label className="block"><span className="block text-sm font-semibold mb-1">{t('teacher.homework.titleLabel')}</span><input value={title} onChange={e => setTitle(e.target.value.slice(0, 200))} placeholder={t('teacher.homework.titlePlaceholder')} className={inputClass} /></label>
            <label className="block"><span className="block text-sm font-semibold mb-1">{t('teacher.homework.instructionsLabel')}</span><textarea value={instructions} onChange={e => setInstructions(e.target.value.slice(0, 1000))} rows={2} placeholder={t('teacher.homework.instructionsPlaceholder')} className={inputClass} /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="block text-sm font-semibold mb-1">{t('teacher.homework.dueLabel')}</span><input type="date" min={todayISO()} value={dueOn} onChange={e => setDueOn(e.target.value)} className={inputClass} /></label>
              <label className="block">
                <span className="block text-sm font-semibold mb-1">{t('teacher.homework.submissionLabel')}</span>
                <select value={type} onChange={e => setType(e.target.value as HomeworkItem['submissionType'])} className={inputClass}>
                  <option value="NOTEBOOK">{t('teacher.homework.subTypes.NOTEBOOK')}</option>
                  <option value="WORKSHEET">{t('teacher.homework.subTypes.WORKSHEET')}</option>
                  <option value="NONE">{t('teacher.homework.subTypes.NONE')}</option>
                </select>
              </label>
            </div>
            <ErrorBox message={error} />
            {done && <p role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">{done}</p>}
            <PrimaryButton type="submit" loading={busy} disabled={!target || title.trim().length < 3}>{t('teacher.homework.postBtn')}</PrimaryButton>
          </Panel>
        </form>
      )}
      <Section title={t('teacher.homework.listTitle')}>
        {q.status === 'loading' ? <LoadingBlock lines={2} /> : q.status === 'error' ? <ErrorState message={q.error} onRetry={q.reload} /> : q.data.length === 0 ? <EmptyState title={t('teacher.homework.none')} /> : (
          <ul className="space-y-3">
            {q.data.map((h, idx) => {
              const isOpen = expanded[h.id] ?? (idx === 0 || h.students.length <= 10);
              return (
                <li key={h.id}>
                  <Panel className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{h.title}</p>
                        <p className="text-sm text-slate-500">{t('teacher.homework.dueMeta', { cls: h.classLabel, subject: h.subject, date: formatDate(h.dueOn, i18n.language) })}</p>
                      </div>
                      <Pill tone="neutral">{t('teacher.homework.inCount', { done: h.students.filter(s => s.status !== 'PENDING').length, total: h.students.length })}</Pill>
                    </div>
                    {h.instructions && <p className="text-sm text-slate-700">{h.instructions}</p>}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">{t('teacher.homework.tapStudentHint')}</p>
                      {h.students.length > 10 && (
                        <button
                          type="button"
                          onClick={() => setExpanded(e => ({ ...e, [h.id]: !isOpen }))}
                          className="text-xs font-semibold text-blue-700 hover:underline"
                        >
                          {isOpen ? t('teacher.homework.hideStudents') : t('teacher.homework.showStudents', { count: h.students.length })}
                        </button>
                      )}
                    </div>
                    {isOpen && (
                      <div className="flex flex-wrap gap-1.5">
                        {h.students.map(s => (
                          <button key={s.id} onClick={() => toggle(h.id, s.id, s.status)} className="min-h-10 px-2.5 rounded-lg border border-slate-200 text-sm flex items-center gap-1.5 hover:bg-slate-50">
                            <span>{s.rollNumber}. {s.name}</span>
                            <Pill tone={STATUS_TONE[s.status]}>{t(`teacher.homework.status.${s.status}`)}</Pill>
                          </button>
                        ))}
                      </div>
                    )}
                  </Panel>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
};
