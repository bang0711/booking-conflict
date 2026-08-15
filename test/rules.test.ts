// One test per rule, each built from a row that really appears in the export.
// Pure functions, no database: the rules are the thing worth testing, and they
// stay testable because they never touch Prisma.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkBooking,
  auditAll,
  cancellationOutcome,
  isAfterCutOff,
  overlaps,
  TUTOR_DAILY_LIMIT,
  type BookingLike,
} from '../src/rules.ts';
import { parseHHMM } from '../src/lib/time.ts';

const b = (over: Partial<BookingLike> & { id: string }): BookingLike => ({
  date: '2026-03-06',
  startMin: 540,
  durationMin: 60,
  student: 'Le Minh Chau',
  tutorId: 'T1',
  roomId: 'R1',
  status: 'booked',
  pairId: null,
  supersededById: null,
  ...over,
});

const rules = (v: ReturnType<typeof checkBooking>) => v.map((x) => x.rule).sort();

test('a tutor cannot be in two rooms at once (the real L033/L034 clash)', () => {
  const existing = [b({ id: 'L033', date: '2026-03-10', roomId: 'R1' })];
  const candidate = b({ id: 'L034', date: '2026-03-10', roomId: 'R2', student: 'Tran Bao Long' });
  assert.deepEqual(rules(checkBooking(candidate, existing)), ['tutor_double_booked']);
});

test('a student cannot be with two tutors at once (the real L007/L008 clash)', () => {
  const existing = [b({ id: 'L007', date: '2026-03-04', tutorId: 'T3', roomId: 'R3' })];
  const candidate = b({ id: 'L008', date: '2026-03-04', tutorId: 'T2', roomId: 'R2' });
  assert.deepEqual(rules(checkBooking(candidate, existing)), ['student_double_booked']);
});

test('a room holds one lesson at a time, whoever is teaching', () => {
  const existing = [b({ id: 'A', tutorId: 'T2', student: 'Vu Ha My' })];
  const candidate = b({ id: 'B', tutorId: 'T3', student: 'Do Van Kien' });
  assert.deepEqual(rules(checkBooking(candidate, existing)), ['room_double_booked']);
});

test('overlap is half-open: a 09:00-10:00 lesson does not block a 10:00 start', () => {
  assert.equal(overlaps(b({ id: 'A' }), b({ id: 'B', startMin: 600 })), false);
  assert.equal(overlaps(b({ id: 'A', durationMin: 90 }), b({ id: 'B', startMin: 600 })), true);
});

test('an exam pair may share tutor, room and slot; a third student may not', () => {
  const first = b({ id: 'P1', pairId: 'PAIR-1', student: 'Tran Bao Long' });
  const second = b({ id: 'P2', pairId: 'PAIR-1', student: 'Nguyen Thi Ha' });
  assert.deepEqual(checkBooking(second, [first]), []);

  const third = b({ id: 'P3', pairId: 'PAIR-1', student: 'Do Van Kien' });
  assert.deepEqual(rules(checkBooking(third, [first, second])), ['pair_too_large']);
});

test('an exam pair still cannot put the same student in twice', () => {
  const first = b({ id: 'P1', pairId: 'PAIR-1' });
  const same = b({ id: 'P2', pairId: 'PAIR-1' }); // same student name
  assert.deepEqual(rules(checkBooking(same, [first])), ['student_double_booked']);
});

test('the centre is closed on Monday (the real L032 row)', () => {
  const candidate = b({ id: 'L032', date: '2026-03-09', tutorId: 'T3', roomId: 'R3' });
  assert.deepEqual(rules(checkBooking(candidate, [])), ['centre_closed']);
});

test(`a tutor stops at ${TUTOR_DAILY_LIMIT} bookings a day (T1 really had 7 on 2026-03-06)`, () => {
  const existing = Array.from({ length: TUTOR_DAILY_LIMIT }, (_, i) =>
    b({ id: `X${i}`, startMin: 540 + i * 120, roomId: `R${i + 1}`, student: `Student ${i}` }),
  );
  const seventh = b({ id: 'L027', startMin: 1230, roomId: 'R6', student: 'Bui An Nhien' });
  assert.ok(rules(checkBooking(seventh, existing)).includes('tutor_daily_limit'));

  // Six is fine.
  assert.deepEqual(checkBooking(existing[5]!, existing.slice(0, 5)), []);
});

test('a cancelled lesson frees the slot; a no-show does not', () => {
  const cancelled = b({ id: 'A', status: 'cancelled' });
  const noShow = b({ id: 'B', status: 'no_show' });
  const wants = b({ id: 'C', student: 'Someone Else' });

  assert.deepEqual(checkBooking(wants, [cancelled]), []);
  assert.deepEqual(rules(checkBooking(wants, [noShow])), ['room_double_booked', 'tutor_double_booked']);
});

test('a superseded row no longer holds its slot', () => {
  const old = b({ id: 'A', supersededById: 'B' });
  assert.deepEqual(checkBooking(b({ id: 'C', student: 'Someone Else' }), [old]), []);
});

test('cancellation is free at 4 hours and charged inside it (the real L017)', () => {
  const start = { date: '2026-03-05', startMin: 16 * 60 };

  const late = cancellationOutcome(start.date, start.startMin, new Date('2026-03-05T14:40:00+07:00'));
  assert.deepEqual({ late: late.late, charge: late.charge, tutorPaid: late.tutorPaid }, {
    late: true,
    charge: 'full',
    tutorPaid: true,
  });

  const exactlyFour = cancellationOutcome(start.date, start.startMin, new Date('2026-03-05T12:00:00+07:00'));
  assert.equal(exactlyFour.late, false, 'four hours exactly is still free');

  const inTime = cancellationOutcome('2026-03-03', 14 * 60, new Date('2026-03-03T08:15:00+07:00'));
  assert.deepEqual({ late: inTime.late, charge: inTime.charge }, { late: false, charge: 'none' });
});

test('changes to tomorrow after 16:00 are after the cut-off', () => {
  const before = new Date('2026-03-06T15:59:00+07:00');
  const after = new Date('2026-03-06T16:00:00+07:00');
  assert.equal(isAfterCutOff('2026-03-07', before), false);
  assert.equal(isAfterCutOff('2026-03-07', after), true);
  assert.equal(isAfterCutOff('2026-03-08', after), false, 'the day after tomorrow is still open');
  assert.equal(isAfterCutOff('2026-03-06', before), true, 'today was settled yesterday');
});

test('auditing the whole week reports each clash once', () => {
  const rows = [
    b({ id: 'L033', date: '2026-03-10' }),
    b({ id: 'L034', date: '2026-03-10', roomId: 'R2', student: 'Tran Bao Long' }),
  ];
  const found = auditAll(rows);
  assert.equal(found.length, 1);
  assert.equal(found[0]!.bookingId, 'L034');
  assert.deepEqual(found[0]!.conflictingIds, ['L033']);
});

test('start times must be a real clock time', () => {
  assert.equal(parseHHMM('09:30'), 570);
  assert.throws(() => parseHHMM('9:30'));
  assert.throws(() => parseHHMM('25:00'));
});
