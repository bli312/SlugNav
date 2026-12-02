import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import {
  hasCompletedWalkthrough,
  markWalkthroughCompleted,
  resetWalkthroughCompleted,
  walkthroughStorageKey,
} from "../../src/components/about/walkthroughStorage";

const mockAsyncStore = new Map<string, string>();
let mockThrowOnStorage = false;

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => {
      if (mockThrowOnStorage) throw new Error("storage error");
      return mockAsyncStore.get(key) ?? null;
    }),
    setItem: jest.fn(async (key: string, value: string) => {
      if (mockThrowOnStorage) throw new Error("storage error");
      mockAsyncStore.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      if (mockThrowOnStorage) throw new Error("storage error");
      mockAsyncStore.delete(key);
    }),
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(Platform, "OS", "ios");
  mockAsyncStore.clear();
  mockThrowOnStorage = false;
});

afterEach(() => {
  jest.restoreAllMocks();
  delete (globalThis as { window?: unknown }).window;
});

test("US-4.5-T-1 persists and resets walkthrough completion via AsyncStorage on native", async () => {
  expect(await hasCompletedWalkthrough("u1")).toBe(false);
  await markWalkthroughCompleted("u1");
  expect(await hasCompletedWalkthrough("u1")).toBe(true);
  await resetWalkthroughCompleted("u1");
  expect(await hasCompletedWalkthrough("u1")).toBe(false);
  expect(AsyncStorage.removeItem).toHaveBeenCalledWith(
    walkthroughStorageKey("u1"),
  );
});

test("US-4.5-T-1 persists and resets walkthrough completion via localStorage on web", async () => {
  jest.replaceProperty(Platform, "OS", "web");
  const webStore = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => webStore.get(key) ?? null,
      setItem: (key: string, value: string) => {
        webStore.set(key, value);
      },
      removeItem: (key: string) => {
        webStore.delete(key);
      },
    },
  };

  expect(await hasCompletedWalkthrough("u2")).toBe(false);
  await markWalkthroughCompleted("u2");
  expect(await hasCompletedWalkthrough("u2")).toBe(true);
  await resetWalkthroughCompleted("u2");
  expect(await hasCompletedWalkthrough("u2")).toBe(false);
});

test("US-4.5-T-1 handles storage errors gracefully without throwing", async () => {
  mockThrowOnStorage = true;
  expect(await hasCompletedWalkthrough("u3")).toBeNull();
  await expect(markWalkthroughCompleted("u3")).resolves.toBeUndefined();
  await expect(resetWalkthroughCompleted("u3")).resolves.toBeUndefined();
});
