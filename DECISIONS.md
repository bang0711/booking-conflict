# Decisions

Time box: 2.5 hours. Pinned "today" for everything that asks: **Friday 2026-03-06 09:00 (+07:00)** —
a teaching day inside the seed week, and the day tutor T1 is over the daily limit.

---

## 1 · Reading the situation

### First thing found: the brief does not survive copy and paste

The PDF is set in a custom typeface and says so in its own banner. Extracting the text
(`pdftotext`) produces fluent, plausible, **wrong** prose — including different numbers. Read from
the rendered page against the extracted text:

| Rendered (used here) | What a paste says |
| --- | --- |
| six rooms | seven rooms |
| Tuesday–Sunday, closed Monday | Friday–Sunday, closed Thursday |
| max **6** bookings per tutor per day | 7 bookings |
| free cancellation up to **4** hours | 9 hours |
| cut-off **16:00** | 17:55 |

Every rule in this repo is taken from the rendered pages. Worth saying out loud because an assistant
pointed at the file rather than the page would have built the wrong centre, confidently.

### Questions for the owner, and what each answer changes

**Q1 — The exam pair: rule or exception?** The receptionist deliberately books two students with one
tutor in one room and slot, half price, "most weeks". The owner says a double booking means the
system is broken. Both are in the same brief.
*If it is a real product:* it needs a first-class shape — the pair, its price, and a cap (built this
way). *If it is Mai improvising:* delete `pairId`, hard-reject, and the centre loses revenue it is
currently earning. **Everything else in the model is stable under either answer; this one is not**,
which is why it is first.

**Q2 — Is the 6-a-day limit a wall or a warning?** Mai breaks it "when she is desperate" and the
owner wants it enforced. Enforced literally, the 7th booking is refused and a family is turned away
at the counter. *If it is a wall:* today's behaviour (409). *If it is a warning:* the same check
returns a soft flag and an override with a name attached — about twenty lines, but the schema needs
an `override_by` column, so it is worth knowing now.

**Q3 — Who pays when the tutor cancels?** The 4-hour rule is written for families. Row L017 is
cancelled 1h20m out with the note "tutor sick" — the rule as written charges the family in full for
the centre's own failure. The code deliberately computes the *timing* and stays silent on the
*reason*, so this can become policy without a rewrite.

**Q4 — Six rooms, three in the data.** The export only ever uses R1–R3. Are the other three real,
shared with the bakery, or gone? It sets how much room contention is real and whether "no room free"
is a normal answer.

**Q5 — What are the opening hours, exactly?** "Mid-morning to mid-evening" is not a number. The data
runs 09:00 to 21:30. **No opening-hours rule is enforced** rather than invent a boundary that would
mark real rows as violations — see the assumption list.

**Q6 — What actually reaches the tutor?** The tool records that a change happened after the cut-off.
Whether Mai's WhatsApp message is generated from that, or she keeps typing it, decides whether the
next week's work is a message queue or a printable day sheet.

### Where the brief argues with itself

1. **Owner vs receptionist on double booking** (Q1). Reading taken: the owner is describing the
   *accidental* clash — a family that turned up and nobody knew. A deliberate, priced, two-student
   pair is a different object that happens to look identical in a spreadsheet. So: pairs are
   representable, capped at two, and never implicit. A booking is only a pair if somebody said so.
2. **"Never again" vs "Mai breaks the limit when desperate"** (Q2). Reading taken: hard-enforce, and
   make the refusal message say exactly which lessons are in the way, so overriding is a conversation
   rather than a silent edit.
3. **"The rows are what the centre actually ran" vs rules the rows break.** Reading taken: history
   loads verbatim. A schema that cannot hold the past is not a schema, it is an opinion. Imported
   rows are marked `source = 'import'`; the database's slot constraints apply to `source = 'api'`,
   so today's mess is visible and tomorrow's is impossible.

### Assumptions invented (all flagged in code)

- **Lesson identity is (tutor, room, time)**; students are free text, exactly as in the spreadsheet.
  No student table — a student ID would be an invented signal, and duplicate-name detection is a real
  problem this tool cannot solve in 2.5 hours.
- **Overlap is half-open**: 09:00–10:00 does not clash with a 10:00 start. Nobody said so; it is the
  only reading that lets a room run back-to-back lessons.
- **Timezone is Asia/Ho_Chi_Minh, fixed +07:00, no DST.** Bookings store a local date and
  minutes-from-midnight, not an instant: Mai books "Friday 14:00", and that must not drift.
- **Imported rows are stamped `created_at = 2026-03-02 18:00`**, just before the week opens. The
  export has no creation timestamp, and without one every historical row looks like a change that
  happened moments ago.
- **Exam pairs are recognised on import** from a matching tutor/room/slot plus a "half price" note.
  This is the one place the importer interprets rather than copies, so it is isolated in one function.
- **No opening-hours rule** (Q5).

---

## 2 · What to build

What this tool could be, one line each:

1. **Conflict-safe booking** — refuse writes that double-book a tutor, room or student, or break a
   centre rule.
2. **Today's sheet** — one screen per day, per tutor: the owner's "open the laptop and see today".
3. **Cancellation and charging** — apply the 4-hour rule, mark who pays and who is paid.
4. **Change log after the cut-off** — what moved since 16:00, so tutors know which message is real.
5. **Tutor messaging** — generate the WhatsApp day message and the corrections.
6. **Load and utilisation** — who is overworked, which rooms are idle, where the next slot is.
7. **Handover of Mai** — the sheet's tacit rules written down as data anybody can query.

**Built: 1 — conflict-safe booking**, with the day view (2) and the change feed (4) as thin reads
over the same data, because they cost almost nothing once the model is right and they are how you
*see* that 1 is working.

Why it beats the others: everything else is downstream of the data being true. Charging the wrong
family (3) is an argument; messaging a clash (5) forwards the error faster; a utilisation report over
contradictory data (6) is fiction. And the deadline is not the interview, it is **Mai leaving in
eight weeks**. What cannot be handed over is her private knowledge that some rows are impossible.
Writing that into a schema and a 409 is the transferable part. The seed week already contains four
real conflicts and a Monday booking, so this is not a hypothetical.

**Left broken, deliberately:** pricing and invoicing (the API says `charge: full`, not an amount);
WhatsApp/messaging of any kind; tutor payroll; multi-week capacity planning; authentication (single
trusted front desk); students as entities; and any UI — this is an API plus a seed report.

---

## 3 · Design

### Data model (the part this feature needs)

`Tutor`, `Room`, `Booking`. The booking carries `date` + `startMin` + `durationMin` (local wall
clock), `student`, `tutorId`, `roomId`, `status` (`booked` | `cancelled` | `no_show`), `cancelledAt`,
`supersededById`, `pairId`, `source` (`import` | `api`).

Two shapes are doing the real work:

- **`status` + `supersededById` together decide whether a row holds its slot.** A cancelled lesson
  frees the room and the slot; a **no-show frees neither** (the brief is explicit, and it is the kind
  of rule that gets silently lost in an `isActive` boolean); a superseded row stops holding anything.
- **`pairId`** makes the receptionist's exam pair a thing the schema knows about, capped at two,
  instead of a clash the code has to guess about.

### A booking cancelled or moved after the tutor was told

**Nothing is ever edited in place.** A move writes a *new* row and points the old one at it via
`supersededById` (unique, so a row can be superseded only once). A cancellation sets `status` and
`cancelledAt` and keeps everything else. The history is therefore append-only and readable: the first
message the tutor got is still there, next to the correction that replaced it.

`GET /changes?since=` reads that history back and marks each entry `after_cut_off`, which is the
tutor's actual question — *which of these three messages is real* — answered from data rather than
from Mai's memory. `POST /bookings/:id/move` returns `tutor_must_be_told: true` when the change lands
after 16:00 for tomorrow, or at any time for today.

### Which rules live in the database, which in code

**In the database** (`prisma/migrations/0001_init/migration.sql`, hand-edited — Prisma's schema
language cannot express either CHECK constraints or partial indexes):

- `duration_min IN (60, 90)`, `status IN (...)`, `source IN (...)`, `start_min` inside a day.
- `(status = 'cancelled') = (cancelled_at IS NOT NULL)` — the iff, so "was this a late cancellation?"
  is always answerable.
- Foreign keys to tutors and rooms; `superseded_by` unique.
- Partial unique indexes: one live lesson per `(tutor, date, start_min)` and per
  `(room, date, start_min)`, `WHERE status <> 'cancelled' AND superseded_by IS NULL AND source =
  'api' AND pair_id IS NULL`.

These are the rules that are true of a row on its own, plus the one clash SQLite can actually index.
They hold even if a future script writes to the file directly, which is the whole point — the next
person to help Mai will reach for the database before they read this file.

**In code** (`src/rules.ts`): everything that compares rows — interval overlap (10:30–12:00 against
11:00–12:00 cannot be an index lookup), the 6-a-day count, closed Monday, the pair cap, the 4-hour
cancellation window. All of it runs inside the same transaction as the write, so check-then-insert
cannot interleave with a second request.

The split is deliberate and, honestly, imperfect: a Postgres deployment would push overlap into the
database as an exclusion constraint (`tstzrange` + `EXCLUDE USING gist`) and delete half of
`rules.ts`. SQLite cannot, so the rules live in one pure module that both the API and the import
audit call — if they could drift, the audit would stop being evidence.

### API surface

| Endpoint | Does |
| --- | --- |
| `POST /bookings` | Creates, or **409** with `violations: [{rule, message, bookingId, conflictingIds}]` |
| `POST /bookings/:id/cancel` | Cancels; returns `late`, `charge`, `tutorPaid`, `hoursNotice` |
| `POST /bookings/:id/move` | Supersedes and re-checks; returns both rows and `tutor_must_be_told` |
| `GET /schedule?date=` | The day, grouped by tutor, each lesson carrying any rule it breaks |
| `GET /changes?since=` | What moved, and whether it moved after the cut-off |

The 409 names the conflicting lesson IDs. A refusal that just says "conflict" moves the argument to
the phone; one that says "L033, 09:00, Le Minh Chau" ends it.

Express, four layers, each allowed to know less than the one above it: `app.ts` is middleware and
nothing else, `*.route.ts` are plain functions that translate HTTP, `*.service.ts` are classes that
own the rules and the transaction, and `rules.ts` imports nothing. The services throw
`ConflictError` rather than returning `409`, so the same `BookingService` would work behind a CLI or
a nightly job — the HTTP status is chosen in exactly one middleware.

**Endpoint rejected: `PUT /bookings/:id`.** The obvious REST move, and wrong here. A general update
would let a caller change a lesson's time silently — exactly the failure the tutor describes ("I get
a message, then a correction, and I do not know which one is real"). `move` and `cancel` are narrow,
they always leave a trail, and they are the only two things the front desk actually does. The cost is
that renaming a student or fixing a typo has no endpoint at all; that is a real gap and I would add
`PATCH /bookings/:id/note` before adding a general update.

---

## 4 · Reflection

**With another week.** (a) The day sheet as HTML, not JSON — the owner asked to *see* today, and the
API is currently a thing only a developer can open. (b) The tutor message generated from
`/changes`, since the record already exists and the sending is the missing half. (c) The override
path from Q2, with a name against it. (d) Postgres and a real exclusion constraint, moving overlap
out of application code.

**What is weak.**
- Overlap checking loads the whole day and compares in memory. Fine at 34 rows a week and fine at
  200 families; it is O(n²) per day and I would not ship it at ten times the size without an index.
- The importer's exam-pair heuristic reads a free-text note. It works on this export and would break
  the first week somebody writes "1/2 price".
- `/changes` has no pagination and no `until`.
- Nothing is authenticated. There is one front desk, and I would rather say that than fake a login.
- The tests assert on `rules.ts` and nothing else. `npm run demo` drives every endpoint over real
  HTTP and prints the outcome next to what the brief expects, but printing is not asserting — a
  reviewer catches a regression there, a CI run does not. Turning that script into supertest-style
  route tests is the first thing I would add, and it is mostly mechanical because the services take
  their database and clock as constructor arguments.
- `duration_min IN (60, 90)` is a CHECK constraint, which is honest to today's brief and annoying the
  first time the centre runs a 120-minute mock exam. Deliberate: I would rather it fail loudly than
  quietly accept a duration nobody planned for.

**Where the AI assistant helped.** Claude Code, used throughout — for the rule-engine scaffolding,
the migration SQL, and this document's first draft. Two things it got materially right only because
it was made to check: reading the brief from the *rendered* PDF rather than the poisoned text layer,
and auditing the export against the rules before any code existed, which is where the four conflicts
and the Monday booking came from. Two things I overrode: it reached for a general `PUT` endpoint, and
it wanted a `Student` table with an ID the spreadsheet does not have. Everything here is code I can
explain and would defend line by line.

**A suggestion I threw away.** Auto-resolving conflicts — when a booking clashes, offer the next free
slot for that tutor and room. It demos beautifully. I dropped it because the tool would then be
making the centre's scheduling decisions on ten seconds of context, and the failure mode is a family
moved to Thursday evening because an algorithm found a gap. Mai has 200 families in her head. The
honest job of this tool is to refuse clearly and tell her exactly what is in the way; the deciding
stays with the person who knows which family will actually come.
