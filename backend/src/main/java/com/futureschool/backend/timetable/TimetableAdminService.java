package com.futureschool.backend.timetable;

import com.fasterxml.jackson.core.type.TypeReference;
import com.futureschool.backend.entity.ClassSubjectTeacher;
import com.futureschool.backend.entity.School;
import com.futureschool.backend.entity.SchoolClass;
import com.futureschool.backend.entity.TimetableSlot;
import com.futureschool.backend.governance.GovernanceService;
import com.futureschool.backend.repository.ClassSubjectTeacherRepository;
import com.futureschool.backend.repository.SchoolRepository;
import com.futureschool.backend.repository.TimetableSlotRepository;
import com.futureschool.backend.security.SchoolPrincipal;
import com.futureschool.backend.teaching.Teaching;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DayOfWeek;
import java.util.*;

/**
 * Timetable editor (Admin with ACADEMIC_OPS).
 *   - Bell times are school-wide: every class uses the same periods.
 *   - A period is a subject of that class; its teacher is the class's subject teacher (set on
 *     Students & onboarding), so the timetable never names someone who does not teach the class.
 *   - A teacher can never be in two classes in the same period: saving is refused with the clash.
 * Teachers' "my periods", parents' timetable and substitution all read these slots.
 */
@Service
public class TimetableAdminService {

    static final DayOfWeek[] DAYS = {DayOfWeek.MONDAY, DayOfWeek.TUESDAY, DayOfWeek.WEDNESDAY, DayOfWeek.THURSDAY, DayOfWeek.FRIDAY, DayOfWeek.SATURDAY};
    private static final String[] DAY_LABEL = {"Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"};
    private static final List<Map<String, String>> DEFAULT_BELL = List.of(
            bellRow("09:00", "09:45"), bellRow("09:45", "10:30"), bellRow("10:45", "11:30"),
            bellRow("11:30", "12:15"), bellRow("13:00", "13:45"), bellRow("13:45", "14:30"));
    private static final int MAX_PERIODS = 10;
    private static final TypeReference<List<Map<String, String>>> BELL = new TypeReference<>() {
    };

    private final TimetableSlotRepository slots;
    private final ClassSubjectTeacherRepository subjectTeachers;
    private final SchoolRepository schools;
    private final Teaching t;

    public TimetableAdminService(TimetableSlotRepository slots, ClassSubjectTeacherRepository subjectTeachers, SchoolRepository schools, Teaching t) {
        this.slots = slots;
        this.subjectTeachers = subjectTeachers;
        this.schools = schools;
        this.t = t;
    }

    public record Cell(int day, int period, String subject, String room) {
    }

    private static Map<String, String> bellRow(String start, String end) {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("start", start);
        m.put("end", end);
        return m;
    }

    static int dayNumber(String dayOfWeek) {
        for (int i = 0; i < DAYS.length; i++) if (DAYS[i].name().equals(dayOfWeek)) return i + 1;
        return 0;
    }

    private static String label(SchoolClass c) {
        return c.getGradeNumber() + "-" + c.getSection();
    }

    private School school() {
        return schools.findById(t.school()).orElseThrow(() -> Teaching.denied("School not found."));
    }

    /** Saved bell times, else the times the current timetable already uses, else a default day. */
    private List<Map<String, String>> bell() {
        School s = school();
        if (s.getBellSchedule() != null && !s.getBellSchedule().isBlank()) {
            List<Map<String, String>> saved = t.read(s.getBellSchedule(), BELL);
            if (saved != null && !saved.isEmpty()) return saved;
        }
        TreeMap<Integer, Map<String, String>> byPeriod = new TreeMap<>();
        for (TimetableSlot x : slots.findAll()) {
            byPeriod.putIfAbsent(x.getPeriodNumber(), bellRow(x.getStartTime(), x.getEndTime()));
        }
        if (byPeriod.isEmpty()) return DEFAULT_BELL;
        List<Map<String, String>> out = new ArrayList<>();
        for (int p = 1; p <= byPeriod.lastKey(); p++) out.add(byPeriod.getOrDefault(p, bellRow("", "")));
        return out;
    }

    private static List<Map<String, Object>> bellView(List<Map<String, String>> bell) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (int i = 0; i < bell.size(); i++) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("period", i + 1);
            m.put("start", bell.get(i).get("start"));
            m.put("end", bell.get(i).get("end"));
            out.add(m);
        }
        return out;
    }

    private List<SchoolClass> classes() {
        return t.classes().findByActiveTrueOrderByGradeNumberAscSectionAsc();
    }

    /** Teacher of a subject in a class: its subject teacher. */
    private static Optional<ClassSubjectTeacher> teacherFor(List<ClassSubjectTeacher> st, String subject) {
        return st.stream().filter(x -> x.getSubject().equalsIgnoreCase(subject)).findFirst();
    }

    @Transactional(readOnly = true)
    public Map<String, Object> overview(SchoolPrincipal p) {
        GovernanceService.requirePermission(p, "ACADEMIC_OPS");
        List<Map<String, String>> bell = bell();
        Map<String, Long> filled = new HashMap<>();
        slots.findAll().forEach(x -> filled.merge(x.getClassId(), 1L, Long::sum));
        List<Map<String, Object>> cls = classes().stream().map(c -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", c.getId());
            m.put("label", label(c));
            m.put("classTeacherName", c.getClassTeacherName());
            m.put("filled", filled.getOrDefault(c.getId(), 0L));
            m.put("total", (long) bell.size() * DAYS.length);
            return m;
        }).toList();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("bell", bellView(bell));
        out.put("classes", cls);
        return out;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> forClass(SchoolPrincipal p, String classId) {
        GovernanceService.requirePermission(p, "ACADEMIC_OPS");
        return classView(t.classOrThrow(classId));
    }

    private Map<String, Object> classView(SchoolClass c) {
        List<ClassSubjectTeacher> st = subjectTeachers.findByClassIdOrderByIdAsc(c.getId());
        Map<String, String> labels = new HashMap<>();
        t.classes().findAll().forEach(x -> labels.put(x.getId(), label(x)));
        List<Map<String, Object>> cells = new ArrayList<>();
        List<Map<String, Object>> busy = new ArrayList<>();
        for (TimetableSlot x : slots.findAll()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("day", dayNumber(x.getDayOfWeek()));
            m.put("period", x.getPeriodNumber());
            if (x.getClassId().equals(c.getId())) {
                m.put("subject", x.getSubject());
                m.put("teacherId", x.getTeacherId());
                m.put("teacherName", x.getTeacherName());
                m.put("room", x.getRoomNumber());
                cells.add(m);
            } else if (x.getTeacherId() != null) {
                m.put("staffId", x.getTeacherId());
                m.put("classLabel", labels.getOrDefault(x.getClassId(), x.getClassId()));
                busy.add(m);
            }
        }
        Comparator<Map<String, Object>> order = Comparator.comparingInt((Map<String, Object> m) -> (Integer) m.get("day")).thenComparingInt(m -> (Integer) m.get("period"));
        cells.sort(order);
        busy.sort(order);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("classId", c.getId());
        out.put("label", label(c));
        out.put("bell", bellView(bell()));
        out.put("subjects", st.stream().map(x -> Map.of("subject", x.getSubject(), "staffId", x.getStaffId(), "name", x.getStaffName())).toList());
        out.put("cells", cells);
        out.put("busy", busy);
        return out;
    }

    /** Replaces one class's week. Empty cells are free periods. Refused as a whole if anything is wrong. */
    @Transactional
    public Map<String, Object> saveClass(SchoolPrincipal p, String classId, List<Cell> cells) {
        GovernanceService.requirePermission(p, "ACADEMIC_OPS");
        SchoolClass c = t.classOrThrow(classId);
        List<Map<String, String>> bell = bell();
        List<ClassSubjectTeacher> st = subjectTeachers.findByClassIdOrderByIdAsc(c.getId());
        Map<String, String> labels = new HashMap<>();
        t.classes().findAll().forEach(x -> labels.put(x.getId(), label(x)));

        Map<String, Cell> wanted = new LinkedHashMap<>();
        for (Cell cell : cells == null ? List.<Cell>of() : cells) {
            if (cell.day() < 1 || cell.day() > DAYS.length) throw Teaching.rule("BAD_DAY", "Periods run Monday to Saturday.");
            if (cell.period() < 1 || cell.period() > bell.size()) throw Teaching.rule("BAD_PERIOD", "Period " + cell.period() + " is not in the bell times.");
            if (cell.subject() == null || cell.subject().isBlank()) continue; // a free period
            if (cell.room() != null && cell.room().trim().length() > 32) throw Teaching.rule("BAD_ROOM", "Room names are at most 32 characters.");
            if (teacherFor(st, cell.subject().trim()).isEmpty()) {
                throw Teaching.rule("BAD_SUBJECT", cell.subject().trim() + " has no subject teacher in Class " + label(c) + ". Assign one on Students & onboarding first.");
            }
            if (wanted.putIfAbsent(cell.day() + "-" + cell.period(), cell) != null) {
                throw Teaching.rule("DUPLICATE", DAY_LABEL[cell.day() - 1] + " period " + cell.period() + " is listed twice.");
            }
        }

        // Who is already teaching elsewhere in each (day, period).
        Map<String, String> elsewhere = new HashMap<>();
        for (TimetableSlot x : slots.findAll()) {
            if (x.getClassId().equals(c.getId()) || x.getTeacherId() == null) continue;
            elsewhere.put(x.getTeacherId() + "|" + dayNumber(x.getDayOfWeek()) + "|" + x.getPeriodNumber(), labels.getOrDefault(x.getClassId(), x.getClassId()));
        }
        List<String> clashes = new ArrayList<>();
        for (Cell cell : wanted.values()) {
            ClassSubjectTeacher who = teacherFor(st, cell.subject().trim()).orElseThrow();
            String other = elsewhere.get(who.getStaffId() + "|" + cell.day() + "|" + cell.period());
            if (other != null) clashes.add(who.getStaffName() + " already teaches Class " + other + " on " + DAY_LABEL[cell.day() - 1] + " period " + cell.period() + ".");
        }
        if (!clashes.isEmpty()) {
            String more = clashes.size() > 3 ? " (+" + (clashes.size() - 3) + " more)" : "";
            throw Teaching.rule("CLASH", String.join(" ", clashes.subList(0, Math.min(3, clashes.size()))) + more);
        }

        // Update in place (no delete-then-insert of the same ids), add new periods, remove cleared ones.
        Map<String, TimetableSlot> existing = new HashMap<>();
        slots.findByClassIdOrderByDayOfWeekAscPeriodNumberAsc(c.getId()).forEach(x -> existing.put(dayNumber(x.getDayOfWeek()) + "-" + x.getPeriodNumber(), x));
        String defaultRoom = existing.values().stream().map(TimetableSlot::getRoomNumber).filter(Objects::nonNull).findFirst().orElse(null);
        List<TimetableSlot> save = new ArrayList<>();
        for (Map.Entry<String, Cell> e : wanted.entrySet()) {
            Cell cell = e.getValue();
            ClassSubjectTeacher who = teacherFor(st, cell.subject().trim()).orElseThrow();
            TimetableSlot x = existing.remove(e.getKey());
            if (x == null) {
                x = TimetableSlot.builder().id(c.getId() + "-" + DAYS[cell.day() - 1] + "-" + cell.period() + "-" + UUID.randomUUID().toString().substring(0, 6))
                        .classId(c.getId()).dayOfWeek(DAYS[cell.day() - 1].name()).periodNumber(cell.period()).roomNumber(defaultRoom).build();
            }
            x.setStartTime(bell.get(cell.period() - 1).get("start"));
            x.setEndTime(bell.get(cell.period() - 1).get("end"));
            x.setSubject(who.getSubject());
            x.setTeacherId(who.getStaffId());
            x.setTeacherName(who.getStaffName());
            if (cell.room() != null && !cell.room().isBlank()) x.setRoomNumber(cell.room().trim());
            save.add(x);
        }
        slots.deleteAll(existing.values());
        slots.saveAll(save);
        t.record(p, "TIMETABLE_UPDATED", c.getId(), "Class " + label(c) + ": " + save.size() + " periods a week"
                + (existing.isEmpty() ? "" : ", " + existing.size() + " cleared") + ".", null);
        return classView(c);
    }

    /** School-wide bell times. Every existing period takes the new times at once. */
    @Transactional
    public Map<String, Object> saveBell(SchoolPrincipal p, List<Map<String, String>> periods) {
        GovernanceService.requirePermission(p, "ACADEMIC_OPS");
        List<Map<String, String>> clean = new ArrayList<>();
        String prevEnd = null;
        for (Map<String, String> row : periods == null ? List.<Map<String, String>>of() : periods) {
            String start = row == null ? null : row.get("start");
            String end = row == null ? null : row.get("end");
            int n = clean.size() + 1;
            if (!isTime(start) || !isTime(end)) throw Teaching.rule("BAD_TIME", "Period " + n + ": enter times as HH:MM (24-hour), e.g. 09:00.");
            if (start.compareTo(end) >= 0) throw Teaching.rule("BAD_TIME", "Period " + n + " must end after it starts.");
            if (prevEnd != null && start.compareTo(prevEnd) < 0) throw Teaching.rule("OVERLAP", "Period " + n + " starts before period " + (n - 1) + " ends.");
            prevEnd = end;
            clean.add(bellRow(start, end));
        }
        if (clean.isEmpty() || clean.size() > MAX_PERIODS) throw Teaching.rule("BAD_COUNT", "A school day has 1 to " + MAX_PERIODS + " periods.");
        List<TimetableSlot> all = slots.findAll();
        Map<String, String> labels = new HashMap<>();
        t.classes().findAll().forEach(x -> labels.put(x.getId(), label(x)));
        all.stream().filter(x -> x.getPeriodNumber() > clean.size()).findFirst().ifPresent(x -> {
            throw Teaching.rule("PERIODS_IN_USE", "Class " + labels.getOrDefault(x.getClassId(), x.getClassId()) + " still has a lesson in period " + x.getPeriodNumber()
                    + ". Clear periods after " + clean.size() + " in every class first.");
        });
        for (TimetableSlot x : all) {
            x.setStartTime(clean.get(x.getPeriodNumber() - 1).get("start"));
            x.setEndTime(clean.get(x.getPeriodNumber() - 1).get("end"));
        }
        slots.saveAll(all);
        School s = school();
        s.setBellSchedule(t.write(clean));
        schools.save(s);
        t.record(p, "BELL_TIMES_UPDATED", s.getId(), clean.size() + " periods, " + clean.get(0).get("start") + " to " + clean.get(clean.size() - 1).get("end") + ".", null);
        return overview(p);
    }

    private static boolean isTime(String s) {
        return s != null && s.matches("([01]\\d|2[0-3]):[0-5]\\d");
    }
}
