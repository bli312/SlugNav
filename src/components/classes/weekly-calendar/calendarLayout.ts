import type { Class, ClassMeeting } from "../class_list/types.ts";

export const calendarDays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

export type CalendarEvent = {
  key: string;
  item: Class;
  meeting: ClassMeeting;
  day: number;
  start: number;
  end: number;
  column: number;
  columns: number;
};

// Meeting times are campus wall-clock times, not device-local dates.
function minutes(time: string | null | undefined): number | null {
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time))
    return null;
  const [hour, minute, second = 0] = time.split(":").map(Number);
  return hour * 60 + minute + second / 60;
}

export function formatCalendarTime(time: number): string {
  const hour = Math.floor(time / 60) % 24;
  return `${hour % 12 || 12}:${String(Math.floor(time % 60)).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

function arrangeOverlaps(events: CalendarEvent[]) {
  events.sort((a, b) => a.start - b.start || a.end - b.end);
  let group: CalendarEvent[] = [];
  let ends: number[] = [];
  let groupEnd = 0;
  const finishGroup = () => {
    for (const event of group) event.columns = ends.length;
  };
  for (const event of events) {
    if (event.start >= groupEnd) {
      finishGroup();
      group = [];
      ends = [];
    }
    const freeColumn = ends.findIndex((end) => end <= event.start);
    event.column = freeColumn === -1 ? ends.length : freeColumn;
    ends[event.column] = event.end;
    group.push(event);
    groupEnd = Math.max(groupEnd, event.end);
  }
  finishGroup();
}

export function buildWeeklyCalendar(classes: Class[]) {
  const days: CalendarEvent[][] = calendarDays.map(() => []);
  const unavailable: Class[] = [];
  let startHour = 8;
  let endHour = 20;
  for (const item of classes) {
    if (!item.saved) continue;
    const untimed: ClassMeeting[] = [];
    item.meetings.forEach((meeting, index) => {
      const start = minutes(meeting.startTime);
      const end = minutes(meeting.endTime);
      const weekdays = meeting.daysOfWeek;
      if (
        start === null ||
        end === null ||
        end <= start ||
        !weekdays?.length ||
        weekdays.some((day) => !Number.isInteger(day) || day < 1 || day > 7)
      ) {
        untimed.push(meeting);
        return;
      }
      startHour = Math.min(startHour, Math.floor(start / 60));
      endHour = Math.max(endHour, Math.ceil(end / 60));
      for (const day of new Set(weekdays)) {
        days[day - 1].push({
          key: `${item.id}-${index}-${day}`,
          item,
          meeting,
          day,
          start,
          end,
          column: 0,
          columns: 1,
        });
      }
    });
    if (untimed.length || !item.meetings.length) {
      unavailable.push({ ...item, meetings: untimed });
    }
  }
  days.forEach(arrangeOverlaps);
  return { days, unavailable, startHour, endHour };
}
