import React, { useState } from "react";
import { expect, jest, test } from "@jest/globals";
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
} from "@testing-library/react-native";
import { PanResponder, Platform } from "react-native";

import PhotoViewer from "../../src/components/places/PhotoViewer";
import type { PlacePhoto } from "../../src/components/places/photos";

// Synthetic photos; not real uploads.
const photo = (id: number): PlacePhoto => ({
  id,
  placeId: 42,
  userId: "student-1",
  storagePath: `student-1/42/${id}.jpg`,
  createdAt: "2026-11-25T00:00:00Z",
  url: `https://signed.test/${id}.jpg`,
});
const photos = [photo(3), photo(2), photo(1)];

// Keeps the open photo in state, the way PlacePhotos does.
function Viewer({
  start,
  list = photos,
  onClose = jest.fn(),
}: {
  start: number;
  list?: PlacePhoto[];
  onClose?: () => void;
}) {
  const [index, setIndex] = useState<number | null>(start);
  return (
    <PhotoViewer
      photos={list}
      index={index}
      placeName="Sample Fountain"
      onIndexChange={setIndex}
      onClose={() => {
        setIndex(null);
        onClose();
      }}
    />
  );
}

const shownPhoto = () =>
  screen.getByLabelText(/^Photo \d+ of \d+ of Sample Fountain$/);

test("US-4.1-T-2 the full-screen photo is labeled with its position and the place", async () => {
  await render(<Viewer start={1} />);
  expect(shownPhoto()).toHaveProp(
    "accessibilityLabel",
    "Photo 2 of 3 of Sample Fountain",
  );
  expect(shownPhoto().props.source.uri).toBe("https://signed.test/2.jpg");
  expect(screen.getByText("2 of 3")).toBeOnTheScreen();
});

test("US-4.1-T-2 Next and Previous move through the photos in thumbnail order", async () => {
  const user = userEvent.setup();
  await render(<Viewer start={0} />);
  await user.press(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByText("2 of 3")).toBeOnTheScreen();
  expect(shownPhoto().props.source.uri).toBe("https://signed.test/2.jpg");
  await user.press(screen.getByRole("button", { name: "Next" }));
  expect(shownPhoto().props.source.uri).toBe("https://signed.test/1.jpg");
  await user.press(screen.getByRole("button", { name: "Previous" }));
  expect(screen.getByText("2 of 3")).toBeOnTheScreen();
  expect(shownPhoto().props.source.uri).toBe("https://signed.test/2.jpg");
});

test("US-4.1-T-2 Previous is disabled on the first photo and Next on the last", async () => {
  const user = userEvent.setup();
  await render(<Viewer start={0} />);
  expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
  await user.press(screen.getByRole("button", { name: "Next" }));
  await user.press(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();
});

test("US-4.1-T-2 with one photo, both Previous and Next are disabled", async () => {
  await render(<Viewer start={0} list={[photo(9)]} />);
  expect(screen.getByText("1 of 1")).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
});

test("US-4.1-T-2 Close and the device back button both close the viewer", async () => {
  const user = userEvent.setup();
  const onClose = jest.fn();
  const { rerender } = await render(<Viewer start={0} onClose={onClose} />);
  await user.press(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("1 of 3")).not.toBeOnTheScreen();

  await rerender(<Viewer key="again" start={0} onClose={onClose} />);
  // React Native calls onRequestClose for the Android back button and Escape.
  // The event reaches the viewer's Modal from inside it (the backdrop is a
  // direct child, so it isn't blocked by the pass-through content layers).
  await fireEvent(screen.getByTestId("photo-viewer-backdrop"), "requestClose");
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("1 of 3")).not.toBeOnTheScreen();
});

test("on the web, the right and left arrow keys move between photos", async () => {
  // Pretend to run in a browser and capture the viewer's keydown listener.
  jest.replaceProperty(Platform, "OS", "web");
  let onKeyDown: ((event: { key: string }) => void) | undefined;
  const removeEventListener = jest.fn();
  Object.assign(window, {
    addEventListener: jest.fn((type: string, handler: typeof onKeyDown) => {
      if (type === "keydown") onKeyDown = handler;
    }),
    removeEventListener,
  });

  const { unmount } = await render(<Viewer start={0} />);
  await act(async () => onKeyDown?.({ key: "ArrowRight" }));
  expect(screen.getByText("2 of 3")).toBeOnTheScreen();
  await act(async () => onKeyDown?.({ key: "ArrowLeft" }));
  await act(async () => onKeyDown?.({ key: "ArrowLeft" }));
  expect(screen.getByText("1 of 3")).toBeOnTheScreen();
  await act(async () => onKeyDown?.({ key: "Enter" }));
  expect(screen.getByText("1 of 3")).toBeOnTheScreen();

  await unmount();
  expect(removeEventListener).toHaveBeenCalledWith("keydown", onKeyDown);
  jest.restoreAllMocks();
});

test("clicking the dark area around the photo closes the viewer, but clicking the photo doesn't", async () => {
  const user = userEvent.setup();
  const onClose = jest.fn();
  await render(<Viewer start={0} onClose={onClose} />);
  await user.press(shownPhoto());
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByText("1 of 3")).toBeOnTheScreen();

  await user.press(screen.getByTestId("photo-viewer-backdrop"));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("1 of 3")).not.toBeOnTheScreen();
});

test("swiping the photo left shows the next photo and right the previous", async () => {
  // Capture the viewer's swipe settings; a real gesture needs a touch screen.
  const created: Parameters<typeof PanResponder.create>[0][] = [];
  const realCreate = PanResponder.create;
  jest.spyOn(PanResponder, "create").mockImplementation((config) => {
    created.push(config);
    return realCreate(config);
  });
  const swipe = async (dx: number, dy = 0) => {
    const latest = created.at(-1)!;
    const gesture = { dx, dy } as Parameters<
      NonNullable<typeof latest.onPanResponderRelease>
    >[1];
    const event = {} as Parameters<
      NonNullable<typeof latest.onPanResponderRelease>
    >[0];
    expect(latest.onMoveShouldSetPanResponder?.(event, gesture)).toBe(
      Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy),
    );
    await act(async () => latest.onPanResponderRelease?.(event, gesture));
  };

  await render(<Viewer start={0} />);
  await swipe(-80);
  expect(screen.getByText("2 of 3")).toBeOnTheScreen();
  await swipe(-80);
  await swipe(-80);
  expect(screen.getByText("3 of 3")).toBeOnTheScreen();
  await swipe(80);
  expect(screen.getByText("2 of 3")).toBeOnTheScreen();
  await swipe(20, 90);
  expect(screen.getByText("2 of 3")).toBeOnTheScreen();
  jest.restoreAllMocks();
});

test("nothing around the photo can take a touch or drag before the photo's swipe handler", async () => {
  await render(<Viewer start={0} />);
  const swipeArea = screen.getByTestId("photo-swipe-area");
  expect(swipeArea.props.onMoveShouldSetResponder).toEqual(
    expect.any(Function),
  );
  // A pressable ancestor would claim the touch first (this broke web dragging).
  for (let parent = swipeArea.parent; parent; parent = parent.parent) {
    expect(parent.props.onStartShouldSetResponder).toBeUndefined();
    expect(parent.props.onMoveShouldSetResponder).toBeUndefined();
  }
  // The backdrop is a sibling behind the content, not a wrapper around it.
  const backdrop = screen.getByTestId("photo-viewer-backdrop");
  let wrapsPhoto = false;
  for (let parent = swipeArea.parent; parent; parent = parent.parent) {
    if (parent === backdrop) wrapsPhoto = true;
  }
  expect(wrapsPhoto).toBe(false);
});
