# Bright Path — conflict-safe booking

A small API for the Bright Path Learning Centre front desk. It refuses bookings that break the
centre's rules, shows a day at a glance, and keeps a readable trail when something moves after the
tutor was already told.

The reasoning — what was built, what was left out, and why — is in **[DECISIONS.md](DECISIONS.md)**.

## Running it

Requires Node 22.6+ (TypeScript runs directly; there is no build step).

```bash
npm install      # also runs `prisma generate` (postinstall)
npm run demo     # <- start here: migrates, seeds, serves, walks the whole story
npm test         # 14 rule tests; pure functions, no database needed
npm start        # http://localhost:3000, if you would rather poke it yourself
```

Two steps you never have to run by hand:

- **`prisma generate`** runs on `postinstall`, so a fresh clone has a client before anything imports
  it.
- **`prisma migrate deploy`** runs at the front of `demo`, `seed` and `start`, so the database is
  always at the latest migration. There are two: `0001_init` and `0002_drop_unused_indexes`.

Run `npm run demo` (or `npm run seed`) before `npm start` — `start` creates the schema but does not
fill it, and an empty centre is not much of a demonstration.

`npm run demo` is the fastest way to see whether this works. It seeds the export,
starts the real server, and makes live HTTP calls for every rule — printing what the
brief says should happen next to what actually came back, so a wrong answer is obvious
without reading any code:

```
A second lesson for T1 at 09:00 on the 10th (what L033/L034 already did)
  expected: 409 tutor_double_booked
  got:      409  tutor_double_booked (in the way: L033, L034)
...
Move L022, which is today — the tutor already has their day
  expected: 201, and tutor_must_be_told=true
  got:      201  L022 (13:00) -> B0038 (14:00), superseded_by=B0038, tutor_must_be_told=true
```

**Pinned "today": `2026-03-06T09:00:00+07:00`** — Friday of the seed week, the day tutor T1 is over
the daily limit. Nothing reads the real clock. Override with `PINNED_NOW=...` if you want to stand
somewhere else in the week.

Data lives in `dev.db` (SQLite, via Prisma), which is not committed — the migrations and the two CSVs
rebuild it. `npm run seed` is idempotent: run it whenever you want the week back the way it started.

## What the seed prints

`npm run seed` loads the export verbatim and then audits it. Six things in one week:

```
[student_double_booked] Le Minh Chau is already booked at that time.
    L008 2026-03-04 09:00-10:00 Le Minh Chau / T2 / R2
    clashes with L007 2026-03-04 09:00-10:00 Le Minh Chau / T3 / R3
[tutor_daily_limit] Tutor T1 would have 7 bookings on 2026-03-06; the limit is 6.
    L027 2026-03-06 20:30-21:30 Bui An Nhien / T1 / R1
    clashes with L018 ... L026 (six more)
[centre_closed] The centre is closed on Mondays; 2026-03-09 is a Monday.
    L032 2026-03-09 10:00-11:00 Vu Ha My / T3 / R3
[tutor_double_booked] Tutor T1 is already teaching at that time.
    L034 2026-03-10 09:00-10:00 Tran Bao Long / T1 / R2
    clashes with L033 2026-03-10 09:00-10:00 Le Minh Chau / T1 / R1

[allowed] 2 rows are exam pairs (deliberate doubles, half price): L009, L010

[in time] L005 ... 5.75h notice, charge none, tutor paid: false. "family cancelled"
[no_show] L015 ... frees neither the room nor the slot.
[late]    L017 ... 1.33h notice, charge full, tutor paid: true. "tutor sick"
```

That last one is the interesting row: a lesson cancelled inside the 4-hour window, so the rule
charges the family in full — but the note says the *tutor* was sick. The code computes the timing and
stays silent on the reason, because that is a question for the owner, not a decision for me
(DECISIONS.md Q3).

## The API

```bash
curl localhost:3000/health

# Refused: T1 is already teaching at 09:00 on the 10th
curl -X POST localhost:3000/bookings -H 'content-type: application/json' \
  -d '{"date":"2026-03-10","start_time":"09:00","duration_min":60,
       "student":"New Student","tutor_id":"T1","room_id":"R4"}'
# 409
# {"rule":"tutor_double_booked","message":"Tutor T1 is already teaching at that time.",
#  "conflictingIds":["L033","L034"]}

# Refused: Monday
curl -X POST localhost:3000/bookings -H 'content-type: application/json' \
  -d '{"date":"2026-03-09","start_time":"10:00","duration_min":60,
       "student":"New Student","tutor_id":"T2","room_id":"R5"}'
# 409 centre_closed

# Refused: T1 already has six that day
curl -X POST localhost:3000/bookings -H 'content-type: application/json' \
  -d '{"date":"2026-03-06","start_time":"22:00","duration_min":60,
       "student":"New Student","tutor_id":"T1","room_id":"R5"}'
# 409 tutor_daily_limit

# Allowed: an exam pair is two students, one tutor, one room, one slot — and only two
curl -X POST localhost:3000/bookings -H 'content-type: application/json' \
  -d '{"date":"2026-03-07","start_time":"16:00","duration_min":60,
       "student":"Pair One","tutor_id":"T2","room_id":"R5","pair_id":"EXAM-A"}'   # 201
# same again with "Pair Two"                                                      # 201
# a third student on the same pair_id                                             # 409 pair_too_large

# Cancelling: the 4-hour window decides who pays
curl -X POST localhost:3000/bookings/L018/cancel -H 'content-type: application/json' \
  -d '{"reason":"family called"}'
# {"late":true,"charge":"full","tutorPaid":true,"hoursNotice":0,"frees_slot":true}

# Moving never overwrites: a new row, and the old one points at it
curl -X POST localhost:3000/bookings/L034/move -H 'content-type: application/json' \
  -d '{"room_id":"R4","tutor_id":"T2"}'
# 201, moved_from.superseded_by = B0035

curl "localhost:3000/schedule?date=2026-03-04"          # the day, by tutor, clashes flagged
curl "localhost:3000/changes?since=2026-03-05T16:00:00%2B07:00"   # what moved after the cut-off
```

`GET /schedule?date=2026-03-04` on the seeded week shows both sides of the argument in the brief at
once: the exam pair sitting quietly in R1 as a pair, and L007/L008 flagged
`student_double_booked` — the same shape, one deliberate, one an accident.

## Layout

```
prisma/schema.prisma            models; comments explain what is NOT enforced here
prisma/migrations/0001_init/    hand-edited: CHECK constraints + partial unique indexes

src/rules.ts                    the centre's rules; pure functions, no database
src/lib/                        plumbing only
  http.ts                         the error middleware and the 404
  errors.ts                       BadRequest / NotFound / Conflict
  time.ts                         wall clock <-> instant, in one timezone
  prisma.ts                       the client, and the pinned "now"
src/routes/index.ts             mounts the resource routers; the only API index
src/routes/booking/             booking.route.ts | .service.ts | .utils.ts
src/routes/schedule/            schedule.route.ts | .service.ts | .utils.ts

src/seed.ts                     CSV -> database, then the audit above
src/app.ts                      the Express app: middleware, router, error handler
src/server.ts                   listens on a port; nothing else
src/demo.ts                     `npm run demo`: the whole story over real HTTP
test/rules.test.ts              one test per rule, built from rows that really occur
```

Four layers, and each one is allowed to know less than the one above it:

- **`routes/*.route.ts`** are plain functions returning an Express router. They translate HTTP and
  nothing else — read a param, call a service, pick a status code.
- **`routes/*.service.ts`** are classes, because they are the one layer with state and identity:
  `bookings.create(...)`, `schedule.day(...)`. They own the rules and the transaction, and they throw
  `ConflictError` rather than returning `409`, so the same object would work behind a CLI or a
  nightly job.
- **`routes/*.utils.ts`** parse input and shape output for one resource.
- **`rules.ts`** is the centre's policy, importable by anything, dependent on nothing.

`GET /nope` answers with every route the API serves — which is also the quickest way to see that
`PUT /bookings/:id` is missing on purpose.

Runtime dependencies: Express and Prisma. Tests run on `node:test` — fifteen assertions over pure
functions do not need a framework, and the rules are the part worth testing.

Express 5 forwards a rejected promise to the error middleware, so handlers are plain `async`
functions and every refusal a service throws is translated in exactly one place
(`src/lib/http.ts`).

## Notes for whoever reads this next

- The rules are in one file with the brief's wording quoted next to each number. If the centre changes
  its mind about the 4-hour window, there is exactly one line to change.
- `npm run typecheck` runs `tsc --noEmit`; the code is strict-mode clean.
- `npm run demo` exercises the HTTP layer end to end, but it *prints* rather than *asserts*. Real
  route tests are the first gap I would close — see DECISIONS.md §4.
- There is no UI. The brief asks for an API and one endpoint I rejected; a screen would have cost the
  time that went into the rules. `GET /schedule` is the data the owner's "see today" screen would
  render, and `npm run demo` prints it.
