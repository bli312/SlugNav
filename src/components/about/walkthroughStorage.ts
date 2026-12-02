import type AsyncStorageType from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

const KEY_PREFIX = "slugnav:walkthrough-completed:v1:";

export function walkthroughStorageKey(userId: string): string {
  return `${KEY_PREFIX}${userId}`;
}

function getAsyncStorage(): typeof AsyncStorageType | null {
  try {
    // Load lazily so importing this module in Jest without an AsyncStorage mock
    // does not throw at evaluation time when NativeModule is null.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("@react-native-async-storage/async-storage") as {
      default?: typeof AsyncStorageType;
    };
    return mod?.default ?? null;
  } catch {
    return null;
  }
}

/**
 * Returns `true` if the user has completed or skipped the walkthrough, `false`
 * if they have not yet seen it, or `null` if storage is unavailable.
 */
export async function hasCompletedWalkthrough(
  userId: string,
): Promise<boolean | null> {
  const key = walkthroughStorageKey(userId);
  try {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      try {
        if (window.localStorage) {
          return window.localStorage.getItem(key) === "true";
        }
      } catch {
        // Fall through to AsyncStorage if localStorage is blocked.
      }
    }
    const storage = getAsyncStorage();
    if (!storage) return null;
    const value = await storage.getItem(key);
    return value === "true";
  } catch {
    return null;
  }
}

/** Marks the walkthrough as completed/skipped for the given user. */
export async function markWalkthroughCompleted(userId: string): Promise<void> {
  const key = walkthroughStorageKey(userId);
  try {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      try {
        if (window.localStorage) {
          window.localStorage.setItem(key, "true");
          return;
        }
      } catch {
        // Fall through to AsyncStorage if localStorage is blocked.
      }
    }
    const storage = getAsyncStorage();
    if (!storage) return;
    await storage.setItem(key, "true");
  } catch {
    // Non-fatal: failing to persist should never block dismissing the modal.
  }
}

/** Clears the walkthrough completion flag so it can be re-triggered. */
export async function resetWalkthroughCompleted(userId: string): Promise<void> {
  const key = walkthroughStorageKey(userId);
  try {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      try {
        if (window.localStorage) {
          window.localStorage.removeItem(key);
          return;
        }
      } catch {
        // Fall through to AsyncStorage if localStorage is blocked.
      }
    }
    const storage = getAsyncStorage();
    if (!storage) return;
    await storage.removeItem(key);
  } catch {
    // Non-fatal.
  }
}
