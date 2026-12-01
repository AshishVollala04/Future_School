/**
 * Coalesces concurrent or rapid back-to-back read calls (e.g. TeacherLayout, TeacherBell,
 * and a route component requesting the same endpoint during mount or navigation) within a short
 * window. Entries are dropped immediately on failures, staff data mutations, or session changes.
 */
import { onStaffDataChanged } from '../app/staffEvents';
import type { Scope } from '../hooks/useScope';
import type { Result } from '../types/session';

const clearHandlers = new Set<() => void>();

export function clearScopedDedupeCaches(): void {
  for (const fn of clearHandlers) fn();
}

export function createScopedDeduper<T, A extends unknown[]>(
  fn: (scope: Scope, ...args: A) => Promise<Result<T>>,
  keySuffix?: (...args: A) => string,
  windowMs = 3000
): (scope: Scope, ...args: A) => Promise<Result<T>> {
  const entries = new Map<string, { at: number; promise: Promise<Result<T>> }>();
  clearHandlers.add(() => entries.clear());
  let subscribed = false;

  return (scope, ...args) => {
    if (!subscribed) {
      subscribed = true;
      onStaffDataChanged(() => entries.clear());
    }
    const suffix = keySuffix ? `:${keySuffix(...args)}` : '';
    const key = `${scope.schoolId}:${scope.userId}:${scope.role}${scope.studentId ? `:${scope.studentId}` : ''}${suffix}`;
    const now = Date.now();
    const hit = entries.get(key);
    if (hit && now - hit.at < windowMs) return hit.promise;

    const promise = fn(scope, ...args).then(r => {
      if (!r.ok && entries.get(key)?.promise === promise) entries.delete(key);
      return r;
    });
    entries.set(key, { at: now, promise });
    return promise;
  };
}
