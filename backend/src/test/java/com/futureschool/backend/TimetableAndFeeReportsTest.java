package com.futureschool.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Timetable editor (ACADEMIC_OPS): bell times, per-class weeks, teacher clash checks, and the change
 * reaching the teacher's own periods. Fee reports (FINANCE): unpaid list and the day book.
 * Own database: it rewrites Greenwood Valley's timetable.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = "spring.datasource.url=jdbc:h2:mem:fs_timetable;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1")
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class TimetableAndFeeReportsTest {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    Api api;

    @BeforeEach
    void setUp() {
        api = new Api(mvc, json);
    }

    private String ops() throws Exception {
        return api.staff("office@greenwoodvalley.edu.in", "Greenwood@2026", "GVS");
    }

    private String finance() throws Exception {
        return api.staff("admin@greenwoodvalley.edu.in", "Greenwood@2026", "GVS");
    }

    private static List<Map<String, Object>> cells(JsonNode view) {
        List<Map<String, Object>> out = new ArrayList<>();
        view.get("cells").forEach(c -> out.add(new HashMap<>(Map.of("day", c.get("day").asInt(), "period", c.get("period").asInt(), "subject", c.get("subject").asText()))));
        return out;
    }

    private static String staffFor(JsonNode view, String subject) {
        for (JsonNode s : view.get("subjects")) if (s.get("subject").asText().equals(subject)) return s.get("staffId").asText();
        throw new AssertionError("no " + subject + " teacher in " + view.get("label"));
    }

    @Test
    @Order(1)
    void onlyAcademicOpsEditsTheTimetable() throws Exception {
        assertEquals(403, api.status("/api/office/timetable", finance()), "needs ACADEMIC_OPS");
        String ops = ops();
        JsonNode overview = api.getJson("/api/office/timetable", ops);
        assertEquals(6, overview.get("bell").size(), overview.toString());
        assertTrue(overview.get("classes").size() >= 3);
        assertEquals(403, api.put("/api/office/timetable/class/GVS-10-A", Map.of("cells", List.of()), finance()).get("_status").asInt());
        assertEquals(403, api.status("/api/office/timetable/class/SJM-4-B", ops), "another school's class");
    }

    @Test
    @Order(2)
    void aTeacherCannotBeInTwoClassesAtOnce() throws Exception {
        String ops = ops();
        JsonNode view = api.getJson("/api/office/timetable/class/GVS-10-A", ops);
        String maths = staffFor(view, "Mathematics");
        JsonNode busy = null;
        for (JsonNode b : view.get("busy")) if (b.get("staffId").asText().equals(maths)) { busy = b; break; }
        assertNotNull(busy, "the 10-A maths teacher teaches another class too");
        int d = busy.get("day").asInt(), p = busy.get("period").asInt();

        List<Map<String, Object>> cells = cells(view);
        cells.removeIf(c -> (int) c.get("day") == d && (int) c.get("period") == p);
        cells.add(new HashMap<>(Map.of("day", d, "period", p, "subject", "Mathematics")));
        JsonNode clash = api.put("/api/office/timetable/class/GVS-10-A", Map.of("cells", cells), ops);
        assertEquals("CLASH", clash.get("code").asText(), clash.toString());
        assertTrue(clash.get("error").asText().contains(busy.get("classLabel").asText()), clash.toString());

        cells.removeIf(c -> (int) c.get("day") == d && (int) c.get("period") == p);
        cells.add(new HashMap<>(Map.of("day", d, "period", p, "subject", "Astrology")));
        assertEquals("BAD_SUBJECT", api.put("/api/office/timetable/class/GVS-10-A", Map.of("cells", cells), ops).get("code").asText());
        cells.removeIf(c -> (int) c.get("day") == d && (int) c.get("period") == p);
        cells.add(new HashMap<>(Map.of("day", d, "period", 9, "subject", "English")));
        assertEquals("BAD_PERIOD", api.put("/api/office/timetable/class/GVS-10-A", Map.of("cells", cells), ops).get("code").asText());

        JsonNode unchanged = api.getJson("/api/office/timetable/class/GVS-10-A", ops);
        assertEquals(view.get("cells"), unchanged.get("cells"), "a refused save changes nothing");
    }

    @Test
    @Order(3)
    void clearingAPeriodReachesTheTeacher() throws Exception {
        String ops = ops();
        JsonNode view = api.getJson("/api/office/timetable/class/GVS-10-A", ops);
        JsonNode science = null;
        for (JsonNode c : view.get("cells")) if (c.get("subject").asText().equals("Physical Science")) { science = c; break; }
        assertNotNull(science, view.toString());
        int d = science.get("day").asInt(), p = science.get("period").asInt();
        String sarah = api.teacher("9848012345", "GVS");
        assertTrue(teaches(sarah, d, p, "10-A"), "Sarah teaches 10-A then");

        List<Map<String, Object>> cells = cells(view);
        cells.removeIf(c -> (int) c.get("day") == d && (int) c.get("period") == p);
        JsonNode saved = api.put("/api/office/timetable/class/GVS-10-A", Map.of("cells", cells), ops);
        assertEquals(200, saved.get("_status").asInt(), saved.toString());
        assertEquals(view.get("cells").size() - 1, saved.get("cells").size());
        assertFalse(teaches(sarah, d, p, "10-A"), "the cleared period is gone from Sarah's day");

        cells.add(new HashMap<>(Map.of("day", d, "period", p, "subject", "Physical Science")));
        assertEquals(view.get("cells").size(), api.put("/api/office/timetable/class/GVS-10-A", Map.of("cells", cells), ops).get("cells").size());
        assertTrue(teaches(sarah, d, p, "10-A"), "and back again");
    }

    private boolean teaches(String token, int day, int period, String classLabel) throws Exception {
        for (JsonNode m : api.getJson("/api/staff/my-periods?day=" + day, token)) {
            if (m.get("period").asInt() == period && m.get("classLabel").asText().equals(classLabel)) return true;
        }
        return false;
    }

    @Test
    @Order(4)
    void bellTimesAreSchoolWide() throws Exception {
        String ops = ops();
        List<Map<String, String>> bell = new ArrayList<>();
        api.getJson("/api/office/timetable", ops).get("bell").forEach(b -> bell.add(new HashMap<>(Map.of("start", b.get("start").asText(), "end", b.get("end").asText()))));
        assertEquals("PERIODS_IN_USE", api.put("/api/office/timetable/bell", Map.of("periods", bell.subList(0, 5)), ops).get("code").asText());
        List<Map<String, String>> bad = new ArrayList<>(bell);
        bad.set(1, Map.of("start", "09:30", "end", "10:15")); // starts before period 1 ends
        assertEquals("OVERLAP", api.put("/api/office/timetable/bell", Map.of("periods", bad), ops).get("code").asText());
        bad.set(1, Map.of("start", "9am", "end", "10:15"));
        assertEquals("BAD_TIME", api.put("/api/office/timetable/bell", Map.of("periods", bad), ops).get("code").asText());

        bell.set(0, Map.of("start", "08:50", "end", bell.get(0).get("end")));
        JsonNode saved = api.put("/api/office/timetable/bell", Map.of("periods", bell), ops);
        assertEquals("08:50", saved.get("bell").get(0).get("start").asText(), saved.toString());
        JsonNode timetable = api.getJson("/api/parent/timetable", api.parent("9876543210", "GVS-2027-0001"));
        boolean anyFirst = false;
        for (JsonNode s : timetable) if (s.get("period").asInt() == 1) {
            anyFirst = true;
            assertEquals("08:50", s.get("start").asText(), "parents see the new bell time");
        }
        assertTrue(anyFirst);
    }

    @Test
    @Order(5)
    void unpaidFeesAndDayBook() throws Exception {
        assertEquals(403, api.status("/api/office/fees/dues", ops()), "needs FINANCE");
        assertEquals(403, api.status("/api/office/fees/day-book", ops()), "needs FINANCE");
        String f = finance();
        JsonNode dues = api.getJson("/api/office/fees/dues", f);
        long sum = 0;
        long aarav = -1;
        for (JsonNode s : dues.get("students")) {
            assertTrue(s.get("outstanding").asLong() > 0, "only students who owe");
            sum += s.get("outstanding").asLong();
            if (s.get("student").get("id").asText().equals("GVS-2027-0001")) aarav = s.get("outstanding").asLong();
        }
        assertEquals(dues.get("totalOutstanding").asLong(), sum);
        assertTrue(aarav > 100, dues.toString());

        JsonNode pay = api.post("/api/office/fees/cash", Map.of("studentId", "GVS-2027-0001", "amount", 100, "note", "day book test"), f);
        String receipt = pay.get("receiptNo").asText();
        JsonNode book = api.getJson("/api/office/fees/day-book", f);
        assertEquals(LocalDate.now(ZoneId.of("Asia/Kolkata")).toString(), book.get("date").asText());
        JsonNode row = null;
        for (JsonNode r : book.get("payments")) if (r.get("receiptNo").asText().equals(receipt)) row = r;
        assertNotNull(row, book.toString());
        assertEquals(100, row.get("amount").asLong());
        assertEquals("S. Sundaram", row.get("recordedBy").asText());
        assertEquals("Aarav Sharma", row.get("studentName").asText());
        assertTrue(book.get("byMethod").get("CASH_AT_OFFICE").asLong() >= 100);

        for (JsonNode s : api.getJson("/api/office/fees/dues", f).get("students")) {
            if (s.get("student").get("id").asText().equals("GVS-2027-0001")) assertEquals(aarav - 100, s.get("outstanding").asLong());
        }
        String tomorrow = LocalDate.now(ZoneId.of("Asia/Kolkata")).plusDays(1).toString();
        assertEquals("BAD_DATE", api.getJson("/api/office/fees/day-book?date=" + tomorrow, f).get("code").asText());
        assertEquals(0, api.getJson("/api/office/fees/day-book?date=2020-01-01", f).get("count").asInt());
    }
}
