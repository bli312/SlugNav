---
id: US-4.5-T-1
story: US-4.5
sprint: 4
assignee: Leo
estimate_hours: 5
---

# Add pre-login About page and interactive new-user walkthrough

## Description
Serves US-4.5 (tutorial and guide for using SlugNav, covering tasks 4.5.1 and 4.5.2). New users landing on SlugNav need clear instructions and a guided tour explaining how to add their schedule on the Classes page, search classrooms and campus amenities on the Map, plan walking routes, and configure reminders. Both the About page and a preview of the walkthrough must be accessible before signing in without exposing user-contributed comments, likes/votes, photos, or personal schedules, while signed-in first-time users get an interactive cross-page walkthrough persisted per account.

Out of scope: modifying Supabase database tables or RLS policies, exposing unauthenticated access to user comments/votes/photos/schedules, and redesigning the top sandwich bar layout (US-4.7-T-1).

## Specs
- Routing (`src/app/_layout.tsx`, `src/app/about.tsx`):
  - Register `<Stack.Screen name="about" />` outside `<Stack.Protected>` so `/about` is reachable both before and after authentication.
  - `AboutRoute` configures a back button that returns to the previous screen or falls back to `/login` when signed out and `/` when signed in.
- About screen (`src/components/about/AboutScreen.tsx`):
  - Renders SlugNav overview, "Interactive App Walkthrough" card with a "Start Walkthrough" button, a 5-section "How to Use SlugNav" guide (`1. Classes & Schedule`, `2. Map & Search`, `3. Walking Routes`, `4. Community & Leaderboard`, `5. Class Reminders`), and a "Privacy & Account Access" section.
  - When unauthenticated, displays a "Sign in with UCSC" button that navigates to `/login`.
- Pre-login entry (`src/app/login.tsx`) and post-login header (`src/components/account_header/AccountHeader.tsx`, `SandwichBar.tsx`, `SandwichIcons.tsx`, `src/app/index.tsx`):
  - `LoginScreen` adds "About & Instructions" (navigates to `/about`) and "Preview Walkthrough" (opens `WalkthroughModal` in unauthenticated preview mode).
  - `AccountHeader` / `SandwichBar` / `SandwichIcons` support optional `onNavigateAbout` with an `"About"` icon button (`information-outline`).
- Interactive walkthrough (`src/components/about/WalkthroughModal.tsx`, `WalkthroughBanner.tsx`, `walkthroughStorage.ts`, `src/providers/walkthrough-provider.tsx`, `src/app/classes.tsx`):
  - `WalkthroughModal` displays 5 steps (`Welcome to SlugNav`, `1. Add your schedule on Classes`, `2. Search on the campus map`, `3. Plan walking routes`, `4. Reminders & campus community`) with `Back`, `Next`, `Done`, and `Skip` controls.
  - When `authenticated` is `false`, labels the header `Step <n> of 5 · Preview`, shows lock notices stating comments, likes, photos, and schedules remain hidden until `@ucsc.edu` sign-in, makes zero Supabase requests, and shows "Go to Sign In" on the final step.
  - When `authenticated` is `true`, `WalkthroughProvider` checks per-user storage (`slugnav:walkthrough-completed:v1:<userId>`) via `hasCompletedWalkthrough` when entering `/` (`CampusMap`), auto-opening the walkthrough for first-time users and persisting completion via `markWalkthroughCompleted` on `Skip` or `Done`.
  - Tapping "Go to Classes" navigates to `/classes` and displays `WalkthroughBanner` ("Next: Map & Search" / "Skip"); tapping "Next: Map & Search" returns to `/` and resumes at Step 3; tapping "Go to Map" shows the map `WalkthroughBanner` ("Next: Walking Routes" / "Skip").
  - Replaying from `/about` via "Start Walkthrough" works even after prior completion.

## Requirements
- Reuse existing UI primitives (`Button`, `theme.ts`), `@react-native-vector-icons/material-design-icons`, and `@react-native-async-storage/async-storage` with no new runtime dependencies and no Supabase schema changes.
- Enforce account privacy: never query or render comments, likes/votes, photos, or schedules before `@ucsc.edu` authentication.
- Keep existing login, header, and notification settings behavior and tests passing.
- Every acceptance criterion must have at least one committed test whose name starts with `US-4.5-T-1`.

## Acceptance criteria
1. `/about` is accessible before sign-in and displays SlugNav instructions, privacy notes, "Start Walkthrough", and "Sign in with UCSC".
2. From `/login`, an unauthenticated user can open `/about` via "About & Instructions" or launch the walkthrough preview via "Preview Walkthrough".
3. In unauthenticated preview mode, the walkthrough shows privacy notices confirming comments, likes, and photos are hidden, supports stepping (`Next`, `Back`) and offers "Go to Sign In" on the final step without exposing authenticated shortcuts.
4. When signed in, the walkthrough auto-opens for a first-time user on home check and persists completion on `Skip` or `Done` so it does not auto-open again.
5. During an authenticated walkthrough, "Go to Classes" navigates to `/classes` with a banner that resumes at Map & Search on `/`, and "Go to Map" shows a map banner that resumes at Walking Routes.
6. Signed-in users can open `/about` from the `AccountHeader` "About" button and replay the walkthrough from `AboutScreen` even after prior completion.
