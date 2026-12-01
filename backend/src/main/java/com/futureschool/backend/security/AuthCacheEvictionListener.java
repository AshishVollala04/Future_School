package com.futureschool.backend.security;

import com.futureschool.backend.entity.LoginSession;
import com.futureschool.backend.entity.School;
import com.futureschool.backend.entity.SchoolMembership;
import com.futureschool.backend.entity.UserAccount;
import jakarta.persistence.PostRemove;
import jakarta.persistence.PostUpdate;

/**
 * Keeps {@link AuthSessionCache} honest: whenever an account, school membership, sign-in session or
 * school row is updated or deleted, the cached sign-ins that depend on it are dropped. Covers every
 * code path that removes access (teacher removed, student exit, parent removed, suspension, school
 * archived, sign-out, PIN change), including ones added later, instead of relying on each service to
 * remember to evict.
 */
public class AuthCacheEvictionListener {

    @PostUpdate
    @PostRemove
    public void changed(Object entity) {
        AuthSessionCache cache = AuthSessionCache.current();
        if (cache == null) return;
        if (entity instanceof SchoolMembership m) cache.evictMembership(m.getId());
        else if (entity instanceof UserAccount a) cache.evictAccount(a.getId());
        else if (entity instanceof LoginSession s) cache.evictSession(s.getId());
        else if (entity instanceof School sc) cache.evictSchool(sc.getId());
    }
}
