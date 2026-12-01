/**
 * My Class Teacher Responsibility -> Marks review & report cards.
 *  1. Accept or return each subject sheet.
 *  2. Generate report cards (all subjects accepted).
 *  3. Add remarks -> send to Principal.
 *  4. Publish once the Principal has approved EVERY card.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, Send, Upload } from 'lucide-react';
import { useScope } from '../../../hooks/useScope';
import { useQuery } from '../../../hooks/useQuery';
import { academicsService } from '../../../services/academicsService';
import { marksService } from '../../../services/marksService';
import { EmptyState, ErrorState, LoadingBlock, Panel, Pill, Section } from '../../../components/common/States';
import { ErrorBox, PrimaryButton, inputClass } from '../../auth/authUi';
import { CorrectionsLink, SheetGrid, STATUS_TONE } from './TeacherMarks';
import { ReportCardStatus } from '../../../types/domain';

const CARD_TONE: Record<ReportCardStatus, 'neutral' | 'warning' | 'info' | 'danger' | 'success'> = {
  DRAFT: 'neutral',
  SUBMITTED: 'info',
  APPROVED: 'success',
  RETURNED: 'danger',
  PUBLISHED: 'success'
};

export const TeacherClassResults: React.FC = () => {
  const { t } = useTranslation();
  const scope = useScope();
  const a = useQuery(() => academicsService.getTeacherAssignments(scope), [scope.schoolId, scope.userId]);
  const ct = a.data?.classTeacherOf ?? null;
  const assessments = useQuery(
    () => marksService.openAssessments(scope, ct!.grade),
    [scope.schoolId, ct?.id],
    { enabled: Boolean(ct) }
  );
  const assessment = assessments.data?.[0];
  const key = [scope.schoolId, ct?.id, assessment?.id];
  const sheets = useQuery(
    () => marksService.listClassSheets(scope, assessment!.id, ct!.id),
    key,
    { enabled: Boolean(ct && assessment) }
  );
  const cards = useQuery(
    () => marksService.listReportCards(scope, assessment!.id, ct!.id),
    key,
    { enabled: Boolean(ct && assessment) }
  );
  const [openSheet, setOpenSheet] = useState<string | null>(null);
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (a.status === 'loading') return <LoadingBlock />;
  if (!ct) return <EmptyState title={t('teacher.classResults.onlyCt')} />;
  if (assessments.status === 'loading') return <LoadingBlock />;
  if (assessments.status === 'error') return <ErrorState message={assessments.error} onRetry={assessments.reload} />;
  if (!assessment) return <EmptyState title={t('teacher.classResults.noAssessment')} />;
  if (openSheet) return <ReviewSheet sheetId={openSheet} onBack={() => { setOpenSheet(null); sheets.reload(); }} />;

  const run = async (label: string, fn: () => Promise<{ ok: boolean; error?: string }>, success: string) => {
    setBusy(label);
    setError(null);
    setDone(null);
    const r = await fn();
    setBusy(null);
    if (!r.ok) setError(r.error ?? t('common.retry'));
    else setDone(success);
    sheets.reload();
    cards.reload();
  };

  const s = sheets.data ?? [];
  const c = cards.data ?? [];
  const allAccepted = s.length > 0 && s.every(x => x.sheet.status === 'ACCEPTED');
  const editable = c.filter(x => x.status === 'DRAFT' || x.status === 'RETURNED');
  const approved = c.filter(x => x.status === 'APPROVED').length;
  const published = c.length > 0 && c.every(x => x.status === 'PUBLISHED');

  const saveRemarksThenSubmit = () =>
    run(
      'submit',
      async () => {
        for (const card of editable) {
          const text = remarks[card.id] ?? card.classTeacherRemark;
          if (text !== card.classTeacherRemark) {
            const r = await marksService.updateRemark(scope, card.id, text);
            if (!r.ok) return r;
          }
        }
        return marksService.submitToPrincipal(scope, assessment.id, ct.id);
      },
      t('teacher.classResults.sentMsg')
    );

  return (
    <div className="space-y-6 max-w-4xl xl:max-w-6xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-blue-800">{t('teacher.nav.ctBadge')}</p>
          <h1 className="text-xl font-bold">{t('teacher.classResults.title', { exam: assessment.name, grade: ct.grade, section: ct.section })}</h1>
          <p className="text-sm text-slate-600">{t('teacher.classResults.subtitle')}</p>
        </div>
        <CorrectionsLink />
      </div>
      <ErrorBox message={error} />
      {done && <p role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">{done}</p>}

      <Section title={t('teacher.classResults.step1')}>
        {sheets.status === 'loading' ? (
          <LoadingBlock />
        ) : sheets.status === 'error' ? (
          <ErrorState message={sheets.error} onRetry={sheets.reload} />
        ) : (
          <Panel className="divide-y divide-slate-100">
            {s.map(x => (
              <button key={x.sheet.id} onClick={() => setOpenSheet(x.sheet.id)} className="w-full p-3.5 flex items-center gap-3 text-left hover:bg-slate-50">
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold">{x.sheet.subject}</span>
                  <span className="block text-sm text-slate-500">{t('teacher.classResults.sheetLine', { teacher: x.teacherName, entered: x.entered, total: x.total })}</span>
                </span>
                <Pill tone={STATUS_TONE[x.sheet.status]}>{t(`teacher.marks.status.${x.sheet.status}`)}</Pill>
              </button>
            ))}
          </Panel>
        )}
      </Section>

      <Section title={t('teacher.classResults.step2')}>
        {cards.status === 'loading' ? (
          <LoadingBlock lines={2} />
        ) : cards.status === 'error' ? (
          <ErrorState message={cards.error} onRetry={cards.reload} />
        ) : c.length === 0 ? (
          <Panel className="p-4 space-y-2">
            <p className="text-sm text-slate-600">{allAccepted ? t('teacher.classResults.allAcceptedHint') : t('teacher.classResults.acceptFirstHint')}</p>
            <PrimaryButton disabled={!allAccepted} loading={busy === 'gen'} onClick={() => run('gen', () => marksService.generateReportCards(scope, assessment.id, ct.id), t('teacher.classResults.generatedMsg'))}>
              {t('teacher.classResults.generateBtn')}
            </PrimaryButton>
          </Panel>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5 text-sm">
              <Pill tone="neutral">{t('teacher.classResults.cardsCount', { count: c.length })}</Pill>
              <Pill tone="success">{t('teacher.classResults.approvedCount', { count: approved })}</Pill>
              {c.some(x => x.status === 'RETURNED') && <Pill tone="danger">{t('teacher.classResults.returnedCount', { count: c.filter(x => x.status === 'RETURNED').length })}</Pill>}
              {c.some(x => x.status === 'SUBMITTED') && <Pill tone="info">{t('teacher.classResults.withPrincipalCount', { count: c.filter(x => x.status === 'SUBMITTED').length })}</Pill>}
            </div>
            <Panel className="divide-y divide-slate-100">
              {c.map(card => {
                const canEdit = card.status === 'DRAFT' || card.status === 'RETURNED';
                const total = card.subjects.reduce((acc, x) => acc + (x.internal === 'AB' ? 0 : x.internal) + (x.external === 'AB' ? 0 : x.external), 0);
                const max = card.subjects.reduce((acc, x) => acc + x.maxInternal + x.maxExternal, 0);
                return (
                  <div key={card.id} className="p-3.5 space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="flex-1 font-semibold">{card.rollNumber}. {card.studentName}</span>
                      <span className="text-sm font-mono text-slate-500">{total}/{max}</span>
                      <Pill tone={CARD_TONE[card.status]}>{t(`teacher.classResults.cardStatus.${card.status}`)}</Pill>
                    </div>
                    <p className="text-xs text-slate-500">
                      {card.subjects.map(x => `${x.subject} ${x.internal}`).join(' · ')}
                    </p>
                    {card.status === 'RETURNED' && card.principalNote && <p className="text-sm text-rose-800">{t('teacher.classResults.principalNote', { note: card.principalNote })}</p>}
                    {canEdit ? (
                      <input
                        value={remarks[card.id] ?? card.classTeacherRemark}
                        onChange={e => setRemarks(r => ({ ...r, [card.id]: e.target.value.slice(0, 300) }))}
                        placeholder={t('teacher.classResults.remarkPlaceholder')}
                        className={`${inputClass} py-2`}
                      />
                    ) : (
                      <p className="text-sm text-slate-700">“{card.classTeacherRemark}”</p>
                    )}
                  </div>
                );
              })}
            </Panel>
            {editable.length > 0 && (
              <PrimaryButton loading={busy === 'submit'} onClick={saveRemarksThenSubmit}>
                <Send className="w-4 h-4" /> {t('teacher.classResults.sendToPrincipal', { count: editable.length })}
              </PrimaryButton>
            )}
          </>
        )}
      </Section>

      {c.length > 0 && (
        <Section title={t('teacher.classResults.step3')}>
          <Panel className="p-4 space-y-2">
            {published ? (
              <p className="text-sm text-emerald-800 font-semibold">{t('teacher.classResults.alreadyPublished')}</p>
            ) : (
              <>
                <p className="text-sm text-slate-600">
                  {approved === c.length ? t('teacher.classResults.allApprovedHint') : t('teacher.classResults.waitPrincipalHint', { approved, total: c.length })}
                </p>
                <PrimaryButton disabled={approved !== c.length} loading={busy === 'pub'} onClick={() => run('pub', () => marksService.publish(scope, assessment.id, ct.id), t('teacher.classResults.publishedMsg'))}>
                  <Upload className="w-4 h-4" /> {t('teacher.classResults.publishBtn')}
                </PrimaryButton>
              </>
            )}
          </Panel>
        </Section>
      )}
    </div>
  );
};

const ReviewSheet: React.FC<{ sheetId: string; onBack: () => void }> = ({ sheetId, onBack }) => {
  const { t } = useTranslation();
  const scope = useScope();
  const q = useQuery(() => marksService.getSheet(scope, sheetId), [scope.schoolId, sheetId]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (q.status === 'loading') return <LoadingBlock />;
  if (q.status === 'error') return <ErrorState message={q.error} onRetry={q.reload} />;
  const v = q.data;
  const act = async (action: 'ACCEPT' | 'RETURN') => {
    if (action === 'RETURN' && reason.trim().length < 5) {
      return setError(t('teacher.classResults.returnMinError'));
    }
    setBusy(true);
    setError(null);
    const r = await marksService.reviewSheet(scope, sheetId, action, reason);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onBack();
  };
  return (
    <div className="space-y-4 max-w-3xl xl:max-w-6xl">
      <button onClick={onBack} className="min-h-11 flex items-center gap-1 text-sm font-semibold text-blue-800">
        <ChevronLeft className="w-4 h-4" /> {t('teacher.classResults.backToResults')}
      </button>
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{v.sheet.subject} · {t('teacher.today.classLabel', { label: `${v.classSection.grade}-${v.classSection.section}` })}</h1>
        <Pill tone={STATUS_TONE[v.sheet.status]}>{t(`teacher.marks.status.${v.sheet.status}`)}</Pill>
      </div>
      <SheetGrid view={v} />
      {v.canReview ? (
        <Panel className="p-3.5 space-y-2">
          <label className="block">
            <span className="block text-sm font-semibold text-slate-700 mb-1">{t('teacher.classResults.returnReasonLabel')}</span>
            <input value={reason} onChange={e => { setError(null); setReason(e.target.value.slice(0, 200)); }} className={inputClass} placeholder={t('teacher.classResults.returnReasonPlaceholder')} />
          </label>
          <ErrorBox message={error} />
          <div className="grid sm:grid-cols-2 gap-2">
            <button onClick={() => act('RETURN')} disabled={busy} className="min-h-12 rounded-xl border border-rose-300 text-rose-800 font-semibold bg-white disabled:opacity-50">
              {t('teacher.classResults.returnBtn')}
            </button>
            <PrimaryButton onClick={() => act('ACCEPT')} loading={busy}>{t('teacher.classResults.acceptBtn')}</PrimaryButton>
          </div>
        </Panel>
      ) : (
        <p className="text-sm text-slate-600">{v.sheet.status === 'ACCEPTED' ? t('teacher.classResults.acceptedStatus') : t('teacher.classResults.waitingSubjectTeacher')}</p>
      )}
    </div>
  );
};
