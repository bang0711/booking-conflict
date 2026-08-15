# Decisions

Time box: 2.5 hours. Pinned "today" for everything that asks: **Friday 2026-03-06 09:00 (+07:00)** —
a teaching day inside the seed week, and the day tutor T1 is over the daily limit.

---

## 1 · Reading the situation

### Questions for the owner

**Q1 — The exam pair: rule or exception?** The receptionist books two students on one tutor, room and
slot, half price, most weeks. The owner says a double booking means the system is broken.

- Real product → a first-class `pairId`, capped at two. Built this way.
- Mai improvising → delete `pairId`, hard-reject, and the centre loses revenue it earns today.
- Asked first because every other model choice is stable under either answer. This one is not.

**Q2 — Is the 6-a-day limit a wall or a warning?** Mai breaks it "when she is desperate"; the owner
wants it enforced. Enforced literally, the 7th booking turns a family away at the counter.

- A wall → today's behaviour, 409.
- A warning → same check, soft flag plus an override with a name against it. Twenty lines of code,
  but it needs an `override_by` column, so it is worth knowing before the schema is fixed.

**Q3 — Who pays when the tutor cancels?** L017 is cancelled 1h20m out with the note "tutor sick". The
4-hour rule is written for families, so as written it charges the family for the centre's failure.
The code computes the timing and stays silent on the reason, so this can become policy without a
rewrite.

**Q4 — What are the opening hours?** "Mid-morning to mid-evening" is not a number; the data runs
09:00 to 21:30. Until there is a number, no opening-hours rule is enforced — inventing a boundary
would mark real rows as violations.

### Where the brief argues with itself

1. **Owner vs receptionist on double booking.** Reading taken: the owner means the *accidental*
   clash. A deliberate, priced, two-student pair is a different object that looks identical in a
   spreadsheet. Pairs are representable, capped at two, and never implicit — a booking is a pair only
   if somebody said so.
2. **"Never again" vs "Mai breaks the limit when desperate".** Reading taken: hard-enforce, and make
   the refusal name the lessons in the way, so overriding is a conversation rather than a silent
   edit.
3. **"The rows are what the centre actually ran" vs rules those rows break.** Reading taken: history
   loads verbatim. A schema that cannot hold the past is not a schema, it is an opinion. Imported
   rows are marked `source = 'import'`; the slot constraints apply to `source = 'api'`, so today's
   mess stays visible and tomorrow's is impossible.

### Assumptions invented (all flagged in code)

- **Lesson identity is (tutor, room, time)**; students stay free text, as in the spreadsheet. No
  student table — an ID would be an invented signal.
- **Overlap is half-open**: 09:00–10:00 does not clash with a 10:00 start. The only reading that lets
  a room run back-to-back lessons.
- **Timezone is Asia/Ho_Chi_Minh, fixed +07:00.** Bookings store a local date and minutes past
  midnight, not an instant: Mai books "Friday 14:00", and that must not drift.
- **Imported rows are stamped `created_at = 2026-03-02 18:00`.** The export has no creation time, and
  without one every historical row looks like it changed moments ago.
- **Exam pairs are recognised on import** from a matching tutor/room/slot plus a "half price" note —
  the one place the importer interprets rather than copies, isolated in one function.
- **No opening-hours rule** (Q4).
- **Six rooms exist even though the export only ever uses R1–R3.** The brief says six, so the seed
  creates six; whether the other three are real, shared with the bakery, or gone is worth asking, but
  no rule depends on the answer.

---

## 2 · What to build

1. **Conflict-safe booking** — refuse writes that double-book a tutor, room or student, or break a
   centre rule.
2. **Today's sheet** — one day per screen, per tutor: the owner's "open the laptop and see today".
3. **Cancellation and charging** — apply the 4-hour rule, mark who pays and who is paid.
4. **Change log after the cut-off** — what moved since 16:00, so tutors know which message is real.
5. **Tutor messaging** — generate the WhatsApp day message and its corrections.
6. **Load and utilisation** — who is overworked, which rooms are idle, where the next slot is.
7. **Handover of Mai** — the sheet's tacit rules written down as data anybody can query.

**Built: 1**, with the day view (2) and the change feed (4) as thin reads over the same data — they
cost almost nothing once the model is right, and they are how you see that 1 works. No new rules, no
new tables, no new writes: delete both endpoints and feature 1 still works.

Why it wins: everything else is downstream of the data being true. Charging the wrong family (3) is
an argument; messaging a clash (5) forwards the error faster; utilisation over contradictory data (6)
is fiction. And the deadline is not the interview, it is **Mai leaving in eight weeks** — what cannot
be handed over is her private knowledge that some rows are impossible. A schema and a 409 are the
transferable form of that. The seed week already holds four conflicts and a Monday booking, so this
is not hypothetical.

**Left broken, deliberately:** pricing and invoicing (the API says `charge: full`, not an amount);
messaging of any kind; tutor payroll; multi-week capacity planning; authentication (one trusted front
desk); students as entities; any UI.

---

## 3 · Design

### Data model (the part this feature needs)

`Tutor`, `Room`, `Booking`. A booking carries `date` + `startMin` + `durationMin` (local wall clock),
`student`, `tutorId`, `roomId`, `status` (`booked` | `cancelled` | `no_show`), `cancelledAt`,
`supersededById`, `pairId`, `source` (`import` | `api`).

- **`status` + `supersededById` decide whether a row holds its slot.** Cancelled frees the room and
  the slot; a **no-show frees neither**; superseded holds nothing. That distinction is the kind of
  rule an `isActive` boolean silently loses.
- **`pairId`** makes the exam pair something the schema knows about, capped at two, instead of a
  clash the code has to guess at.

### A booking cancelled or moved after the tutor was told

**Nothing is ever edited in place.** A move writes a new row and points the old one at it through
`supersededById` (unique — a row can be superseded once). A cancellation sets `status` and
`cancelledAt` and keeps the rest. History is append-only: the message the tutor already got is still
there, beside the correction that replaced it.

`GET /changes?since=` reads that back and marks each entry `after_cut_off`; `POST /bookings/:id/move`
returns `tutor_must_be_told: true` when the change lands after 16:00 for tomorrow, or at any time for
today.

### Which rules live in the database, which in code

**Database** (`prisma/migrations/0001_init/migration.sql`, hand-edited — Prisma's schema language
expresses neither CHECK constraints nor partial indexes):

- `duration_min IN (60, 90)`, `status IN (...)`, `source IN (...)`, `start_min` inside a day.
- `(status = 'cancelled') = (cancelled_at IS NOT NULL)` — so "was this a late cancellation?" is
  always answerable.
- Foreign keys to tutors and rooms; `superseded_by` unique.
- Partial unique indexes: one live lesson per `(tutor, date, start_min)` and per
  `(room, date, start_min)`, `WHERE status <> 'cancelled' AND superseded_by IS NULL AND source =
  'api' AND pair_id IS NULL`.

Those are the rules true of a row on its own, plus the one clash SQLite can index. They hold even if
a future script writes to the file directly — verified by inserting straight into the file with SQL:
the duplicate slot, the 45-minute lesson and the cancelled row with no `cancelled_at` are all refused
by the database, not by the application.

One limit worth saying out loud: the slot indexes only compare API rows against API rows, so a new
booking cannot collide with an *imported* one at the database level. Code catches that.

**Code** (`src/rules.ts`): everything that compares rows — interval overlap (10:30–12:00 against
11:00–12:00 is not an index lookup), the 6-a-day count, closed Monday, the pair cap, the 4-hour
window. All of it runs in the same transaction as the write, so check-then-insert cannot interleave
with a second request. One pure module serves both the API and the import audit; if they could
drift, the audit would stop being evidence.

### API surface

| Endpoint | Does |
| --- | --- |
| `POST /bookings` | Creates, or **409** with `violations: [{rule, message, bookingId, conflictingIds}]` |
| `POST /bookings/:id/cancel` | Cancels; returns `late`, `charge`, `tutorPaid`, `hoursNotice` |
| `POST /bookings/:id/move` | Supersedes and re-checks; returns both rows and `tutor_must_be_told` |
| `GET /schedule?date=` | The day by tutor, each lesson carrying any rule it breaks |
| `GET /changes?since=` | What moved, and whether it moved after the cut-off |

The 409 names the lessons in the way. A refusal that only says "conflict" moves the argument to the
phone; one that says "L033, 09:00, Le Minh Chau" ends it.

**Endpoint rejected: `PUT /bookings/:id`.** A general update lets a caller change a lesson silently —
the exact failure the tutor describes. `move` and `cancel` are narrow and always leave a trail. The
cost: fixing a typo has no endpoint at all, and I would add `PATCH /bookings/:id/note` before adding
a general update.

---

## 4 · Reflection

**With another week.** The day sheet as HTML rather than JSON — the owner asked to *see* today, and
only a developer can open this. Then the tutor message generated from `/changes`, since the record
exists and only the sending is missing. Then Q2's override path, with a name against it. Then
Postgres and a real exclusion constraint, moving overlap out of application code.

**What is weak.**

- Overlap loads the whole day and compares in memory: O(n²) per day. Fine at 34 rows a week, not at
  ten times the size.
- The importer's exam-pair heuristic reads a free-text note. It breaks the first week somebody writes
  "1/2 price".
- `/changes` has no pagination and no `until`.
- Nothing is authenticated. One front desk — I would rather say that than fake a login.
- The tests assert on `rules.ts` only. `npm run demo` drives every endpoint over real HTTP, but
  printing is not asserting: a reviewer catches a regression there, CI does not. Turning it into
  route tests is mechanical, because the services take their database and clock as arguments.
- `duration_min IN (60, 90)` is a CHECK constraint — honest to today's brief, annoying the first time
  the centre runs a 120-minute mock. Deliberate: fail loudly over quietly accepting a duration nobody
  planned for.

**Where the AI assistant helped.** Claude Code throughout — rule-engine scaffolding, the migration
SQL, this document's first draft. The thing that changed the shape of the work: auditing the export
against the rules before any code existed, which is where the four conflicts and the Monday booking
came from, and why the demo argues from real rows. Two things I overrode: it reached for a general
`PUT`, and it wanted a `Student` table with an ID the spreadsheet does not have.

**A suggestion I threw away.** Auto-resolving conflicts — on a clash, offer the next free slot for
that tutor and room. It demos beautifully. Dropped because the tool would then be making the centre's
scheduling decisions on ten seconds of context, and the failure mode is a family moved to Thursday
evening because an algorithm found a gap. Mai has 200 families in her head. This tool's honest job is
to refuse clearly and say what is in the way; the deciding stays with the person who knows which
family will actually come.
