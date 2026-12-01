/**
 * Student profile (opened from the avatar in the parent header).
 * Shows the child's details, class teacher and subject teachers, and lets the parent set a photo.
 * The photo is stored on this device only (no server upload exists yet).
 */
import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Camera, Trash2 } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useScope } from '../../../hooks/useScope';
import { useQuery } from '../../../hooks/useQuery';
import { academicsService } from '../../../services/academicsService';
import { authService } from '../../../services/authService';
import { ErrorState, LoadingBlock, Panel, Pill, Section } from '../../../components/common/States';
import { PinForm } from '../../auth/PinSetupScreen';
import { formatDateTime } from '../../../utils/date';
import { readStudentPhoto, shrinkPhoto, writeStudentPhoto } from '../../../utils/studentPhoto';

// The picked file can be a full-size phone photo; it is shrunk before saving (see shrinkPhoto).
const MAX_BYTES = 10 * 1024 * 1024;

const Row: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div className="flex justify-between gap-3 p-3.5 text-sm">
    <span className="text-slate-500">{label}</span>
    <span className="font-semibold text-right min-w-0 break-words">{value}</span>
  </div>
);

export const ParentProfilePage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const scope = useScope();
  const { currentUser, promptSensitiveActionAuth } = useAuth();
  const child = currentUser?.activeChild;
  const studentId = scope.studentId ?? child?.id ?? '';
  const q = useQuery(() => academicsService.getOverview(scope), [scope.schoolId, scope.studentId]);
  const pinQuery = useQuery(() => authService.getParentPin(scope), [scope.userId]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(() => readStudentPhoto(studentId));
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinDone, setPinDone] = useState<string | null>(null);

  const onPick = (file: File | undefined) => {
    setPhotoError(null);
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setPhotoError(t('parent.profile.errNotImage'));
      return;
    }
    if (file.size > MAX_BYTES) {
      setPhotoError(t('parent.profile.errTooBig'));
      return;
    }
    shrinkPhoto(file)
      .then(dataUrl => {
        if (!writeStudentPhoto(studentId, dataUrl)) {
          setPhotoError(t('parent.profile.errSaveFailed'));
          return;
        }
        setPhoto(dataUrl);
      })
      .catch(() => setPhotoError(t('parent.profile.errUnsupported')));
  };

  const removePhoto = () => {
    writeStudentPhoto(studentId, null);
    setPhoto(null);
    setPhotoError(null);
  };

  const changePin = (nextPin: string) => {
    setPinDone(null);
    promptSensitiveActionAuth(
      t('parent.profile.pinStepTitle'),
      async stepUpToken => {
        const r = await authService.setParentPin(scope, nextPin, stepUpToken);
        if (!r.ok) return setPinError(r.error);
        setPinDone(t('parent.profile.pinChangedMsg'));
        pinQuery.reload();
      },
      'PIN_CHANGE'
    );
  };

  if (q.status === 'loading') return <LoadingBlock />;
  if (q.status === 'error') return <ErrorState message={q.error} onRetry={q.reload} />;
  if (q.status !== 'ready') return null;

  const { student, classSection } = q.data;
  const statusKey = `parent.profile.status_${student.status}`;
  const statusLabel = i18n.exists(statusKey) ? t(statusKey) : student.status;
  const classLabel = `${classSection.grade}-${classSection.section}`;

  return (
    <div className="space-y-6 pt-2">
      <h1 className="text-xl font-extrabold tracking-tight">{t('parent.profile.title')}</h1>

      <Panel className="p-4 flex items-center gap-4">
        <img
          src={photo ?? child?.avatar}
          alt={student.name}
          className="w-24 h-24 shrink-0 rounded-2xl object-cover bg-blue-50 ring-1 ring-slate-200"
        />
        <div className="flex-1 min-w-0 space-y-2">
          <p className="font-bold text-lg truncate">{student.name}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="min-h-11 px-3.5 rounded-xl bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Camera className="w-4 h-4" /> {photo ? t('parent.profile.changePhoto') : t('parent.profile.uploadPhoto')}
            </button>
            {photo && (
              <button
                type="button"
                onClick={removePhoto}
                className="min-h-11 px-3.5 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold inline-flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" /> {t('parent.profile.removePhoto')}
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={e => {
              onPick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {photoError && <p role="alert" className="text-sm text-rose-700">{photoError}</p>}
          <p className="text-xs text-slate-500">{t('parent.profile.photoHint')}</p>
        </div>
      </Panel>

      <Section title={t('parent.profile.studentDetails')}>
        <Panel className="divide-y divide-slate-100">
          <Row label={t('parent.profile.admissionNo')} value={student.admissionNo} />
          <Row label={t('parent.profile.classLabel')} value={classLabel} />
          <Row label={t('parent.profile.rollNumber')} value={student.rollNumber} />
          <Row label={t('parent.profile.school')} value={child?.schoolName ?? '—'} />
          <Row label={t('parent.profile.status')} value={statusLabel} />
        </Panel>
      </Section>

      <Section title={t('parent.profile.classTeacher')}>
        <Panel className="p-4">
          <p className="font-semibold">{classSection.classTeacherName}</p>
          <p className="text-sm text-slate-500">{t('parent.profile.classTeacherOf', { class: classLabel })}</p>
        </Panel>
      </Section>

      {classSection.subjectTeachers.length > 0 && (
        <Section title={t('parent.profile.subjectTeachers')}>
          <Panel className="divide-y divide-slate-100">
            {classSection.subjectTeachers.map(s => (
              <Row key={`${s.subject}-${s.staffId}`} label={s.subject} value={s.name} />
            ))}
          </Panel>
        </Section>
      )}

      {pinQuery.status === 'ready' && (
        <Section title={t('parent.profile.pinSection')}>
          <div className="space-y-3">
            <Panel className="p-4 flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold">
                  {pinQuery.data.locked
                    ? t('parent.profile.pinStatusLocked')
                    : pinQuery.data.pinSet
                      ? t('parent.profile.pinStatusOn')
                      : t('parent.profile.pinStatusUnset')}
                </p>
                <p className="text-sm text-slate-500 mt-0.5">
                  {pinQuery.data.updatedAt
                    ? t('parent.profile.pinLastChanged', {
                        time: formatDateTime(new Date(pinQuery.data.updatedAt).toISOString(), i18n.language)
                      })
                    : t('parent.profile.pinHelpText')}
                </p>
              </div>
              <Pill tone={pinQuery.data.locked ? 'danger' : pinQuery.data.pinSet ? 'success' : 'neutral'}>
                {pinQuery.data.locked
                  ? t('parent.profile.pinPillLocked')
                  : pinQuery.data.pinSet
                    ? t('parent.profile.pinPillOn')
                    : t('parent.profile.pinPillOff')}
              </Pill>
            </Panel>
            {pinDone && (
              <p role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
                {pinDone}
              </p>
            )}
            <PinForm
              title={t('parent.profile.pinFormTitle')}
              button={t('parent.profile.pinFormBtn')}
              onSubmit={changePin}
              error={pinError}
              setError={setPinError}
            />
            <p className="text-xs text-slate-500">{t('parent.profile.pinHelpFooter')}</p>
          </div>
        </Section>
      )}
    </div>
  );
};
