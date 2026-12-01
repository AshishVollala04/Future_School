/**
 * FutureSchool - TenantProvider
 *
 * The active school comes ONLY from the signed-in session (session.schoolId).
 * There is no tenant switcher for school users: to see another school, a user
 * opens a different session (e.g. parent switches to a child in that school).
 *
 * Provides: school profile (name, branding, academic year) + board profile.
 * Applies branding as CSS variables (--fs-primary, --fs-accent).
 */
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import { SchoolProfile } from '../types/school';
import { schoolProfileService } from '../services/schoolProfileService';
import { BoardProfile, getBoardProfile } from '../services/boardProfileService';
import { USE_BACKEND } from '../app/backendConfig';
import { onStaffDataChanged } from '../app/staffEvents';

type TenantState =
  | { status: 'none' }
  | { status: 'loading'; schoolId: string }
  | { status: 'error'; schoolId: string; error: string }
  | { status: 'ready'; schoolId: string; school: SchoolProfile; boardProfile: BoardProfile | null };

interface TenantContextType {
  state: TenantState;
  /** Convenience accessors; null until ready. */
  school: SchoolProfile | null;
  boardProfile: BoardProfile | null;
  /** Re-fetch the current school profile (used after PIN setup or transient network recovery). */
  reload: () => void;
}

const TenantContext = createContext<TenantContextType | undefined>(undefined);

const DEFAULT_PRIMARY = '#1d4ed8';
const DEFAULT_ACCENT = '#ea580c';

export const TenantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { session } = useAuth();
  const schoolId = session?.schoolId ?? null;
  const [state, setState] = useState<TenantState>({ status: 'none' });
  const [tick, setTick] = useState(0);
  const [pinConfirmedSessionId, setPinConfirmedSessionId] = useState<string | null>(null);
  const needsInitialPin = Boolean(
    USE_BACKEND &&
      session &&
      (session.role === 'TEACHER' || session.role === 'PARENT') &&
      (session.authMethods.includes('PIN_RESET') || (!session.authMethods.includes('PIN') && !session.authMethods.includes('DEVICE')))
  );
  const pinBlocked = needsInitialPin && pinConfirmedSessionId !== session?.sessionId;

  const reload = useCallback(() => {
    if (session?.sessionId) setPinConfirmedSessionId(session.sessionId);
    setTick(t => t + 1);
  }, [session?.sessionId]);

  useEffect(() => {
    if (!schoolId) {
      setState({ status: 'none' });
      return;
    }
    if (pinBlocked) return;
    let live = true;
    setState(prev => (prev.status === 'ready' && prev.schoolId === schoolId ? prev : { status: 'loading', schoolId }));
    schoolProfileService.getProfile(schoolId).then(r => {
      if (!live) return;
      if (!r.ok) {
        setState(prev =>
          prev.status === 'ready' && prev.schoolId === schoolId ? prev : { status: 'error', schoolId, error: r.error }
        );
      } else {
        setState({ status: 'ready', schoolId, school: r.data, boardProfile: getBoardProfile(r.data.boardProfileId) });
      }
    });
    return () => {
      live = false;
    };
  }, [schoolId, pinBlocked, tick]);

  // Recover automatically from transient/pre-PIN errors when the tab regains connectivity, focus, or after saves.
  useEffect(() => {
    if (!schoolId || pinBlocked) return;
    const recover = () => {
      if (document.visibilityState === 'hidden') return;
      if (state.status === 'error') reload();
    };
    const onOnline = () => {
      if (state.status === 'error') reload();
    };
    document.addEventListener('visibilitychange', recover);
    window.addEventListener('focus', recover);
    window.addEventListener('online', onOnline);
    const unsubData = onStaffDataChanged(reload);
    return () => {
      document.removeEventListener('visibilitychange', recover);
      window.removeEventListener('focus', recover);
      window.removeEventListener('online', onOnline);
      unsubData();
    };
  }, [schoolId, pinBlocked, state.status, reload]);

  useEffect(() => {
    const root = document.documentElement;
    const b = state.status === 'ready' ? state.school.branding : null;
    root.style.setProperty('--fs-primary', b?.primary ?? DEFAULT_PRIMARY);
    root.style.setProperty('--fs-accent', b?.accent ?? DEFAULT_ACCENT);
  }, [state]);

  const value: TenantContextType = {
    state,
    school: state.status === 'ready' ? state.school : null,
    boardProfile: state.status === 'ready' ? state.boardProfile : null,
    reload
  };

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
};

export const useTenant = (): TenantContextType => {
  const c = useContext(TenantContext);
  if (!c) throw new Error('useTenant must be used within a TenantProvider');
  return c;
};
