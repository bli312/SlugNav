import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildWeeklyCalendar,
  formatCalendarTime,
} from "../../src/components/classes/weekly-calendar/calendarLayout.ts";

test("US-4.4-T-1 AC5 keeps campus meeting days and times unchanged across device time zones", () => {
  const original = process.env.TZ;
  try {
    for (const zone of [
      "America/Los_Angeles",
      "America/New_York",
      "Asia/Tokyo",
    ]) {
      process.env.TZ = zone;
      assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, zone);
      const calendar = buildWeeklyCalendar([
        {
          id: "1",
          ownerId: null,
          courseCode: "TEST 1",
          title: "Sample class",
          instructor: null,
          saved: true,
          meetings: [
            {
              days: "Mon",
              time: "09:00–10:00",
              location: null,
              daysOfWeek: [1],
              startTime: "09:00:00",
              endTime: "10:00:00",
            },
          ],
        },
      ]);
      const event = calendar.days[0][0];
      assert.equal(formatCalendarTime(event.start), "9:00 AM");
      assert.equal(formatCalendarTime(event.end), "10:00 AM");
      assert.equal(calendar.days.slice(1).flat().length, 0);
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});
