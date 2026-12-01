package com.futureschool.backend.security;

import com.futureschool.backend.entity.*;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;

import static org.junit.jupiter.api.Assertions.*;

/** Removing access (any update to the account, membership, session or school) drops the cached sign-in at once. */
class AuthSessionCacheTest {

    private static SchoolPrincipal principal() {
        UserAccount a = UserAccount.builder().id("ACC-1").loginId("t1").name("T").role(UserRole.TEACHER).status("Active").active(true)
                .linkedStudentIds(new ArrayList<>()).build();
        SchoolMembership m = SchoolMembership.builder().id("MEM-1").accountId("ACC-1").schoolId("GVS").role(UserRole.TEACHER).active(true).build();
        LoginSession s = LoginSession.builder().id("SES-1").accountId("ACC-1").membershipId("MEM-1").revoked(false)
                .expiresAt(Instant.now().plusSeconds(3600)).build();
        return new SchoolPrincipal(a, m, s);
    }

    private static void assertEvictedBy(Object changedRow) {
        AuthSessionCache cache = new AuthSessionCache(60_000);
        cache.put("SES-1", principal(), true);
        assertNotNull(cache.getValid("SES-1", "ACC-1", "MEM-1", "GVS"), "cached before the change");
        new AuthCacheEvictionListener().changed(changedRow);
        assertNull(cache.getValid("SES-1", "ACC-1", "MEM-1", "GVS"), "evicted after " + changedRow.getClass().getSimpleName() + " changed");
    }

    @Test
    void membershipChangeEvicts() {
        assertEvictedBy(SchoolMembership.builder().id("MEM-1").build());
    }

    @Test
    void accountChangeEvicts() {
        assertEvictedBy(UserAccount.builder().id("ACC-1").build());
    }

    @Test
    void sessionChangeEvicts() {
        assertEvictedBy(LoginSession.builder().id("SES-1").build());
    }

    @Test
    void schoolChangeEvicts() {
        assertEvictedBy(School.builder().id("GVS").build());
    }

    @Test
    void unrelatedChangeKeepsTheEntry() {
        AuthSessionCache cache = new AuthSessionCache(60_000);
        cache.put("SES-1", principal(), true);
        new AuthCacheEvictionListener().changed(SchoolMembership.builder().id("MEM-OTHER").build());
        assertNotNull(cache.getValid("SES-1", "ACC-1", "MEM-1", "GVS"));
    }
}
