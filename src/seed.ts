// Loads the front-desk export verbatim, then audits it.
//
// Load first, judge second. The rows are what the centre actually ran that week;
// a loader that rejected them would be telling the client their history is wrong.
// Imported rows carry source = 'import' so the database's slot constraints do not
// fight the past — everything created through the API is checked properly.

import { readFileSync } from 'node:fs';
import { prisma, now } from './lib/prisma.ts';
import { parseHHMM, minutesToHHMM } from './lib/time.ts';
import { auditAll, cancellationOutcome, endMin, type BookingLike } from './rules.ts';

const ROOM_COUNT = 6; // the brief says six rooms; the export only ever uses three

// The spreadsheet does not record when a row was written, only when it was
// cancelled. Invented signal, flagged in DECISIONS.md: imported rows are stamped
// just before the seed week opens, so /changes shows what moved *since* the
// import rather than replaying the whole spreadsheet as if it were news.
const IMPORTED_AT = new Date('2026-03-02T18:00:00+07:00');

type Row = Record<string, string>;

/** Minimal CSV reader: no quoted fields in this export, and extra commas fold into the last column. */
function readCsv(path: string): Row[] {
  const [header, ...lines] = readFileSync(path, 'utf8').trim().split(/\r?\n/);
  const cols = header!.split(',');
  return lines.map((line) => {
    const cells = line.split(',');
    const tail = cells.slice(cols.length - 1).join(',');
    const values = [...cells.slice(0, cols.length - 1), tail];
    return Object.fromEntries(cols.map((c, i) => [c, (values[i] ?? '').trim()]));
  });
}

/**
 * The receptionist's exam pairs arrive as two rows with the same tutor, room and
 * slot and a "half price" note. Nothing in the export marks them as intentional,
 * so this is the one place the import interprets rather than copies — it is called
 * out in DECISIONS.md rather than buried.
 */
function pairKey(r: Row): string | null {
  if (!/exam pair/i.test(r.note ?? '')) return null;
  return `PAIR-${r.date}-${r.start_time}-${r.tutor_id}-${r.room}`;
}

export async function seed({ audit = true }: { audit?: boolean } = {}) {
  const tutors = readCsv('tutors.csv');
  const lessons = readCsv('lessons_export.csv');

  // Idempotent: re-seeding clears this tool's own tables rather than dropping the
  // database, so `npm run seed` is safe to run twice without a scary CLI flag.
  await prisma.booking.deleteMany();
  await prisma.room.deleteMany();
  await prisma.tutor.deleteMany();

  await prisma.tutor.createMany({
    data: tutors.map((t) => ({ id: t.tutor_id!, name: t.tutor_name!, subject: t.subject!, phone: t.phone! })),
  });

  await prisma.room.createMany({
    data: Array.from({ length: ROOM_COUNT }, (_, i) => ({ id: `R${i + 1}` })),
  });

  const rows = lessons.map((r) => ({
    id: r.lesson_id!,
    date: r.date!,
    startMin: parseHHMM(r.start_time!),
    durationMin: Number(r.duration_min),
    student: r.student!,
    tutorId: r.tutor_id!,
    roomId: r.room!,
    status: r.status!,
    cancelledAt: r.cancelled_at ? new Date(r.cancelled_at) : null,
    pairId: pairKey(r),
    source: 'import',
    createdAt: IMPORTED_AT,
    note: r.note ?? '',
  }));

  for (const row of rows) await prisma.booking.create({ data: row });

  console.log(`Loaded ${tutors.length} tutors, ${ROOM_COUNT} rooms, ${rows.length} lessons.\n`);
  if (audit) report(rows);
}

function report(rows: (BookingLike & { note: string; cancelledAt: Date | null })[]) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const describe = (id: string) => {
    const b = byId.get(id)!;
    return `${b.id} ${b.date} ${minutesToHHMM(b.startMin)}-${minutesToHHMM(endMin(b))} ${b.student} / ${b.tutorId} / ${b.roomId}`;
  };

  console.log('WHAT THE WEEK ACTUALLY CONTAINS');
  console.log('-'.repeat(78));

  const violations = auditAll(rows);
  if (!violations.length) console.log('No rule violations found.');
  for (const v of violations) {
    console.log(`[${v.rule}] ${v.message}`);
    console.log(`    ${describe(v.bookingId)}`);
    for (const id of v.conflictingIds) console.log(`    clashes with ${describe(id)}`);
  }

  const pairs = rows.filter((r) => r.pairId);
  if (pairs.length) {
    console.log(
      `\n[allowed] ${pairs.length} rows are exam pairs (deliberate doubles, half price): ${pairs.map((p) => p.id).join(', ')}`,
    );
  }

  console.log('\nCANCELLATIONS AND NO-SHOWS');
  console.log('-'.repeat(78));
  for (const r of rows.filter((x) => x.status !== 'booked')) {
    if (r.status === 'no_show') {
      console.log(`[no_show] ${describe(r.id)} — frees neither the room nor the slot.`);
      continue;
    }
    const o = cancellationOutcome(r.date, r.startMin, r.cancelledAt ?? now());
    console.log(
      `[${o.late ? 'late' : 'in time'}] ${describe(r.id)} — ${o.hoursNotice}h notice, charge ${o.charge}, tutor paid: ${o.tutorPaid}. "${r.note}"`,
    );
  }
  console.log('');
}

// Only when run directly — src/demo.ts imports seed() and drives it itself.
if (process.argv[1]?.endsWith('seed.ts')) {
  seed()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
