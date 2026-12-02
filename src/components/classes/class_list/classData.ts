import type { Class, ClassMeeting } from "./types.ts";
import { weekdays } from "./manualClass.ts";

export function matchesClass(item: Class, search: string): boolean {
  return [
    item.courseCode,
    item.title,
    item.instructor,
    ...item.meetings.map((meeting) => meeting.location),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .includes(search.trim().toLowerCase());
}

// Update at the start of each quarter; importing future terms must not change the default.
export const CURRENT_TERM = 2268; // Fall 2026

export function termLabel(term: number): string {
  const quarters: Record<number, string> = {
    0: "Winter",
    2: "Spring",
    4: "Summer",
    8: "Fall",
  };
  return `${quarters[term % 10]} ${2000 + Math.floor((term % 1000) / 10)}`;
}

export function classesForTerm(classes: Class[], term: number | null): Class[] {
  return classes.filter(
    (item) => term === null || item.ownerId !== null || item.term === term,
  );
}

export type ClassRow = {
  id: number;
  term: number | null;
  place_id: number | null;
  owner_id: string | null;
  code: string | null;
  name: string;
  instructor_name: string | null;
  location: string | null;
  day_and_time: string | null;
  class_meetings: {
    id: number;
    days_of_week: number[] | null;
    start_time: string | null;
    end_time: string | null;
    location_text: string | null;
  }[];
  user_classes: { user_id: string }[];
};

export function toClass(row: ClassRow): Class {
  const meetings: ClassMeeting[] = [...row.class_meetings]
    .sort((a, b) => a.id - b.id)
    .map((meeting) => ({
      days:
        meeting.days_of_week?.map((day) => weekdays[day - 1]).join(", ") ||
        null,
      time:
        meeting.start_time && meeting.end_time
          ? `${meeting.start_time.slice(0, 5)}–${meeting.end_time.slice(0, 5)}`
          : meeting.start_time
            ? `From ${meeting.start_time.slice(0, 5)}`
            : meeting.end_time
              ? `Until ${meeting.end_time.slice(0, 5)}`
              : null,
      location: meeting.location_text,
      daysOfWeek: meeting.days_of_week,
      startTime: meeting.start_time,
      endTime: meeting.end_time,
    }));

  // Imported classes can have raw meeting text before structured meetings are available.
  if (!meetings.length && (row.day_and_time || row.location)) {
    meetings.push({
      days: null,
      time: row.day_and_time,
      location: row.location,
    });
  }
  return {
    id: String(row.id),
    term: row.term ?? null,
    placeId: row.place_id ?? null,
    ownerId: row.owner_id,
    courseCode: row.code,
    title: row.name,
    instructor: row.instructor_name,
    meetings,
    saved: row.user_classes.length > 0,
  };
}
