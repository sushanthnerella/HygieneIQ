-- When a table's guests last did something, so an abandoned scan can end by itself.
ALTER TABLE "TableSession" ADD COLUMN "lastActiveAt" DATETIME;
-- Last working day, so the final month can be paid.
ALTER TABLE "Staff" ADD COLUMN "leftOn" TEXT NOT NULL DEFAULT '';
-- Hours typed in by the manager for a day without check-in times.
ALTER TABLE "Attendance" ADD COLUMN "workedMin" INTEGER;
