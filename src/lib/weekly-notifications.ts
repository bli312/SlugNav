import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import {
  campusTimeZone,
  classReminderPrefix,
  toDeviceWeeklyReminder,
  type WeeklyReminder,
} from "./class-reminders";
import { channelId, prepareNotifications } from "./notifications";

function matches(
  request: Notifications.NotificationRequest,
  reminder: WeeklyReminder,
) {
  const trigger = request.trigger;
  // Older iOS rules have no time zone and must be replaced once.
  let components:
    { weekday?: number; hour?: number; minute?: number } | undefined;
  if (trigger && "type" in trigger) {
    if (Platform.OS === "android" && trigger.type === "weekly")
      components = trigger;
    else if (
      trigger.type === "calendar" &&
      trigger.repeats &&
      "dateComponents" in trigger
    ) {
      const calendar = trigger as Notifications.CalendarNotificationTrigger;
      if (calendar.dateComponents.timeZone === campusTimeZone)
        components = calendar.dateComponents;
    }
  }
  return (
    components?.weekday === reminder.weekday &&
    components.hour === reminder.hour &&
    components.minute === reminder.minute &&
    request.content.title === reminder.title &&
    request.content.body === reminder.body
  );
}

// Serialize native mutations so logout cleanup finishes after any in-flight registration.
let deviceWork: Promise<void> = Promise.resolve();
function onDevice(action: () => Promise<void>): Promise<void> {
  const result = deviceWork.then(action, action);
  deviceWork = result.catch(() => {});
  return result;
}

export function clearOtherAccountReminders(
  userId: string | null,
): Promise<void> {
  return onDevice(async () => {
    if (Platform.OS === "web") return;
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    for (const request of pending) {
      if (
        request.identifier.startsWith(classReminderPrefix) &&
        (!userId ||
          !request.identifier.startsWith(`${classReminderPrefix}${userId}:`))
      ) {
        await Notifications.cancelScheduledNotificationAsync(
          request.identifier,
        );
      }
    }
  });
}

export function syncWeeklyReminders(
  reminders: WeeklyReminder[],
): Promise<void> {
  return onDevice(() => reconcile(reminders));
}

async function reconcile(reminders: WeeklyReminder[]): Promise<void> {
  if (Platform.OS === "web") return;
  await prepareNotifications();
  const pending = await Notifications.getAllScheduledNotificationsAsync();
  const now = new Date();
  const rules =
    Platform.OS === "android"
      ? reminders.map((reminder) => toDeviceWeeklyReminder(reminder, now))
      : reminders;
  const wanted = new Map(rules.map((rule) => [rule.identifier, rule]));
  const unchanged = new Set<string>();
  for (const request of pending) {
    if (!request.identifier.startsWith(classReminderPrefix)) continue;
    const reminder = wanted.get(request.identifier);
    if (reminder && matches(request, reminder))
      unchanged.add(request.identifier);
    else
      await Notifications.cancelScheduledNotificationAsync(request.identifier);
  }
  for (const reminder of rules) {
    if (unchanged.has(reminder.identifier)) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: reminder.identifier,
      content: { title: reminder.title, body: reminder.body, sound: "default" },
      trigger: {
        weekday: reminder.weekday,
        hour: reminder.hour,
        minute: reminder.minute,
        ...(Platform.OS === "ios"
          ? {
              type: Notifications.SchedulableTriggerInputTypes.CALENDAR,
              timezone: campusTimeZone,
              repeats: true,
            }
          : {
              type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
              channelId,
            }),
      },
    });
  }
  const retained = await Notifications.getAllScheduledNotificationsAsync();
  const own = retained.filter((request) =>
    request.identifier.startsWith(classReminderPrefix),
  );
  if (
    own.length !== wanted.size ||
    own.some(
      (request) =>
        !wanted.has(request.identifier) ||
        !matches(request, wanted.get(request.identifier)!),
    )
  ) {
    throw new Error(
      "The device could not retain all requested class reminders.",
    );
  }
}
