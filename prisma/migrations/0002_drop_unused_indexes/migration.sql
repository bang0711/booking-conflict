-- Drop two indexes nothing queries.
--
-- The rules load a whole day and compare the rows in memory (src/rules.ts), and
-- both read views do the same, so no query ever filters by tutor_id or room_id.
-- These were written on reflex, not on a measurement.
--
-- The index on (date) stays: every write and both views filter by it, and the
-- table grows by roughly a thousand rows a week.
--
-- Nothing here touches the UNIQUE indexes. Those are not an optimisation -- they
-- are the half of the centre's rules that lives in the database.

DROP INDEX "bookings_tutor_id_date_idx";
DROP INDEX "bookings_room_id_date_idx";
