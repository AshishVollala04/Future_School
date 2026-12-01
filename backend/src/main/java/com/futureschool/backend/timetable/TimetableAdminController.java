package com.futureschool.backend.timetable;

import com.futureschool.backend.auth.AuthFlowException;
import com.futureschool.backend.security.AccessPolicy;
import com.futureschool.backend.security.SchoolPrincipal;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.*;
import java.util.function.Function;

/** Timetable editor for the office (Admin with ACADEMIC_OPS). Rules are in TimetableAdminService. */
@RestController
@Tag(name = "Timetable editor", description = "Bell times and class timetables with teacher clash checks (ACADEMIC_OPS)")
public class TimetableAdminController {

    private final TimetableAdminService timetable;

    public TimetableAdminController(TimetableAdminService timetable) {
        this.timetable = timetable;
    }

    private ResponseEntity<?> run(Authentication auth, Function<SchoolPrincipal, Object> body) {
        try {
            return ResponseEntity.ok(body.apply(AccessPolicy.principal(auth)));
        } catch (AuthFlowException e) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("success", false);
            err.put("error", e.getMessage());
            err.put("code", e.getCode());
            return ResponseEntity.status(e.getStatus()).body(err);
        }
    }

    private static int num(Object v) {
        if (v instanceof Number n) return n.intValue();
        try {
            return v == null ? -1 : Integer.parseInt(v.toString());
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    private static String str(Object v) {
        return v == null ? null : v.toString();
    }

    @GetMapping("/api/office/timetable")
    @Operation(summary = "Bell times and every class with how many periods are filled")
    public ResponseEntity<?> overview(Authentication a) {
        return run(a, timetable::overview);
    }

    @GetMapping("/api/office/timetable/class/{classId}")
    @Operation(summary = "One class's week, its subject teachers, and when those teachers are busy elsewhere")
    public ResponseEntity<?> forClass(Authentication a, @PathVariable String classId) {
        return run(a, p -> timetable.forClass(p, classId));
    }

    @PutMapping("/api/office/timetable/class/{classId}")
    @Operation(summary = "Replace one class's week. Refused as a whole on any teacher clash")
    public ResponseEntity<?> saveClass(Authentication a, @PathVariable String classId, @RequestBody Map<String, Object> b) {
        List<TimetableAdminService.Cell> cells = new ArrayList<>();
        if (b != null && b.get("cells") instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Map<?, ?> m) cells.add(new TimetableAdminService.Cell(num(m.get("day")), num(m.get("period")), str(m.get("subject")), str(m.get("room"))));
            }
        }
        return run(a, p -> timetable.saveClass(p, classId, cells));
    }

    @PutMapping("/api/office/timetable/bell")
    @Operation(summary = "School-wide bell times (HH:MM, 24-hour). Existing periods take the new times")
    public ResponseEntity<?> saveBell(Authentication a, @RequestBody Map<String, Object> b) {
        List<Map<String, String>> periods = new ArrayList<>();
        if (b != null && b.get("periods") instanceof List<?> list) {
            for (Object o : list) {
                Map<String, String> row = new LinkedHashMap<>();
                if (o instanceof Map<?, ?> m) {
                    row.put("start", str(m.get("start")));
                    row.put("end", str(m.get("end")));
                }
                periods.add(row);
            }
        }
        return run(a, p -> timetable.saveBell(p, periods));
    }
}
