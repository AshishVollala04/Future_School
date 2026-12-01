package com.futureschool.backend;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.futureschool.backend.entity.SchoolMembership;
import com.futureschool.backend.entity.UserRole;
import com.futureschool.backend.repository.SchoolMembershipRepository;
import com.futureschool.backend.repository.UserAccountRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * With the sign-in cache ON (as in the cloud profile), removing someone's access through ANY code path
 * that saves the membership ends their session on the very next request, not after the cache TTL.
 * Own database so the deactivation does not leak into other test classes.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "app.auth.session-cache-ms=600000",
        "spring.datasource.url=jdbc:h2:mem:fs_auth_cache;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1"
})
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class AuthCacheRevocationTest {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired SchoolMembershipRepository memberships;
    @Autowired UserAccountRepository accounts;

    @Test
    void deactivatedTeacherIsSignedOutOnTheNextRequest() throws Exception {
        Api api = new Api(mvc, json);
        String sarah = api.teacher("9848012345", "GVS");
        assertEquals(200, api.status("/api/staff/my-periods?day=1", sarah));
        assertEquals(200, api.status("/api/staff/my-periods?day=1", sarah)); // now served from the cache

        String accountId = accounts.findAll().stream().filter(a -> "9848012345".equals(a.getMobile())).findFirst().orElseThrow().getId();
        SchoolMembership m = memberships.findBySchoolId("GVS").stream()
                .filter(x -> x.getAccountId().equals(accountId) && x.getRole() == UserRole.TEACHER).findFirst().orElseThrow();
        m.setActive(false);
        memberships.save(m); // a plain save, as TeacherService.deleteTeacher does: no explicit cache call

        assertEquals(401, api.status("/api/staff/my-periods?day=1", sarah));
    }
}
