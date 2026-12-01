/**
 * SchoolProfileService: the active school's name, branding, board profile and academic year.
 * Production: GET /api/schools/current, where the school comes from the token, never a parameter
 * the client can change. The mock takes schoolId from the session for the same effect.
 */
import { SchoolProfile } from '../types/school';
import { Result } from '../types/session';
import { MOCK_SCHOOL_PROFILES } from '../mock/schools';
import { USE_BACKEND } from '../app/backendConfig';
import { onStaffDataChanged } from '../app/staffEvents';
import { api } from './api/http';

export interface SchoolProfileService {
  getProfile(schoolId: string): Promise<Result<SchoolProfile>>;
  updateProfile?(body: { name?: string; address?: string; phone?: string; email?: string; lateFeePolicy?: string }): Promise<Result<SchoolProfile>>;
}

export class MockSchoolProfileService implements SchoolProfileService {
  async getProfile(schoolId: string): Promise<Result<SchoolProfile>> {
    const p = MOCK_SCHOOL_PROFILES[schoolId];
    return p ? { ok: true, data: p } : { ok: false, error: 'School not found.', code: 'NOT_FOUND' };
  }
}

export class ApiSchoolProfileService implements SchoolProfileService {
  private inflight: { key: string; at: number; promise: Promise<Result<SchoolProfile>> } | null = null;
  private subscribed = false;

  getProfile(schoolId: string): Promise<Result<SchoolProfile>> {
    if (!this.subscribed) {
      this.subscribed = true;
      onStaffDataChanged(() => {
        this.inflight = null;
      });
    }
    const now = Date.now();
    if (this.inflight && this.inflight.key === schoolId && now - this.inflight.at < 3000) {
      return this.inflight.promise;
    }
    const promise = api.get<SchoolProfile>('/api/schools/current').then(r => {
      if (!r.ok && this.inflight?.promise === promise) this.inflight = null;
      return r;
    });
    this.inflight = { key: schoolId, at: now, promise };
    return promise;
  }

  async updateProfile(body: { name?: string; address?: string; phone?: string; email?: string; lateFeePolicy?: string }): Promise<Result<SchoolProfile>> {
    this.inflight = null;
    return api.put<SchoolProfile>('/api/schools/current', body);
  }
}

export const schoolProfileService: SchoolProfileService = USE_BACKEND
  ? new ApiSchoolProfileService()
  : new MockSchoolProfileService();
