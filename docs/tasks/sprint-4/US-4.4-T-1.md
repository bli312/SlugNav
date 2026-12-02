---
id: US-4.4-T-1
story: US-4.4
sprint: 4
assignee: Noah
estimate_hours: 6
---

# View saved classes in a weekly calendar

## Description

Serves US-4.4 and task [4.4.1 / #117](https://github.com/bli312/SlugNav/issues/117), estimated at 3 SP. Let students view their saved classes as a weekly timetable or a list. This task covers viewing; editing the schedule from the calendar belongs to 4.4.2. Dated weeks, calendar imports, and term/holiday exceptions are out of scope.

## Specs

- On `/classes` (`src/components/classes/class_list/ClassListScreen.tsx`), **My schedule** opens in **Calendar view**, with **List view** as the other option. Both views show the signed-in student's saved catalog and manual classes.
- The calendar shows Monday–Sunday columns and an hourly time axis. It adapts to the available screen width so all seven day columns and their headings remain visible on phone and desktop layouts, without horizontal scrolling or clipping. Vertical scrolling is allowed to see the full time range. Do not add scrolling instructions.
- The default time range is **8 AM–8 PM**. Extend it to include earlier or later saved meetings rather than hiding them. Position each meeting by its weekday, start time, and duration. A Monday/Wednesday class appears on both days; separate meeting times for one class appear separately. Repeated copies of the same weekday within a meeting produce one occurrence on that day.
- Display campus meeting times in **Pacific time**, using 12-hour labels and one concise **Pacific time** label near the calendar. A 9 AM class stays at 9 AM when the device's time zone changes. This is a recurring weekly timetable, not a dated week.
- Each calendar event identifies the class, meeting time, and location. Use the course code when available, otherwise the class name; use **Location TBA** for a missing location. Compact calendar labels may truncate on phones. Selecting an event shows its full class name/code, time, and location in a read-only detail view. List view also shows the full details.
- Overlapping meetings remain individually visible and selectable; one event must not completely cover another. Back-to-back meetings are displayed at their respective times.
- Meetings without a usable weekday or complete start/end time appear under **Time unavailable**, with whatever class and meeting details are known. Classes with no meeting details also appear there. Do not guess times from raw imported text. Invalid weekdays and end times at/before the start are also treated as unavailable. A class with both timed and untimed meetings appears in the appropriate parts of the schedule.
- The existing **Search classes** input filters by course code, class name, instructor, or location, ignoring letter case and surrounding spaces. Changing between Calendar view and List view keeps the same query and matching classes. Clearing the query shows all saved classes again.
- An empty schedule shows **No saved classes yet.** An unmatched search shows **No matching classes.** Preserve the **Loading classes** indicator and **Could not load classes.** error message; a failed load must not be presented as an empty schedule.

## Requirements

- Reuse the existing saved-class data, search behavior, shared UI components, and theme. No new dependencies, database changes, or calendar service.
- Preserve account privacy and existing authentication. Use synthetic schedules in tests; do not log or cache private schedules.
- Calendar events and their details are read-only. Do not add editing, removal, dragging, or resizing controls to the calendar. Preserve existing class-management behavior outside the calendar.
- Review and agree on the acceptance tests before implementation. Every criterion below must have a committed test whose name starts with `US-4.4-T-1`, as required by the course instructions. Keep existing tests passing.
- Run the existing typecheck, lint, test, coverage, and build checks. Verify the layout at phone and desktop widths; record manual checks separately from automated tests.

## Acceptance criteria

1. My schedule initially displays the signed-in student's saved classes in Calendar view.
2. All seven weekday columns and their headings remain visible within the available screen width on phone and desktop layouts, without horizontal scrolling or clipping.
3. Each valid saved meeting appears on the correct weekday at a position and height corresponding to its start time and duration, including weekend and multiple-day meetings.
4. The displayed time range covers at least 8 AM–8 PM and includes the full duration of every timed meeting.
5. Meeting times remain in Pacific time when the device time zone changes.
6. Every timed event provides its full class, time, and location details, including when its calendar label is truncated or its location is missing.
7. Overlapping meetings remain individually visible and selectable.
8. Classes with missing or invalid meeting times remain visible under Time unavailable without invented calendar events.
9. Search produces the same matching classes in both views and retains its query when switching views.
10. A successfully loaded empty schedule with no search query shows No saved classes yet.
11. A search with no matching saved classes shows No matching classes.
