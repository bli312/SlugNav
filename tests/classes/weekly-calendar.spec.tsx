import React from "react";
import { beforeEach, expect, jest, test } from "@jest/globals";
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
  within,
} from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import ClassListScreen from "../../src/components/classes/class_list/ClassListScreen";
import {
  toClass,
  type ClassRow,
} from "../../src/components/classes/class_list/classData";
import * as classesApi from "../../src/components/classes/class_list/GetClasses";

jest.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ session: { user: { id: "student" } } }),
}));
jest.mock("@/lib/supabase", () => ({ getSupabase: () => ({}) }));
jest.mock("@/providers/reminder-provider", () => ({
  useReminders: () => ({ refresh: async () => true }),
}));
jest.mock("../../src/components/classes/class_list/GetClasses");
const api = jest.mocked(classesApi);

// Synthetic database rows exercise the same conversion as the real class screen.
const meeting = (
  changes: Partial<ClassRow["class_meetings"][number]> = {},
) => ({
  id: 1,
  days_of_week: [1],
  start_time: "09:00:00",
  end_time: "10:00:00",
  location_text: "Sample Hall",
  ...changes,
});
const course = (id = 1, changes: Partial<ClassRow> = {}) =>
  toClass({
    id,
    owner_id: null,
    term: 2268,
    code: `TEST ${id}`,
    name: `Sample class ${id}`,
    instructor_name: "Sample Instructor",
    location: null,
    day_and_time: null,
    class_meetings: [meeting()],
    user_classes: [{ user_id: "student" }],
    ...changes,
  });
const event = (code = "TEST 1", day = "Monday") =>
  screen.getByRole("button", { name: new RegExp(`^${code}, .*${day},`) });
const bounds = (node: ReturnType<typeof event>) =>
  StyleSheet.flatten(node.props.style);
async function show(classes = [course()]) {
  api.getClasses.mockResolvedValue(classes);
  await render(<ClassListScreen />);
  await screen.findByRole("tab", { name: "Calendar view" });
}
async function resize(width: number) {
  await fireEvent(screen.getByLabelText("Weekly calendar"), "layout", {
    nativeEvent: { layout: { width, height: 1000, x: 0, y: 0 } },
  });
}
beforeEach(() => {
  jest.resetAllMocks();
  api.removeClass.mockResolvedValue(undefined);
});

test("US-4.4-T-1 AC1 opens the saved catalog and manual schedule in Calendar view", async () => {
  await show([
    course(),
    course(2, { owner_id: "student" }),
    course(3, { user_classes: [] }),
  ]);
  expect(screen.getByRole("tab", { name: "Calendar view" })).toBeSelected();
  expect(event()).toBeOnTheScreen();
  expect(event("TEST 2")).toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: /^TEST 3,/ }),
  ).not.toBeOnTheScreen();
});

test("US-4.4-T-1 AC2 fits all seven labeled columns to changing available widths", async () => {
  await show();
  for (const width of [288, 398, 992]) {
    await resize(width);
    let previousRight = 0;
    for (const day of [
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ]) {
      expect(screen.getByRole("header", { name: day })).toBeOnTheScreen();
      const column = bounds(screen.getByTestId(`calendar-${day}`));
      expect(column.width).toBeGreaterThan(0);
      expect(column.left).toBeGreaterThanOrEqual(previousRight - 0.001);
      previousRight = column.left + column.width;
      expect(previousRight).toBeLessThanOrEqual(width + 0.001);
    }
  }
});

test("US-4.4-T-1 AC3 places each distinct meeting day at the correct time and duration", async () => {
  await show([
    course(1, {
      class_meetings: [
        meeting({ days_of_week: [1, 3, 1] }),
        meeting({
          id: 2,
          days_of_week: [6, 7],
          start_time: "10:30",
          end_time: "12:00",
        }),
      ],
    }),
  ]);
  await resize(700);
  const monday = bounds(event());
  const saturday = bounds(event("TEST 1", "Saturday"));
  expect(monday.top).toBeGreaterThan(0); // 9 AM is one hour below the 8 AM axis origin.
  expect(monday.height).toBe(monday.top);
  expect(bounds(event("TEST 1", "Wednesday"))).toMatchObject({
    top: monday.top,
    height: monday.height,
  });
  expect(saturday.top).toBe(monday.top * 2.5);
  expect(saturday.height).toBe(monday.height * 1.5);
  expect(bounds(event("TEST 1", "Sunday"))).toMatchObject({
    top: saturday.top,
    height: saturday.height,
  });
  expect(screen.getAllByRole("button", { name: /^TEST 1,/ })).toHaveLength(4);
});

test("US-4.4-T-1 AC4 includes early and late classes and otherwise shows 8 AM to 8 PM", async () => {
  const user = userEvent.setup();
  await show([
    course(),
    course(2, {
      class_meetings: [meeting({ start_time: "07:30", end_time: "08:30" })],
    }),
    course(3, {
      class_meetings: [meeting({ start_time: "20:30", end_time: "21:15" })],
    }),
  ]);
  expect(screen.getByText("7 AM")).toBeOnTheScreen();
  expect(screen.getByText("10 PM")).toBeOnTheScreen();
  await user.type(screen.getByLabelText("Search classes"), "TEST 1");
  expect(screen.getByText("8 AM")).toBeOnTheScreen();
  expect(screen.getByText("8 PM")).toBeOnTheScreen();
  expect(screen.queryByText("7 AM")).not.toBeOnTheScreen();
  expect(screen.queryByText("10 PM")).not.toBeOnTheScreen();
});

test("US-4.4-T-1 AC6 opens full details and handles missing class codes or locations", async () => {
  const user = userEvent.setup();
  const title =
    "A long sample class title that cannot fit inside a phone calendar block";
  await show([
    course(1, { name: title }),
    course(2, {
      code: null,
      class_meetings: [meeting({ location_text: null })],
    }),
  ]);
  await resize(288);
  for (const [code, name, location] of [
    ["TEST 1", title, "Sample Hall"],
    ["Sample class 2", "Sample class 2", "Location TBA"],
  ]) {
    await user.press(event(code));
    const details = within(
      screen.getByText("Class details").parent!.parent!.parent!,
    );
    expect(details.getByText(name)).toBeOnTheScreen();
    expect(details.getByText(location)).toBeOnTheScreen();
    expect(details.getByText("9:00 AM–10:00 AM")).toBeOnTheScreen();
    expect(details.getByRole("button", { name: "Remove" })).toBeEnabled();
    await user.press(
      screen.getByRole("button", { name: "Close class details" }),
    );
  }
  await user.press(screen.getByRole("tab", { name: "List view" }));
  expect(screen.getByText(title)).toBeOnTheScreen();
  expect(screen.getByText("Location TBA")).toBeOnTheScreen();
});

test("US-4.4-T-1 AC7 keeps overlapping meetings separate and lets each open", async () => {
  const user = userEvent.setup();
  await show([
    course(),
    course(2, {
      class_meetings: [meeting({ start_time: "09:30", end_time: "10:30" })],
    }),
    course(3, {
      class_meetings: [meeting({ start_time: "10:00", end_time: "10:30" })],
    }),
    course(4, {
      class_meetings: [meeting({ start_time: "10:30", end_time: "11:30" })],
    }),
  ]);
  await resize(700);
  const first = bounds(event());
  const second = bounds(event("TEST 2"));
  const adjacent = bounds(event("TEST 3"));
  const following = bounds(event("TEST 4"));
  expect(first.left + first.width).toBeLessThanOrEqual(second.left);
  expect(adjacent.left + adjacent.width).toBeLessThanOrEqual(second.left);
  expect(adjacent.top).toBe(first.top + first.height);
  expect(following.width).toBeGreaterThan(first.width);
  for (const id of [1, 2, 3]) {
    await user.press(event(`TEST ${id}`));
    expect(screen.getByText(`Sample class ${id}`)).toBeOnTheScreen();
    await user.press(
      screen.getByRole("button", { name: "Close class details" }),
    );
  }
});

test("US-4.4-T-1 AC8 keeps missing, invalid and raw-only times visible without guessed events", async () => {
  const invalid = [
    meeting({ days_of_week: null }),
    meeting({ days_of_week: [8] }),
    meeting({ start_time: null }),
    meeting({ end_time: null }),
    meeting({ start_time: "25:00" }),
    meeting({ end_time: "08:00" }),
    meeting({ end_time: "09:00" }),
  ];
  await show([
    course(1, { class_meetings: [meeting(), ...invalid] }),
    course(2, { class_meetings: [] }),
    course(3, {
      class_meetings: [],
      day_and_time: "MWF 9:00AM-10:00AM",
      location: "Raw room",
    }),
  ]);
  expect(screen.getAllByRole("button", { name: /^TEST \d,/ })).toHaveLength(1);
  expect(screen.getByText("Time unavailable")).toBeOnTheScreen();
  for (const id of [1, 2, 3])
    expect(screen.getByText(`Sample class ${id}`)).toBeOnTheScreen();
  expect(screen.getByText("Meeting details TBA")).toBeOnTheScreen();
  expect(screen.getByText("MWF 9:00AM-10:00AM")).toBeOnTheScreen();
  expect(screen.getByText("Raw room")).toBeOnTheScreen();
});

test("US-4.4-T-1 AC9 preserves the query and matching classes between views and clears it", async () => {
  const user = userEvent.setup();
  await show([
    course(),
    course(2, { class_meetings: [meeting({ location_text: "Other room" })] }),
  ]);
  await user.type(screen.getByLabelText("Search classes"), "  sAMPLE hALL  ");
  expect(event()).toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: /^TEST 2,/ }),
  ).not.toBeOnTheScreen();
  await user.press(screen.getByRole("tab", { name: "List view" }));
  expect(screen.getByLabelText("Search classes")).toHaveDisplayValue(
    "  sAMPLE hALL  ",
  );
  expect(screen.getByText("Sample class 1")).toBeOnTheScreen();
  expect(screen.queryByText("Sample class 2")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("tab", { name: "Calendar view" }));
  expect(event()).toBeOnTheScreen();
  await user.clear(screen.getByLabelText("Search classes"));
  expect(event("TEST 2")).toBeOnTheScreen();
});

test("US-4.4-T-1 AC10 shows the empty-schedule message after a successful empty load", async () => {
  await show([]);
  expect(screen.getByText("No saved classes yet.")).toBeOnTheScreen();
  expect(screen.queryByText("No matching classes.")).not.toBeOnTheScreen();
});

test("US-4.4-T-1 AC11 shows the unmatched-search message in either view", async () => {
  const user = userEvent.setup();
  await show();
  await user.type(screen.getByLabelText("Search classes"), "No such class");
  for (const view of ["Calendar view", "List view"]) {
    await user.press(screen.getByRole("tab", { name: view }));
    expect(screen.getByText("No matching classes.")).toBeOnTheScreen();
    expect(screen.queryByText("No saved classes yet.")).not.toBeOnTheScreen();
  }
});

test("removing a calendar class removes all its meetings from both views", async () => {
  const user = userEvent.setup();
  const item = course(1, {
    class_meetings: [
      meeting({ days_of_week: [1, 3] }),
      meeting({ id: 2, days_of_week: [5] }),
    ],
  });
  await show([item, course(2)]);
  expect(screen.getAllByRole("button", { name: /^TEST 1,/ })).toHaveLength(3);
  await user.press(event());
  await user.press(screen.getByRole("button", { name: "Remove" }));
  expect(api.removeClass).toHaveBeenCalledWith(
    expect.anything(),
    "student",
    item,
  );
  expect(screen.queryByText("Class details")).not.toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: /^TEST 1,/ }),
  ).not.toBeOnTheScreen();
  expect(event("TEST 2")).toBeOnTheScreen();
  await user.press(screen.getByRole("tab", { name: "List view" }));
  expect(screen.queryByText("Sample class 1")).not.toBeOnTheScreen();
  expect(screen.getByText("Sample class 2")).toBeOnTheScreen();
});

test("a manual class with unavailable times can be removed from the calendar", async () => {
  const user = userEvent.setup();
  const item = course(1, { owner_id: "student", class_meetings: [] });
  await show([item]);
  expect(screen.getByText("Time unavailable")).toBeOnTheScreen();
  expect(
    screen.getByText("Removing this class deletes its private details."),
  ).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Remove" }));
  expect(api.removeClass).toHaveBeenCalledWith(
    expect.anything(),
    "student",
    item,
  );
  expect(screen.getByText("No saved classes yet.")).toBeOnTheScreen();
});

test("calendar removal allows retry after failure and leaves another selected class usable", async () => {
  let finish!: () => void;
  api.removeClass
    .mockRejectedValueOnce(new Error("Synthetic removal failure"))
    .mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
  const user = userEvent.setup();
  await show([
    course(1, {
      class_meetings: [meeting(), meeting({ id: 2, start_time: null })],
    }),
    course(2),
  ]);
  await user.press(event());
  let details = within(
    screen.getByText("Class details").parent!.parent!.parent!,
  );
  await user.press(details.getByRole("button", { name: "Remove" }));
  expect(details.getByText("Sample class 1")).toBeOnTheScreen();
  expect(details.getByRole("alert")).toHaveTextContent(
    "Could not remove the class. Please try again.",
  );
  expect(
    screen.getAllByRole("alert", { includeHiddenElements: true }),
  ).toHaveLength(1);
  await user.press(screen.getByRole("button", { name: "Close class details" }));
  await user.press(event("TEST 2"));
  expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Close class details" }));
  await user.press(event());
  details = within(screen.getByText("Class details").parent!.parent!.parent!);
  expect(details.getByRole("button", { name: "Remove" })).toBeEnabled();
  await user.press(details.getByRole("button", { name: "Remove" }));
  expect(details.getByRole("button", { name: "Removing…" })).toBeDisabled();
  expect(details.queryByRole("alert")).not.toBeOnTheScreen();

  await user.press(screen.getByRole("button", { name: "Close class details" }));
  await user.press(event("TEST 2"));
  expect(screen.getByRole("button", { name: "Remove" })).toBeEnabled();
  await act(async () => finish());
  expect(screen.getByText("Class details")).toBeOnTheScreen();
  expect(screen.getByText("Sample class 2")).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Close class details" }));
  expect(
    screen.queryByRole("button", { name: /^TEST 1,/ }),
  ).not.toBeOnTheScreen();
  expect(event("TEST 2")).toBeOnTheScreen();
});

test("a catalog save failing after opening another class stays with the failed class", async () => {
  let fail!: (error: Error) => void;
  api.saveClass.mockImplementationOnce(
    () =>
      new Promise<void>((_, reject) => {
        fail = reject;
      }),
  );
  const user = userEvent.setup();
  await show([course(), course(2, { user_classes: [] })]);
  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  await user.press(screen.getByRole("button", { name: "Save" }));
  await user.press(screen.getByRole("tab", { name: "My schedule" }));
  await user.press(event());
  await act(async () => fail(new Error("Synthetic save failure")));
  expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Close class details" }));
  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  const failedClass = within(screen.getByText("Sample class 2").parent!);
  expect(failedClass.getByRole("alert")).toHaveTextContent(
    "Could not save the class. Please try again.",
  );
  expect(failedClass.getByRole("button", { name: "Save" })).toBeEnabled();
});
