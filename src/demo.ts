// `npm run demo` — the whole story in one command, so nobody has to type curl.
//
// Seeds the export, starts the real server on a spare port, and walks the six
// things the front desk actually does. Every line printed is a live HTTP response.

import { seed } from './seed.ts';
import { createApp } from './server.ts';
import { prisma, now } from './lib/prisma.ts';

const PORT = 3301;
const base = `http://localhost:${PORT}`;

type Call = { method: string; path: string; body?: unknown };

async function call({ method, path, body }: Call) {
  const res = await fetch(base + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as any };
}

const rule = (title: string) => {
  console.log(`\n${title}`);
  console.log('-'.repeat(78));
};

/** Prints the outcome next to what the brief expects, so a wrong answer is obvious. */
async function step(label: string, expect: string, c: Call, show: (r: any) => string) {
  const { status, json } = await call(c);
  console.log(`${label}\n  expected: ${expect}\n  got:      ${status}  ${show(json)}`);
}

const violations = (j: any) => (j.violations ?? []).map((v: any) => v.rule).join(', ');
const withIds = (j: any) =>
  (j.violations ?? [])
    .map((v: any) => `${v.rule}${v.conflictingIds.length ? ` (in the way: ${v.conflictingIds.join(', ')})` : ''}`)
    .join('; ');

async function main() {
  console.log(`Pinned "now": ${now().toISOString()} — Friday 2026-03-06 09:00 in Da Nang.\n`);

  await seed();

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = createApp().listen(PORT, () => resolve(s));
  });

  rule('1 · THE SAME MISTAKES, REFUSED THIS TIME');

  await step(
    'A second lesson for T1 at 09:00 on the 10th (what L033/L034 already did)',
    '409 tutor_double_booked',
    {
      method: 'POST',
      path: '/bookings',
      body: { date: '2026-03-10', start_time: '09:00', duration_min: 60, student: 'New Student', tutor_id: 'T1', room_id: 'R4' },
    },
    withIds,
  );

  await step(
    'A lesson on Monday the 9th (what L032 already did)',
    '409 centre_closed',
    {
      method: 'POST',
      path: '/bookings',
      body: { date: '2026-03-09', start_time: '10:00', duration_min: 60, student: 'New Student', tutor_id: 'T2', room_id: 'R5' },
    },
    violations,
  );

  await step(
    "A seventh booking for T1 on the Friday (Mai's 'when she is desperate')",
    '409 tutor_daily_limit',
    {
      method: 'POST',
      path: '/bookings',
      body: { date: '2026-03-06', start_time: '22:00', duration_min: 60, student: 'New Student', tutor_id: 'T1', room_id: 'R5' },
    },
    violations,
  );

  await step(
    'Putting a student who is already booked into a second room',
    '409 student_double_booked',
    {
      method: 'POST',
      path: '/bookings',
      body: { date: '2026-03-04', start_time: '09:00', duration_min: 60, student: 'Le Minh Chau', tutor_id: 'T1', room_id: 'R5' },
    },
    withIds,
  );

  rule('2 · THE EXAM PAIR IS ALLOWED — AND CAPPED AT TWO');

  const pair = (student: string) => ({
    method: 'POST',
    path: '/bookings',
    body: { date: '2026-03-07', start_time: '16:00', duration_min: 60, student, tutor_id: 'T2', room_id: 'R5', pair_id: 'EXAM-A', note: 'half price' },
  });

  await step('First student of the pair', '201 created', pair('Pair One'), (j) => j.booking.id);
  await step('Second student, same tutor, same room, same slot', '201 created', pair('Pair Two'), (j) => j.booking.id);
  await step('A third student on the same pair', '409 pair_too_large', pair('Pair Three'), violations);

  rule('3 · CANCELLING: THE FOUR-HOUR WINDOW DECIDES WHO PAYS');

  await step(
    'L018 starts right now — inside the window',
    'late, charged in full, tutor still paid',
    { method: 'POST', path: '/bookings/L018/cancel', body: { reason: 'family called' } },
    (j) => `late=${j.late} charge=${j.charge} tutor_paid=${j.tutorPaid} notice=${j.hoursNotice}h frees_slot=${j.frees_slot}`,
  );

  await step(
    'L030 is tomorrow afternoon — well outside it',
    'not late, no charge',
    { method: 'POST', path: '/bookings/L030/cancel', body: { reason: 'exam clash' } },
    (j) => `late=${j.late} charge=${j.charge} notice=${j.hoursNotice}h`,
  );

  rule('4 · MOVING A LESSON NEVER OVERWRITES WHAT THE TUTOR WAS TOLD');

  const moved = (j: any) =>
    `${j.moved_from.id} (${j.moved_from.start_time}) -> ${j.booking.id} (${j.booking.start_time}), ` +
    `superseded_by=${j.moved_from.superseded_by}, tutor_must_be_told=${j.tutor_must_be_told}`;

  await step(
    'Move L034 off next week\'s clash, onto T2 in R4',
    '201, old row kept and superseded; the 10th is not settled yet, so no urgent message',
    { method: 'POST', path: '/bookings/L034/move', body: { tutor_id: 'T2', room_id: 'R4' } },
    moved,
  );

  await step(
    'Move L022, which is today — the tutor already has their day',
    '201, and tutor_must_be_told=true',
    { method: 'POST', path: '/bookings/L022/move', body: { start_time: '14:00' } },
    moved,
  );

  rule('5 · THE OWNER OPENS THE LAPTOP AND SEES A DAY');

  const { json: day } = await call({ method: 'GET', path: '/schedule?date=2026-03-04' });
  for (const t of day.tutors) {
    console.log(`${t.tutor_id}  ${t.count} lesson(s)`);
    for (const b of t.bookings) {
      const tags = [b.pair_id ? 'exam pair' : '', ...b.flags].filter(Boolean).join(', ');
      console.log(`   ${b.start_time}-${b.end_time}  ${b.student.padEnd(16)} ${b.room_id}  ${tags && `<- ${tags}`}`);
    }
  }
  console.log('\nThe two 11:00 lessons are the deliberate pair. The two 09:00 lessons are the');
  console.log('accident: one student, two tutors. Same shape in a spreadsheet, different things here.');

  rule('6 · WHAT MOVED SINCE THE 16:00 CUT-OFF');

  const { json: changes } = await call({
    method: 'GET',
    path: `/changes?since=${encodeURIComponent('2026-03-05T16:00:00+07:00')}`,
  });
  for (const c of changes.changes) {
    console.log(`${c.kind.padEnd(9)} ${c.id}  ${c.date} ${c.start_time}  ${c.student.padEnd(16)} after_cut_off=${c.after_cut_off}`);
  }
  console.log('\nThat is the tutor\'s question answered: which message is real, and which of');
  console.log('these landed after they were already told what tomorrow looked like.\n');

  server.close();
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
