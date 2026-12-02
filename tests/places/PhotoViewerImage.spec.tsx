import React from "react";
import { expect, test } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react-native";

import PhotoViewerImage from "../../src/components/places/PhotoViewerImage";

// A synthetic signed URL; not a real upload.
const show = (uri: string) => (
  <PhotoViewerImage uri={uri} label="Sample photo" swipeHandlers={{}} />
);
const swipeArea = () => screen.getByTestId("photo-swipe-area");
const area = () => screen.getByTestId("photo-area");

const layout = (width: number, height: number) =>
  fireEvent(area(), "layout", { nativeEvent: { layout: { width, height } } });
const load = (width: number, height: number) =>
  fireEvent(screen.getByLabelText("Sample photo"), "load", {
    nativeEvent: { source: { width, height } },
  });

test("before the photo loads, its touch area covers the whole photo area", async () => {
  await render(show("https://signed.test/1.jpg"));
  expect(swipeArea()).toHaveStyle({ width: "100%", height: "100%" });
});

test("the touch area shrinks to the photo as drawn, leaving the dark bars outside it", async () => {
  await render(show("https://signed.test/1.jpg"));
  await layout(400, 800);
  await load(2000, 1000);
  expect(swipeArea()).toHaveStyle({ width: 400, height: 200 });
  // Empty space in the area lets taps through to the viewer's backdrop.
  expect(area()).toHaveProp("pointerEvents", "box-none");
});

test("moving to another photo resets the touch area until that photo loads", async () => {
  const { rerender } = await render(show("https://signed.test/1.jpg"));
  await layout(400, 800);
  await load(2000, 1000);
  await rerender(show("https://signed.test/2.jpg"));
  expect(swipeArea()).toHaveStyle({ width: "100%", height: "100%" });
  await load(1000, 2000);
  expect(swipeArea()).toHaveStyle({ width: 400, height: 800 });
});

test("on the web, the size comes from the browser's loaded image", async () => {
  await render(show("https://signed.test/1.jpg"));
  await layout(900, 600);
  await fireEvent(screen.getByLabelText("Sample photo"), "load", {
    nativeEvent: { target: { naturalWidth: 1000, naturalHeight: 2000 } },
  });
  expect(swipeArea()).toHaveStyle({ width: 300, height: 600 });
});
