import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import { useRouter } from "expo-router";

import WalkthroughModal, {
  type WalkthroughTarget,
} from "@/components/about/WalkthroughModal";
import {
  hasCompletedWalkthrough,
  markWalkthroughCompleted,
} from "@/components/about/walkthroughStorage";
import { useAuth, useOptionalAuth } from "./auth-provider";

const readAuth =
  typeof useOptionalAuth === "function" ? useOptionalAuth : useAuth;

export type WalkthroughBannerStep = "classes" | "map" | null;

type WalkthroughContextValue = {
  visible: boolean;
  stepIndex: number;
  banner: WalkthroughBannerStep;
  checkNewUser: (userId: string) => void;
  startWalkthrough: (initialStep?: number) => void;
  closeAndComplete: () => void;
  resumeFromBanner: (nextStepIndex: number) => void;
};

const WalkthroughContext = createContext<WalkthroughContextValue | null>(null);

export function WalkthroughProvider({ children }: PropsWithChildren) {
  const auth = readAuth();
  const userId = auth?.session?.user?.id ?? null;
  const router = useRouter();

  const [visible, setVisible] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [banner, setBanner] = useState<WalkthroughBannerStep>(null);
  const checkedUserRef = useRef<string | null>(null);

  useEffect(() => {
    if (!userId) {
      checkedUserRef.current = null;
      setVisible(false);
      setBanner(null);
    }
  }, [userId]);

  const checkNewUser = useCallback((targetUserId: string) => {
    if (!targetUserId || checkedUserRef.current === targetUserId) return;
    checkedUserRef.current = targetUserId;

    void hasCompletedWalkthrough(targetUserId).then((completed) => {
      // Only auto-open when storage definitively reports the user hasn't seen it.
      if (completed === false && checkedUserRef.current === targetUserId) {
        setBanner(null);
        setStepIndex(0);
        setVisible(true);
      }
    });
  }, []);

  const startWalkthrough = useCallback((initialStep = 0) => {
    setBanner(null);
    setStepIndex(initialStep);
    setVisible(true);
  }, []);

  const closeAndComplete = useCallback(() => {
    setVisible(false);
    setBanner(null);
    if (userId) {
      void markWalkthroughCompleted(userId);
    }
  }, [userId]);

  const handleAction = useCallback(
    (target: WalkthroughTarget) => {
      if (target === "/classes") {
        setVisible(false);
        setBanner("classes");
        router.push("/classes");
        return;
      }
      if (target === "/") {
        setVisible(false);
        setBanner("map");
        router.push("/");
        return;
      }
      closeAndComplete();
      router.push(target);
    },
    [closeAndComplete, router],
  );

  const resumeFromBanner = useCallback(
    (nextStepIndex: number) => {
      const from = banner;
      setBanner(null);
      setStepIndex(nextStepIndex);
      setVisible(true);
      if (from === "classes") {
        router.push("/");
      }
    },
    [banner, router],
  );

  return (
    <WalkthroughContext.Provider
      value={{
        visible,
        stepIndex,
        banner,
        checkNewUser,
        startWalkthrough,
        closeAndComplete,
        resumeFromBanner,
      }}
    >
      {children}
      <WalkthroughModal
        visible={visible}
        authenticated={Boolean(userId)}
        stepIndex={stepIndex}
        onStepChange={setStepIndex}
        onClose={closeAndComplete}
        onAction={handleAction}
      />
    </WalkthroughContext.Provider>
  );
}

export function useOptionalWalkthrough() {
  return useContext(WalkthroughContext);
}

export function useWalkthrough() {
  const context = useContext(WalkthroughContext);
  if (!context) {
    throw new Error("useWalkthrough must be used inside WalkthroughProvider.");
  }
  return context;
}
