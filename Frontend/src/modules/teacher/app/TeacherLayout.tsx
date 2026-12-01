/**
 * Teacher portal layout. Two hats, kept visibly separate:
 *   MY TEACHING                      (every teacher: subjects they teach)
 *   MY CLASS TEACHER RESPONSIBILITY  (only if they are a Class Teacher this year)
 *
 * A teacher without a sign-in PIN (first sign-in, after an Admin reset, or "Forgot PIN") sees
 * only the PIN screen. The server refuses everything else until then too. After a sign-in with
 * an SMS code, this device is trusted, so next time the PIN alone is enough (no SMS).
 */
import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../../context/AuthContext';
import { useTenant } from '../../../context/TenantContext';
import { BookOpenCheck, DoorOpen, CalendarCheck, CalendarOff, ClipboardList, FileCheck2, FileEdit, Home, KeyRound, Megaphone, MessageSquare, NotebookPen, ShieldCheck, UserCheck } from 'lucide-react';
import { TeacherBell } from './TeacherBell';
import { StaffShell, StaffNavGroup, StaffNavItem } from '../../../components/layout/StaffShell';
import { useScope } from '../../../hooks/useScope';
import { useQuery } from '../../../hooks/useQuery';
import { academicsService } from '../../../services/academicsService';
import { leaveService } from '../../../services/leaveService';
import { ErrorState, LoadingBlock } from '../../../components/common/States';
import { authService } from '../../../services/authService';
import { TeacherPinSetup } from './TeacherSignInPin';

export const TeacherLayout: React.FC = () => {
  const scope = useScope();
  const { session } = useAuth();
  const { state: tenant, reload: reloadTenant } = useTenant();
  const wasReadyRef = useRef(false);
  const pin = useQuery(() => authService.getMyPin(scope), [scope.schoolId, scope.userId]);
  const ready = pin.status === 'ready' && !(pin.data.setupRequired ?? !pin.data.pinSet);
  const smsSession = Boolean(session?.authMethods.includes('SMS_OTP'));
  useEffect(() => {
    if (ready && !wasReadyRef.current && (tenant.status === 'error' || tenant.status === 'none')) {
      reloadTenant();
    }
    wasReadyRef.current = ready;
  }, [ready, tenant.status, reloadTenant]);
  useEffect(() => {
    // Trust this device once the PIN is in place, so the next sign-in needs no SMS.
    if (!ready || !smsSession) return;
    const d = authService.getTrustedDevice('TEACHER');
    if (d && d.userId === scope.userId) return;
    void authService.trustThisDevice();
  }, [ready, smsSession, scope.userId]);

  if (pin.status === 'loading') return <div className="p-6"><LoadingBlock /></div>;
  if (pin.status === 'error') return <div className="p-6"><ErrorState message={pin.error} onRetry={pin.reload} /></div>;
  if (!ready) {
    return (
      <TeacherPinSetup
        resetting={pin.data.pinSet}
        onDone={() => {
          pin.reload();
          reloadTenant();
        }}
      />
    );
  }
  return <TeacherPortal />;
};

const TeacherPortal: React.FC = () => {
  const { t } = useTranslation();
  const scope = useScope();
  const a = useQuery(() => academicsService.getTeacherAssignments(scope), [scope.schoolId, scope.userId]);
  const ct = a.data?.classTeacherOf ?? null;
  const leaves = useQuery(
    () => leaveService.listForClass(scope, ct!.id),
    [scope.schoolId, ct?.id],
    { enabled: Boolean(ct), refreshOnDataChange: true }
  );
  if (a.status === 'loading') return <div className="p-6"><LoadingBlock /></div>;

  const pendingLeave = (leaves.data ?? []).filter(l => l.status === 'PENDING').length;
  const groups: StaffNavGroup[] = [
    {
      title: t('teacher.nav.teaching'),
      items: [
        { to: '/teacher/today', label: t('teacher.nav.today'), icon: Home },
        { to: '/teacher/marks', label: t('teacher.nav.marks'), icon: NotebookPen },
        { to: '/teacher/homework', label: t('teacher.nav.homework'), icon: BookOpenCheck },
        { to: '/teacher/messages', label: t('teacher.nav.messages'), icon: MessageSquare },
        { to: '/teacher/notices', label: t('teacher.nav.notices'), icon: Megaphone },
        { to: '/teacher/corrections', label: t('teacher.nav.corrections'), icon: FileEdit },
        { to: '/teacher/my-leave', label: t('teacher.nav.myLeave'), icon: CalendarOff },
        { to: '/teacher/pin', label: t('teacher.nav.pin'), icon: KeyRound }
      ]
    }
  ];
  if (ct) {
    groups.push({
      title: t('teacher.nav.ctHat', { grade: ct.grade, section: ct.section }),
      items: [
        { to: '/teacher/attendance', label: t('teacher.nav.attendance'), icon: CalendarCheck },
        { to: '/teacher/leave-requests', label: t('teacher.nav.leaveRequests'), icon: UserCheck, badge: pendingLeave },
        { to: '/teacher/class-results', label: t('teacher.nav.classResults'), icon: ClipboardList },
        { to: '/teacher/hall-tickets', label: t('teacher.nav.hallTickets'), icon: ShieldCheck },
        { to: '/teacher/gate', label: t('teacher.nav.gate'), icon: DoorOpen }
      ]
    });
  }
  const bottom: StaffNavItem[] = [
    { to: '/teacher/today', label: t('teacher.nav.today'), icon: Home },
    ...(ct ? [{ to: '/teacher/attendance', label: t('teacher.nav.bottomAttendance'), icon: CalendarCheck }] : []),
    { to: '/teacher/marks', label: t('teacher.nav.bottomMarks'), icon: NotebookPen },
    ...(ct ? [{ to: '/teacher/class-results', label: t('teacher.nav.bottomResults'), icon: FileCheck2 }] : [])
  ];
  return (
    <StaffShell
      groups={groups}
      bottom={bottom}
      drawerGroups={groups}
      showMoreInBottomNav={false}
      headerExtra={<TeacherBell />}
      roleLabel={ct ? t('teacher.roleClass', { grade: ct.grade, section: ct.section }) : t('teacher.roleSubject')}
    />
  );
};
