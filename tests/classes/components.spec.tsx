import { beforeEach, expect, jest, test } from "@jest/globals";
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
} from "@testing-library/react-native";

import ClassListScreen from "../../src/components/classes/class_list/ClassListScreen";
import ManualClassForm from "../../src/components/classes/class_list/ManualClassForm";
import * as classesApi from "../../src/components/classes/class_list/GetClasses";
import type {
  ManualClassDraft,
  Class,
} from "../../src/components/classes/class_list/types.ts";

jest.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ session: { user: { id: "student" } } }),
}));
jest.mock("@/lib/supabase", () => ({ getSupabase: () => ({}) }));
jest.mock("@/providers/reminder-provider", () => ({
  useReminders: () => ({ refresh: async () => true }),
}));
jest.mock("../../src/components/classes/class_list/GetClasses");

const api = jest.mocked(classesApi);
const catalog: Class = {
  id: "1",
  ownerId: null,
  courseCode: "TEST 101",
  title: "Catalog class",
  instructor: null,
  meetings: [{ days: "Mon, Wed", time: "09:30–10:45", location: "Room 12" }],
  saved: false,
};

beforeEach(() => {
  jest.resetAllMocks();
  api.getClasses.mockResolvedValue([{ ...catalog }]);
  api.saveClass.mockResolvedValue(undefined);
  api.removeClass.mockResolvedValue(undefined);
});

test("the shared search input filters classes within the selected schedule or catalog", async () => {
  api.getClasses.mockResolvedValue([
    { ...catalog, saved: true },
    { ...catalog, id: "2", title: "Other course", courseCode: "TEST 202" },
  ]);
  const user = userEvent.setup();
  await render(<ClassListScreen />);
  await screen.findByText("Catalog class");
  expect(screen.queryByText("Other course")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  await user.type(screen.getByLabelText("Search classes"), "202");
  expect(screen.getByText("Other course")).toBeOnTheScreen();
  expect(screen.queryByText("Catalog class")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("tab", { name: "My schedule" }));
  expect(screen.getByText("No matching classes.")).toBeOnTheScreen();
  await user.clear(screen.getByLabelText("Search classes"));
  expect(screen.getByText("Catalog class")).toBeOnTheScreen();
});

test("manual fields start blank and meeting days can be selected and cleared", async () => {
  const user = userEvent.setup();
  await render(
    <ManualClassForm onSave={async () => undefined} onCancel={jest.fn()} />,
  );
  for (const label of [
    "Class name",
    "Course code",
    "Instructor",
    "Start time, meeting 1",
    "End time, meeting 1",
    "Location, meeting 1",
  ]) {
    expect(screen.getByLabelText(label)).toHaveDisplayValue("");
  }
  const monday = screen.getByRole("checkbox", { name: "Mon, meeting 1" });
  expect(monday).not.toBeChecked();
  await user.press(monday);
  expect(monday).toBeChecked();
  await user.press(monday);
  expect(monday).not.toBeChecked();
});

test("a failed schedule load shows an error instead of an empty schedule", async () => {
  api.getClasses.mockRejectedValueOnce(new Error("Synthetic load failure"));
  await render(<ClassListScreen />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load classes.",
  );
  expect(screen.queryByText("No saved classes yet.")).not.toBeOnTheScreen();
});

test("the catalog loads on demand once and preserves schedule edits made while loading", async () => {
  const saved = { ...catalog, saved: true };
  let finish!: (classes: Class[]) => void;
  api.getClasses.mockResolvedValueOnce([saved]).mockImplementationOnce(
    () =>
      new Promise<Class[]>((resolve) => {
        finish = resolve;
      }),
  );
  const user = userEvent.setup();
  await render(<ClassListScreen />);
  expect(await screen.findByText(saved.title)).toBeOnTheScreen();
  expect(api.getClasses).toHaveBeenCalledTimes(1);
  expect(api.getClasses).toHaveBeenLastCalledWith(expect.anything(), "student");

  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  expect(screen.getByLabelText("Loading classes")).toBeOnTheScreen();
  expect(api.getClasses).toHaveBeenLastCalledWith(expect.anything());
  await user.press(screen.getByRole("tab", { name: "My schedule" }));
  expect(screen.getByText(saved.title)).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Remove" }));
  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  expect(api.getClasses).toHaveBeenCalledTimes(2);
  await act(async () => finish([saved]));
  expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  await user.press(screen.getByRole("tab", { name: "My schedule" }));
  expect(screen.getByText("No saved classes yet.")).toBeOnTheScreen();
  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  expect(api.getClasses).toHaveBeenCalledTimes(2);
});

test("a failed catalog load keeps the schedule available and retries when Browse is reopened", async () => {
  const saved = { ...catalog, saved: true };
  api.getClasses
    .mockResolvedValueOnce([saved])
    .mockRejectedValueOnce(new Error("Synthetic catalog failure"))
    .mockResolvedValueOnce([saved]);
  const user = userEvent.setup();
  await render(<ClassListScreen />);
  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Could not load classes.",
  );
  expect(screen.queryByText("No classes available yet.")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("tab", { name: "My schedule" }));
  expect(screen.getByText(saved.title)).toBeOnTheScreen();
  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
  expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  expect(api.getClasses).toHaveBeenCalledTimes(3);
});

test("already-saved classes show a disabled Saved button and cannot send another save", async () => {
  api.getClasses.mockResolvedValue([{ ...catalog, saved: true }]);
  const user = userEvent.setup();
  await render(<ClassListScreen />);
  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  const saved = screen.getByRole("button", { name: "Saved" });
  expect(saved).toBeDisabled();
  await user.press(saved);
  expect(api.saveClass).not.toHaveBeenCalled();
});

test("saving a catalog class updates its button and adds its details to My schedule", async () => {
  const user = userEvent.setup();
  await render(<ClassListScreen />);
  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  await user.press(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("button", { name: "Saved" })).toBeDisabled();
  expect(api.saveClass).toHaveBeenCalledTimes(1);
  await user.press(screen.getByRole("tab", { name: "My schedule" }));
  expect(screen.getByText("Catalog class")).toBeOnTheScreen();
  expect(screen.getByText("Room 12")).toBeOnTheScreen();
  expect(screen.getByText("Mon, Wed · 09:30–10:45")).toBeOnTheScreen();
});

test("a failed catalog save shows an error and stays unsaved", async () => {
  api.saveClass.mockRejectedValue(new Error("Synthetic failure"));
  const user = userEvent.setup();
  await render(<ClassListScreen />);
  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  await user.press(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Could not save the class/,
  );
  expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Saved" })).not.toBeOnTheScreen();
  await user.press(screen.getByRole("tab", { name: "My schedule" }));
  expect(screen.queryByText("Catalog class")).not.toBeOnTheScreen();
});

test("class saves run independently and only block duplicate actions on that class", async () => {
  api.getClasses.mockResolvedValue([
    catalog,
    { ...catalog, id: "2", title: "Second class" },
  ]);
  let finishFirst!: () => void;
  let failSecond!: (error: Error) => void;
  api.saveClass
    .mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishFirst = resolve;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise<void>((_, reject) => {
          failSecond = reject;
        }),
    );
  const user = userEvent.setup();
  await render(<ClassListScreen />);
  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  await user.press(screen.getAllByRole("button", { name: "Save" })[0]);
  const first = screen.getByRole("button", { name: "Saving…" });
  expect(first).toBeDisabled();
  await fireEvent.press(first);
  expect(api.saveClass).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  await user.press(screen.getByRole("button", { name: "Save" }));
  expect(api.saveClass).toHaveBeenCalledTimes(2);
  expect(screen.getAllByRole("button", { name: "Saving…" })).toHaveLength(2);

  await user.press(screen.getByRole("tab", { name: "My schedule" }));
  expect(
    screen.getByRole("button", { name: "Add a manual class" }),
  ).toBeEnabled();
  await user.press(screen.getByRole("button", { name: "Add a manual class" }));
  expect(screen.getByLabelText("Class name")).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Cancel" }));
  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  expect(screen.getAllByRole("button", { name: "Saving…" })).toHaveLength(2);

  await act(async () => finishFirst());
  expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
  await act(async () => failSecond(new Error("Synthetic failure")));
  expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  expect(screen.getByRole("alert")).toHaveTextContent(/Could not save/);
  await user.press(screen.getByRole("button", { name: "Save" }));
  expect(screen.getAllByRole("button", { name: "Saved" })).toHaveLength(2);
});

test.each(["catalog", "manual"])(
  "removing a %s class updates the schedule and catalog appropriately",
  async (kind: string) => {
    const item = {
      ...catalog,
      saved: true,
      ownerId: kind === "manual" ? "student" : null,
    };
    api.getClasses.mockResolvedValue([item]);
    const user = userEvent.setup();
    await render(<ClassListScreen />);
    await user.press(screen.getByRole("tab", { name: "List view" }));
    await user.press(screen.getByRole("button", { name: "Remove" }));
    expect(screen.queryByText(item.title)).not.toBeOnTheScreen();
    expect(api.removeClass).toHaveBeenCalledWith(
      expect.anything(),
      "student",
      item,
    );
    await user.press(screen.getByRole("tab", { name: "Browse classes" }));
    if (kind === "catalog") {
      expect(screen.getByText(item.title)).toBeOnTheScreen();
      expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    } else {
      expect(screen.queryByText(item.title)).not.toBeOnTheScreen();
    }
  },
);

test("a rejected manual save keeps all entered values and allows retry", async () => {
  const onSave = jest
    .fn<(draft: ManualClassDraft) => Promise<void>>()
    .mockRejectedValueOnce(new Error("Could not save your class."))
    .mockResolvedValue(undefined);
  const user = userEvent.setup();
  await render(<ManualClassForm onSave={onSave} onCancel={jest.fn()} />);
  await user.type(screen.getByLabelText("Class name"), "My class");
  await user.type(screen.getByLabelText("Course code"), "TEST 200");
  await user.type(screen.getByLabelText("Instructor"), "Staff");
  await user.press(screen.getByRole("checkbox", { name: "Mon, meeting 1" }));
  await user.type(screen.getByLabelText("Start time, meeting 1"), "09:00");
  await user.type(screen.getByLabelText("End time, meeting 1"), "10:00");
  await user.type(screen.getByLabelText("Location, meeting 1"), "Room 12");
  await user.press(screen.getByRole("button", { name: "Save to my schedule" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not save your class.",
  );
  for (const [label, value] of [
    ["Class name", "My class"],
    ["Course code", "TEST 200"],
    ["Instructor", "Staff"],
    ["Start time, meeting 1", "09:00"],
    ["End time, meeting 1", "10:00"],
    ["Location, meeting 1", "Room 12"],
  ]) {
    expect(screen.getByLabelText(label)).toHaveDisplayValue(value);
  }
  expect(
    screen.getByRole("checkbox", { name: "Mon, meeting 1" }),
  ).toBeChecked();
  expect(
    screen.getByRole("button", { name: "Save to my schedule" }),
  ).toBeEnabled();
  await user.press(screen.getByRole("button", { name: "Save to my schedule" }));
  expect(onSave).toHaveBeenCalledTimes(2);
  expect(onSave.mock.calls[1][0]).toEqual(onSave.mock.calls[0][0]);
});

test("creating a manual class with only its name saves it in My schedule and leaves it out of Browse", async () => {
  api.getClasses.mockResolvedValue([]);
  api.createManualClass.mockResolvedValue({
    ...catalog,
    id: "2",
    ownerId: "student",
    title: "My own class",
    courseCode: null,
    meetings: [],
    saved: true,
  });
  const user = userEvent.setup();
  await render(<ClassListScreen />);
  await user.press(screen.getByRole("button", { name: "Add a manual class" }));
  await user.type(screen.getByLabelText("Class name"), "My own class");
  await user.press(screen.getByRole("button", { name: "Save to my schedule" }));
  expect(await screen.findByText("My own class")).toBeOnTheScreen();
  expect(screen.getByRole("tab", { name: "My schedule" })).toBeSelected();
  await user.press(screen.getByRole("tab", { name: "List view" }));
  expect(screen.getByRole("button", { name: "Remove" })).toBeEnabled();
  await user.press(screen.getByRole("tab", { name: "Browse classes" }));
  expect(screen.queryByText("My own class")).not.toBeOnTheScreen();
  expect(screen.getByText("No classes available yet.")).toBeOnTheScreen();
  await user.press(screen.getByRole("tab", { name: "My schedule" }));
  expect(screen.getByText("My own class")).toBeOnTheScreen();
});
