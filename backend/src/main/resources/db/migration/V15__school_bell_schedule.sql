-- School bell times (period start/end), edited by an Admin with ACADEMIC_OPS on the timetable screen.
ALTER TABLE schools
    ADD COLUMN IF NOT EXISTS bell_schedule VARCHAR(1000);
