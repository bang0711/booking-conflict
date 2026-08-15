-- Baseline generated with `prisma migrate diff`, then hand-edited to add the
-- CHECK constraints and partial unique indexes that Prisma's schema language
-- cannot express. Everything added by hand is marked HAND-WRITTEN.

-- CreateTable
CREATE TABLE "Tutor" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "phone" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "Room" (
    "id" TEXT NOT NULL PRIMARY KEY
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "date" TEXT NOT NULL,
    "start_min" INTEGER NOT NULL,
    "duration_min" INTEGER NOT NULL,
    "student" TEXT NOT NULL,
    "tutor_id" TEXT NOT NULL,
    "room_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'booked',
    "cancelled_at" DATETIME,
    "superseded_by" TEXT,
    "pair_id" TEXT,
    "source" TEXT NOT NULL DEFAULT 'api',
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    -- HAND-WRITTEN: lessons are sixty or ninety minutes. There is no third kind.
    CONSTRAINT "duration_is_60_or_90" CHECK ("duration_min" IN (60, 90)),
    -- HAND-WRITTEN: the three states the spreadsheet actually records.
    CONSTRAINT "status_is_known" CHECK ("status" IN ('booked', 'cancelled', 'no_show')),
    -- HAND-WRITTEN: a cancelled row carries its cancellation time and a live row
    -- does not. Without this, "was it a late cancellation?" becomes unanswerable
    -- for any row somebody half-updated.
    CONSTRAINT "cancelled_at_iff_cancelled" CHECK (("status" = 'cancelled') = ("cancelled_at" IS NOT NULL)),
    -- HAND-WRITTEN: minutes-from-midnight, inside a real day.
    CONSTRAINT "start_within_day" CHECK ("start_min" >= 0 AND "start_min" < 1440),
    CONSTRAINT "source_is_known" CHECK ("source" IN ('import', 'api')),

    CONSTRAINT "bookings_superseded_by_fkey" FOREIGN KEY ("superseded_by") REFERENCES "bookings" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "bookings_tutor_id_fkey" FOREIGN KEY ("tutor_id") REFERENCES "Tutor" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "bookings_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "Room" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "bookings_superseded_by_key" ON "bookings"("superseded_by");

-- CreateIndex
CREATE INDEX "bookings_date_idx" ON "bookings"("date");

-- CreateIndex
CREATE INDEX "bookings_tutor_id_date_idx" ON "bookings"("tutor_id", "date");

-- CreateIndex
CREATE INDEX "bookings_room_id_date_idx" ON "bookings"("room_id", "date");

-- HAND-WRITTEN: last line of defence for the one conflict SQLite *can* express:
-- the identical start slot. Interval overlap (10:30-12:00 against 11:00-12:00)
-- needs a comparison SQLite cannot index, so src/rules.ts owns that.
--
-- Scoped to source = 'api' so the historical export loads verbatim — the week
-- the centre actually ran contains conflicts, and a schema that cannot hold the
-- past is not a schema, it is an opinion.
--
-- Scoped to pair_id IS NULL because the exam-season pair is a deliberate double
-- booking (DECISIONS.md Q1); rules.ts caps a pair at two.
CREATE UNIQUE INDEX "one_live_lesson_per_tutor_slot"
    ON "bookings" ("tutor_id", "date", "start_min")
    WHERE "status" <> 'cancelled'
      AND "superseded_by" IS NULL
      AND "source" = 'api'
      AND "pair_id" IS NULL;

CREATE UNIQUE INDEX "one_live_lesson_per_room_slot"
    ON "bookings" ("room_id", "date", "start_min")
    WHERE "status" <> 'cancelled'
      AND "superseded_by" IS NULL
      AND "source" = 'api'
      AND "pair_id" IS NULL;
