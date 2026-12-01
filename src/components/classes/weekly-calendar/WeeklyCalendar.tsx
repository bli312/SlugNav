import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import ClassCard from "../class_list/ClassCard";
import type { Class } from "../class_list/types";
import Sheet from "../../ui/Sheet";
import { colors, typography } from "../../ui/theme";
import {
  buildWeeklyCalendar,
  calendarDays,
  formatCalendarTime,
  type CalendarEvent,
} from "./calendarLayout";

const HOUR_HEIGHT = 72;
const TIME_WIDTH = 44;
const HEADER_HEIGHT = 32;
const timeRange = (event: CalendarEvent) =>
  `${formatCalendarTime(event.start)}–${formatCalendarTime(event.end)}`;

type Props = {
  classes: Class[];
  pendingIds: Set<string>;
  error: string | null;
  onRemove: (item: Class) => void;
};

export default function WeeklyCalendar({
  classes,
  pendingIds,
  error,
  onRemove,
}: Props) {
  const [width, setWidth] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const calendar = buildWeeklyCalendar(classes);
  // Removing a class closes its details without closing another selected class.
  const selected = calendar.days
    .flat()
    .find((event) => event.key === selectedKey);
  const dayWidth = Math.max(0, width - TIME_WIDTH) / 7;
  const height = (calendar.endHour - calendar.startHour) * HOUR_HEIGHT;
  const hours = Array.from(
    { length: calendar.endHour - calendar.startHour + 1 },
    (_, i) => calendar.startHour + i,
  );

  return (
    <View style={styles.content}>
      <Text style={typography.detail}>Pacific time</Text>
      <View
        accessibilityLabel="Weekly calendar"
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={{ height: height + HEADER_HEIGHT + 20 }}
      >
        {hours.map((hour) => (
          <View
            key={hour}
            style={[
              styles.hour,
              {
                top: HEADER_HEIGHT + (hour - calendar.startHour) * HOUR_HEIGHT,
              },
            ]}
          >
            <Text style={styles.hourLabel}>
              {formatCalendarTime(hour * 60).replace(":00", "")}
            </Text>
            <View style={styles.hourLine} />
          </View>
        ))}
        {calendar.days.map((events, index) => (
          <View
            key={calendarDays[index]}
            testID={`calendar-${calendarDays[index]}`}
            style={[
              styles.day,
              { left: TIME_WIDTH + dayWidth * index, width: dayWidth },
            ]}
          >
            <Text
              accessibilityRole="header"
              accessibilityLabel={calendarDays[index]}
              numberOfLines={1}
              style={styles.dayLabel}
            >
              {calendarDays[index].slice(0, 3)}
            </Text>
            <View style={[styles.dayBody, { height }]}>
              {events.map((event) => (
                <Pressable
                  key={event.key}
                  accessibilityRole="button"
                  accessibilityLabel={[
                    event.item.courseCode,
                    event.item.title,
                    calendarDays[index],
                    timeRange(event),
                    event.meeting.location || "Location TBA",
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  onPress={() => setSelectedKey(event.key)}
                  style={[
                    styles.event,
                    {
                      top:
                        ((event.start - calendar.startHour * 60) / 60) *
                        HOUR_HEIGHT,
                      height: ((event.end - event.start) / 60) * HOUR_HEIGHT,
                      left: (event.column * dayWidth) / event.columns,
                      width: Math.max(0, dayWidth / event.columns - 1),
                    },
                  ]}
                >
                  <Text numberOfLines={1} style={styles.eventTitle}>
                    {event.item.courseCode || event.item.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.eventDetail}>
                    {timeRange(event)}
                  </Text>
                  <Text numberOfLines={1} style={styles.eventDetail}>
                    {event.meeting.location || "Location TBA"}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </View>
      {calendar.unavailable.length > 0 && (
        <View style={styles.content}>
          <Text accessibilityRole="header" style={typography.title}>
            Time unavailable
          </Text>
          {calendar.unavailable.map((item) => (
            <ClassCard
              key={item.id}
              item={item}
              view="schedule"
              pending={pendingIds.has(item.id)}
              onPress={() => onRemove(item)}
            />
          ))}
        </View>
      )}
      <Sheet
        visible={!!selected}
        title="Class details"
        subtitle={selected ? calendarDays[selected.day - 1] : undefined}
        closeLabel="Close class details"
        onClose={() => setSelectedKey(null)}
      >
        {selected && (
          <ClassCard
            view="schedule"
            pending={pendingIds.has(selected.item.id)}
            onPress={() => onRemove(selected.item)}
            item={{
              ...selected.item,
              meetings: [
                { ...selected.meeting, days: null, time: timeRange(selected) },
              ],
            }}
          />
        )}
        {error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: 12 },
  error: { ...typography.detail, color: colors.error },
  hour: { position: "absolute", left: 0, right: 0, flexDirection: "row" },
  hourLabel: {
    width: TIME_WIDTH,
    fontSize: 10,
    lineHeight: 14,
    color: colors.muted,
  },
  hourLine: { flex: 1, borderTopWidth: 1, borderColor: colors.border },
  day: { position: "absolute", top: 0, minWidth: 0 },
  dayLabel: {
    height: HEADER_HEIGHT,
    textAlign: "center",
    fontSize: 12,
    lineHeight: 20,
    fontWeight: "600",
    color: colors.text,
  },
  dayBody: { borderLeftWidth: 1, borderColor: colors.border },
  event: {
    position: "absolute",
    overflow: "hidden",
    backgroundColor: colors.secondary,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 4,
    padding: 2,
  },
  eventTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
    color: colors.primary,
  },
  eventDetail: { fontSize: 11, lineHeight: 14, color: colors.text },
});
