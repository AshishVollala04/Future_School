// Timetable editor (ACADEMIC_OPS) and fee reports (FINANCE), mock implementations. Run with: npm run test:services
const SRC = new URL('../../src/', import.meta.url).href;
const mem: Record<string, string> = {};
(globalThis as any).window = { location: { origin: 'http://x' }, localStorage: { getItem: (k: string) => (k in mem ? mem[k] : null), setItem: (k: string, v: string) => { mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; }, key: (i: number) => Object.keys(mem)[i] ?? null, get length() { return Object.keys(mem).length; } } };
const u = (p: string) => SRC + p;
const { timetableAdminService } = await import(u('services/timetableAdminService.ts'));
const { academicsService } = await import(u('services/academicsService.ts'));
const { feeDeskService } = await import(u('services/feeDeskService.ts'));
const { auditService } = await import(u('services/auditService.ts'));
const { staffService } = await import(u('services/staffService.ts'));
const { addDaysISO, todayISO } = await import(u('utils/date.ts'));
let fails = 0;
const check = (n: string, c: boolean, x?: any) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };

const FIN = { schoolId: 'GVS', role: 'ADMIN', userId: 'ACC-L-0002' } as any; // Finance, Admissions, Security, Reports
const OPS = { schoolId: 'GVS', role: 'ADMIN', userId: 'ACC-L-0003' } as any; // Academic ops, Transport, Complaints, Reports
const SARAH = { schoolId: 'GVS', role: 'TEACHER', userId: 'STF-T-0001' } as any;
const cellsOf = (t: any) => t.cells.map((c: any) => ({ day: c.day, period: c.period, subject: c.subject }));

// --- Timetable: permissions
check('finance admin cannot open the timetable editor', ((await timetableAdminService.overview(FIN)) as any).code === 'FORBIDDEN');
check('teacher cannot open the timetable editor', ((await timetableAdminService.overview(SARAH)) as any).code === 'FORBIDDEN');
const ov: any = await timetableAdminService.overview(OPS);
check('ops admin sees bell times and classes', ov.ok && ov.data.bell.length === 6 && ov.data.classes.length >= 3, ov);
check('other school class is not found', ((await timetableAdminService.getClass(OPS, 'SJM-4-B')) as any).code === 'FORBIDDEN');

// --- Timetable: clash refused, nothing changes
const tenA: any = await timetableAdminService.getClass(OPS, 'GVS-10-A');
const maths = tenA.data.subjects.find((s: any) => s.subject === 'Mathematics');
const busy = tenA.data.busy.find((b: any) => b.staffId === maths?.staffId);
check('10-A maths teacher also teaches another class', !!busy, tenA.data.busy);
const withClash = cellsOf(tenA.data).filter((c: any) => !(c.day === busy.day && c.period === busy.period));
withClash.push({ day: busy.day, period: busy.period, subject: 'Mathematics' });
const clash: any = await timetableAdminService.saveClass(OPS, 'GVS-10-A', withClash);
check('teacher in two classes at once is refused', clash.code === 'CLASH' && clash.error.includes(busy.classLabel), clash);
check('unknown subject refused', ((await timetableAdminService.saveClass(OPS, 'GVS-10-A', [{ day: 1, period: 1, subject: 'Astrology' }])) as any).code === 'BAD_SUBJECT');
check('period outside bell refused', ((await timetableAdminService.saveClass(OPS, 'GVS-10-A', [{ day: 1, period: 9, subject: 'English' }])) as any).code === 'BAD_PERIOD');
check('Sunday refused', ((await timetableAdminService.saveClass(OPS, 'GVS-10-A', [{ day: 7, period: 1, subject: 'English' }])) as any).code === 'BAD_DAY');
const same: any = await timetableAdminService.getClass(OPS, 'GVS-10-A');
check('refused saves change nothing', JSON.stringify(same.data.cells) === JSON.stringify(tenA.data.cells));

// --- Timetable: clearing a period reaches the teacher's day
const sci = tenA.data.cells.find((c: any) => c.subject === 'Physical Science');
const sarahTeaches = async () => ((await academicsService.getMyPeriods(SARAH, sci.day)) as any).data.some((p: any) => p.period === sci.period && p.classLabel === '10-A');
check('Sarah teaches that 10-A period', await sarahTeaches());
const cleared: any = await timetableAdminService.saveClass(OPS, 'GVS-10-A', cellsOf(tenA.data).filter((c: any) => !(c.day === sci.day && c.period === sci.period)));
check('clearing a period saves', cleared.ok && cleared.data.cells.length === tenA.data.cells.length - 1, cleared);
check('cleared period is gone from the teacher day', !(await sarahTeaches()));
check('timetable change audited', auditService.list('GVS').some((e: any) => e.action === 'TIMETABLE_UPDATED' && e.targetId === 'GVS-10-A'));
check('restore it', ((await timetableAdminService.saveClass(OPS, 'GVS-10-A', cellsOf(tenA.data))) as any).ok && (await sarahTeaches()));

// --- Bell times
const bell = ov.data.bell.map((b: any) => ({ start: b.start, end: b.end }));
check('fewer periods than in use refused', ((await timetableAdminService.saveBell(OPS, bell.slice(0, 5))) as any).code === 'PERIODS_IN_USE');
check('overlap refused', ((await timetableAdminService.saveBell(OPS, [bell[0], { start: '09:30', end: '10:15' }, ...bell.slice(2)])) as any).code === 'OVERLAP');
check('bad time refused', ((await timetableAdminService.saveBell(OPS, [{ start: '9am', end: '09:45' }, ...bell.slice(1)])) as any).code === 'BAD_TIME');
check('finance admin cannot change bell', ((await timetableAdminService.saveBell(FIN, bell)) as any).code === 'FORBIDDEN');
const newBell = [{ start: '08:50', end: bell[0].end }, ...bell.slice(1)];
const savedBell: any = await timetableAdminService.saveBell(OPS, newBell);
check('bell saved', savedBell.ok && savedBell.data.bell[0].start === '08:50', savedBell);
const firstDay: any = await academicsService.getMyPeriods(SARAH, sci.day);
const p1 = (await timetableAdminService.getClass(OPS, 'GVS-10-A') as any).data.cells.find((c: any) => c.period === 1);
check('every class takes the new bell time', !p1 || (await timetableAdminService.getClass(OPS, 'GVS-10-A') as any).data.bell[0].start === '08:50');
check('teacher day uses the new times', firstDay.data.every((p: any) => p.period !== 1 || p.start === '08:50'), firstDay.data);

// --- Fee reports
check('ops admin cannot read dues', ((await feeDeskService.getDues(OPS)) as any).code === 'FORBIDDEN');
check('ops admin cannot read day book', ((await feeDeskService.getDayBook(OPS)) as any).code === 'FORBIDDEN');
const dues: any = await feeDeskService.getDues(FIN);
check('dues lists only students who owe', dues.ok && dues.data.students.every((s: any) => s.outstanding > 0), dues);
check('dues total adds up', dues.data.totalOutstanding === dues.data.students.reduce((a: number, s: any) => a + s.outstanding, 0));
check('class totals add up', dues.data.classes.reduce((a: number, c: any) => a + c.outstanding, 0) === dues.data.totalOutstanding);
check('most overdue first', dues.data.students.every((s: any, i: number, a: any[]) => i === 0 || a[i - 1].overdue >= s.overdue));
const kavya = dues.data.students.find((s: any) => s.student.id === 'GVS-2028-0117');
const pay: any = await feeDeskService.recordCashPayment(FIN, 'GVS-2028-0117', 1000, 'day book');
const book: any = await feeDeskService.getDayBook(FIN);
const row = book.data.payments.find((p: any) => p.receiptNo === pay.data.receiptNo);
check('today day book has the receipt', book.ok && book.data.date === todayISO() && row?.amount === 1000 && row?.studentName === 'Kavya Reddy', book.data);
check('day book totals add up', book.data.total === book.data.payments.reduce((a: number, p: any) => a + p.amount, 0) && book.data.byMethod.CASH_AT_OFFICE >= 1000);
const after: any = await feeDeskService.getDues(FIN);
check('dues drop after cash', after.data.students.find((s: any) => s.student.id === 'GVS-2028-0117')?.outstanding === kavya.outstanding - 1000);
check('future day book refused', ((await feeDeskService.getDayBook(FIN, addDaysISO(1))) as any).code === 'BAD_DATE');
check('old day book empty', ((await feeDeskService.getDayBook(FIN, '2020-01-01')) as any).data.count === 0);

// --- School overview: fee totals only for the Principal and FINANCE admins
const PRIN = { schoolId: 'GVS', role: 'PRINCIPAL', userId: 'ACC-L-0001' } as any;
const opsOv: any = await staffService.getOverview(OPS);
check('ops admin overview has no fee totals', opsOv.ok && opsOv.data.finance === null && opsOv.data.attendance.classesTotal > 0, opsOv.data?.finance);
check('finance admin overview has fee totals', ((await staffService.getOverview(FIN)) as any).data.finance?.charged > 0);
check('principal overview has fee totals', ((await staffService.getOverview(PRIN)) as any).data.finance?.charged > 0);

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
