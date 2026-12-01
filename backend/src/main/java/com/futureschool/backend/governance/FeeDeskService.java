package com.futureschool.backend.governance;

import com.futureschool.backend.entity.*;
import com.futureschool.backend.parent.ParentDataService;
import com.futureschool.backend.parent.ParentViews.Allocation;
import com.futureschool.backend.parent.ParentViews.FeeLine;
import com.futureschool.backend.repository.AuditEventRepository;
import com.futureschool.backend.repository.FeePaymentRepository;
import com.futureschool.backend.repository.StudentRepository;
import com.futureschool.backend.repository.UserAccountRepository;
import com.futureschool.backend.security.SchoolPrincipal;
import com.futureschool.backend.teaching.Teaching;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.*;

/**
 * School office fee desk (Admin with FINANCE): look up fee accounts and record CASH received at
 * the counter, allocated oldest-due first. Concessions/refunds are NOT here: they go through
 * governance. Recording a payment never releases a hall ticket. No card/UPI/bank data.
 */
@Service
public class FeeDeskService {

    private static final Set<String> PAYMENT_ALERT_ACTIONS = Set.of(
            "PAYMENT_CAPTURE_UNRECORDED", "PAYMENT_CAPTURED_AFTER_EXPIRY", "PAYMENT_WEBHOOK_ALERT"
    );

    private final StudentRepository students;
    private final FeePaymentRepository payments;
    private final AuditEventRepository audit;
    private final ParentDataService fees;
    private final Teaching t;
    private final UserAccountRepository accounts;

    public FeeDeskService(StudentRepository students, FeePaymentRepository payments, AuditEventRepository audit, ParentDataService fees, Teaching t,
                          UserAccountRepository accounts) {
        this.students = students;
        this.payments = payments;
        this.audit = audit;
        this.fees = fees;
        this.t = t;
        this.accounts = accounts;
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> paymentAlerts(SchoolPrincipal p) {
        GovernanceService.requirePermission(p, "FINANCE");
        return audit.findByActionInOrderByAtDesc(PAYMENT_ALERT_ACTIONS).stream()
                .limit(50)
                .map(e -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", e.getId());
                    m.put("action", e.getAction());
                    m.put("studentId", e.getTargetId());
                    m.put("details", e.getDetails());
                    m.put("at", e.getAt());
                    return m;
                }).toList();
    }

    private static Map<String, Object> ref(Student s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", s.getId());
        m.put("name", s.getName());
        m.put("grade", ParentDataService.gradeOf(s));
        m.put("section", s.getSection());
        m.put("rollNumber", s.getRoll());
        m.put("admissionNo", s.getAdmissionNumber());
        return m;
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> search(SchoolPrincipal p, String query) {
        GovernanceService.requirePermission(p, "FINANCE");
        String q = query == null ? "" : query.trim().toLowerCase();
        String today = ParentDataService.today();
        Map<String, List<FeeLine>> byStudent = fees.allFeeLinesByStudent(today);
        return students.findAll().stream()
                .filter(s -> q.isEmpty() || s.getName().toLowerCase().contains(q) || s.getAdmissionNumber().toLowerCase().contains(q)
                        || (ParentDataService.gradeOf(s) + "-" + s.getSection()).toLowerCase().equals(q))
                .sorted(Comparator.comparingInt(ParentDataService::gradeOf).reversed().thenComparing(Student::getSection).thenComparing(Student::getRoll))
                .map(s -> {
                    long[] sums = fees.summarizeLines(byStudent.getOrDefault(s.getId(), List.of()));
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("student", ref(s));
                    m.put("outstanding", sums[0]);
                    m.put("overdue", sums[1]);
                    return m;
                }).toList();
    }

    private Student student(String id) {
        return students.findById(id == null ? "" : id).orElseThrow(() -> Teaching.denied("Student not found in this school."));
    }

    @Transactional(readOnly = true)
    public Map<String, Object> account(SchoolPrincipal p, String studentId) {
        GovernanceService.requirePermission(p, "FINANCE");
        Student s = student(studentId);
        var pays = fees.paymentsFor(s);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("student", ref(s));
        m.put("summary", fees.summaryFor(s));
        m.put("payments", pays.payments());
        m.put("refunds", pays.refunds());
        return m;
    }

    @Transactional
    public Object recordCash(SchoolPrincipal p, String studentId, long amount, String note) {
        GovernanceService.requirePermission(p, "FINANCE");
        Student s = student(studentId);
        if (amount <= 0) throw Teaching.rule("BAD_AMOUNT", "Enter the amount received.");
        List<FeeLine> lines = fees.feeLines(s.getId(), ParentDataService.today());
        long outstanding = lines.stream().mapToLong(FeeLine::outstanding).sum();
        if (outstanding <= 0) throw Teaching.rule("NOTHING_DUE", "Nothing is outstanding for this student.");
        if (amount > outstanding) throw Teaching.rule("BAD_AMOUNT", "Amount is more than the outstanding balance. Do not collect extra.");
        List<Allocation> alloc = ParentDataService.allocate(lines, amount);
        String school = t.school();
        String n = note == null ? "" : note.trim();
        FeePayment pay = payments.save(FeePayment.builder().id("PAY-" + school + "-" + UUID.randomUUID().toString().substring(0, 8))
                .studentId(s.getId()).amount(amount).method("CASH_AT_OFFICE").providerRef("office-cash" + (n.isEmpty() ? "" : " · " + (n.length() > 80 ? n.substring(0, 80) : n)))
                .paidAt(OffsetDateTime.now(ParentDataService.SCHOOL_ZONE).toString()).recordedByStaffId(p.account().getId())
                .receiptNo(fees.nextReceiptNo(school)).mock(false)
                .allocations(new ArrayList<>(alloc.stream().map(a -> new PaymentAllocation(a.chargeId(), a.amount())).toList())).build());
        t.record(p, "FEE_CASH_RECORDED", s.getId(), "Cash " + ParentDataService.inr(amount) + " recorded at office, receipt " + pay.getReceiptNo() + ".", null);
        return fees.view(pay);
    }

    // ---------------------------------------------------------------- reports

    /** Unpaid fees: every student who still owes, most overdue first, with per-class totals. */
    @Transactional(readOnly = true)
    public Map<String, Object> dues(SchoolPrincipal p) {
        GovernanceService.requirePermission(p, "FINANCE");
        String today = ParentDataService.today();
        List<Map<String, Object>> rows = new ArrayList<>();
        Map<String, long[]> byClass = new HashMap<>(); // label -> students, outstanding, overdue
        Map<String, Integer> gradeOf = new HashMap<>();
        Map<String, List<FeeLine>> byStudent = fees.allFeeLinesByStudent(today);
        for (Student s : students.findAll()) {
            List<FeeLine> lines = byStudent.getOrDefault(s.getId(), List.of());
            long outstanding = lines.stream().mapToLong(FeeLine::outstanding).sum();
            if (outstanding <= 0) continue;
            long overdue = lines.stream().filter(FeeLine::overdue).mapToLong(FeeLine::outstanding).sum();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("student", ref(s));
            m.put("outstanding", outstanding);
            m.put("overdue", overdue);
            m.put("parentName", s.getParentName());
            m.put("parentMobile", s.getParentMobile());
            rows.add(m);
            String label = ParentDataService.gradeOf(s) + "-" + s.getSection();
            gradeOf.put(label, ParentDataService.gradeOf(s));
            long[] c = byClass.computeIfAbsent(label, k -> new long[3]);
            c[0]++;
            c[1] += outstanding;
            c[2] += overdue;
        }
        rows.sort(Comparator.comparingLong((Map<String, Object> m) -> (Long) m.get("overdue")).reversed()
                .thenComparing(Comparator.comparingLong((Map<String, Object> m) -> (Long) m.get("outstanding")).reversed()));
        List<Map<String, Object>> classes = byClass.entrySet().stream()
                .sorted(Comparator.comparingInt((Map.Entry<String, long[]> e) -> gradeOf.get(e.getKey())).thenComparing(Map.Entry::getKey))
                .map(e -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("label", e.getKey());
                    m.put("students", e.getValue()[0]);
                    m.put("outstanding", e.getValue()[1]);
                    m.put("overdue", e.getValue()[2]);
                    return m;
                }).toList();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("asOf", today);
        out.put("studentsWithDues", rows.size());
        out.put("totalOutstanding", rows.stream().mapToLong(m -> (Long) m.get("outstanding")).sum());
        out.put("totalOverdue", rows.stream().mapToLong(m -> (Long) m.get("overdue")).sum());
        out.put("classes", classes);
        out.put("students", rows);
        return out;
    }

    /** Day book: every payment received on one school day (India time), with totals by method and by who recorded it. */
    @Transactional(readOnly = true)
    public Map<String, Object> dayBook(SchoolPrincipal p, String date) {
        GovernanceService.requirePermission(p, "FINANCE");
        LocalDate today = LocalDate.parse(ParentDataService.today());
        LocalDate day;
        try {
            day = date == null || date.isBlank() ? today : LocalDate.parse(date.trim());
        } catch (Exception e) {
            throw Teaching.rule("BAD_DATE", "Choose a date.");
        }
        if (day.isAfter(today)) throw Teaching.rule("BAD_DATE", "That date is in the future.");
        Map<String, Student> byId = new HashMap<>();
        students.findAll().forEach(s -> byId.put(s.getId(), s));
        Map<String, String> names = new HashMap<>();
        List<Map<String, Object>> rows = new ArrayList<>();
        Map<String, Long> byMethod = new TreeMap<>();
        Map<String, long[]> byStaff = new LinkedHashMap<>();
        Map<String, String> staffName = new HashMap<>();
        for (FeePayment pay : payments.findAll()) {
            OffsetDateTime at;
            try {
                at = OffsetDateTime.parse(pay.getPaidAt());
            } catch (Exception e) {
                continue;
            }
            if (!at.atZoneSameInstant(ParentDataService.SCHOOL_ZONE).toLocalDate().equals(day)) continue;
            Student s = byId.get(pay.getStudentId());
            String recorder = pay.getRecordedByStaffId();
            String recorderName = recorder == null ? "Parent (online)"
                    : names.computeIfAbsent(recorder, id -> accounts.findById(id).map(UserAccount::getName).orElse(id));
            long amount = pay.getAmount() == null ? 0L : pay.getAmount();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("receiptNo", pay.getReceiptNo());
            m.put("paidAt", pay.getPaidAt());
            m.put("studentId", pay.getStudentId());
            m.put("studentName", s == null ? pay.getStudentId() : s.getName());
            m.put("classLabel", s == null ? "" : ParentDataService.gradeOf(s) + "-" + s.getSection());
            m.put("amount", amount);
            m.put("method", pay.getMethod());
            m.put("recordedBy", recorderName);
            m.put("note", pay.getProviderRef());
            rows.add(m);
            byMethod.merge(pay.getMethod(), amount, Long::sum);
            String key = recorder == null ? "ONLINE" : recorder;
            staffName.put(key, recorderName);
            long[] c = byStaff.computeIfAbsent(key, k -> new long[2]);
            c[0]++;
            c[1] += amount;
        }
        rows.sort(Comparator.comparing(m -> m.get("paidAt").toString()));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("date", day.toString());
        out.put("count", rows.size());
        out.put("total", rows.stream().mapToLong(m -> (Long) m.get("amount")).sum());
        out.put("byMethod", byMethod);
        out.put("byStaff", byStaff.entrySet().stream().map(e -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("name", staffName.get(e.getKey()));
            m.put("count", e.getValue()[0]);
            m.put("total", e.getValue()[1]);
            return m;
        }).toList());
        out.put("payments", rows);
        return out;
    }
}
