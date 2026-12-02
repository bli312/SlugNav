# SlugNav

UCSC campus navigation app for CSE 115A. Built with React Native, Expo,
TypeScript, and Supabase.

## Running the App:

Use **Node 22.13+ within Node 22**, **npm 10**, and **Expo Go compatible with SDK
57**. `.nvmrc` selects Node 22 if you use nvm. Docker and the Supabase CLI are not
required to run the app.

Set up `.env.local` using [Connecting to Supabase](#connecting-to-supabase), then
install dependencies and start Expo:

```sh
npm ci
npm start
```

Scan the QR code with Expo Go on a phone on the same Wi-Fi. Before signing in
for the first time, register your [Expo Go callback](#expo-go-callback).

If the phone cannot connect or Supabase shows "Sorry, you have been blocked,"
stop Expo with Ctrl+C and try `npm start -- --tunnel`. Both devices need internet
access. The tunnel helper is included in `npm ci`; no global installation is
needed. Register the new callback URL when switching to a tunnel.

Use `npm run web` for a browser preview.

## Connecting to Supabase:

Shared project: [SlugNav](https://supabase.com/dashboard/project/sfpruukagfcjkkhtswlo).

1. Copy `.env.example` to `.env.local`. The project URL is already filled in.
2. Get the **publishable key** (`sb_publishable_...`) from the project's Connect
   dialog or API Keys settings and set `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
3. Restart Expo to load the environment settings.

Local environment files are ignored by Git. `EXPO_PUBLIC_` values are bundled
into the app: never use a secret/service-role key, database password, or access
token here. Running the app only needs the project URL and publishable key.

Use `getSupabase()` from `@/lib/supabase` for auth and database requests. It
requires the environment configuration above. Session persistence and native
foreground refresh are configured. Native sessions use AsyncStorage, which is
not encrypted storage.

### Google sign-in

The Google provider and signup restrictions are shared across the team.

- Google OAuth: **External** audience, **Web application** client. See the
  [official setup guide](https://supabase.com/docs/guides/auth/social-login/auth-google).
  Google callback: `https://sfpruukagfcjkkhtswlo.supabase.co/auth/v1/callback`.
- Supabase: Google enabled; email and anonymous sign-ins disabled; new-user
  signups enabled. Keep **Skip nonce checks** and **Allow users without an email**
  off. Google client ID/secret stay in Supabase; no extra app environment variables.
- Development Site URL: `http://localhost:8081`. Allowed app redirects:
  `http://localhost:8081/auth/callback` and `slugnav://auth/callback`.

The [SQL migration](supabase/migrations/20261016000000_ucsc_google_auth.sql) defines
the UCSC signup restrictions. Apply it, then enable **Before User Created** under
**Authentication → Auth Hooks**, using **Postgres**, schema `public`, and function
`before_ucsc_user_created`.

### Expo Go callback

Each teammate running their own Metro server registers their own callback.
The same steps apply to LAN and tunnel URLs:

1. Copy the full `exp://…` URL shown beside the terminal QR code and append
   `/--/auth/callback`, preserving any port. For example:

   ```text
   Metro URL:    exp://abc123.exp.direct
   Callback URL: exp://abc123.exp.direct/--/auth/callback
   ```

2. Open [Supabase URL Configuration](https://supabase.com/dashboard/project/sfpruukagfcjkkhtswlo/auth/url-configuration)
   → **Redirect URLs → Add URL**, paste your callback, and save. Keep the other
   teammates' URLs. Google Console and `.env.local` need no callback changes.

Register it once and update it only if Metro shows a different URL, such as
after an IP/port change or switching between LAN and tunnel mode. Tunnel
addresses normally persist for the same project, Expo account, and port while
`.expo/` is retained. Use exact callbacks so the allow list covers the team's
servers.

For a stable callback across devices, Expo recommends
[development builds](https://docs.expo.dev/guides/authentication/). Installed
SlugNav builds use the existing `slugnav://auth/callback` redirect.

### Walking routes

Call `getWalkingRoute(start, destination)` from `@/lib/walkingRoute`, passing
`{ latitude, longitude }` for each location. It returns `geometry` (a GeoJSON
LineString with longitude/latitude pairs), `distanceMeters`, `durationSeconds`,
and `attribution`. Requires a signed-in user; display the attribution with routes.
Coordinates are sent to Supabase and ORS.

Add an [ORS API key](https://api.heigit.org/) as `ORS_API_KEY` under Supabase
**Edge Functions → Secrets**, not in the app's `.env.local`.

To deploy, use **Edge Functions → Deploy a new function → Via Editor** in
the dashboard. Name it `walking-route`, copy `index.ts` and `handler.ts` from
`supabase/functions/walking-route/` into matching files in the editor, and deploy.
Keep JWT verification enabled. Keep the dashboard code in sync with this repository.

### Weekly schedule

**Filters → Class term** filters class browsing, schedules, and map/route search.
Manual classes remain visible. Update `CURRENT_TERM` in
`src/components/classes/class_list/classData.ts` each quarter (currently Fall 2026).

Open **My schedule** in Classes to see saved classes in **Calendar view** or
**List view**. The calendar shows Monday–Sunday in Pacific time, starting with
8 AM–8 PM and expanding for earlier or later meetings. Tap a meeting for its
full details and **Remove** action. Classes without usable times appear under
**Time unavailable**, where they can also be removed. Both views share **Search
classes**. Removing a class removes all its meetings from your schedule; removing
a manual class deletes its private details.

### Notifications

Call `sendNotification(title, body)` from `@/lib/notifications` to request an
immediate local notification on iOS or Android. It requests permission when
needed and returns a notification ID, or `null` if permission is denied. Device
errors reject the promise. It does not schedule future reminders.

For weekly class reminders, first apply
[`20261124000000_notification_preferences.sql`](supabase/migrations/20261124000000_notification_preferences.sql)
to Supabase once. It adds owner-only notification preferences; the matching
[rollback](supabase/rollbacks/20261124000000_notification_preferences.rollback.sql)
removes that table and its saved preferences. No Edge Function or server job is needed.

Open **Settings** from the home screen on web, iOS, or Android. Reminders start
off, with a 30-minute lead time; **Save settings** updates your account preferences.
Phones apply changes on login or when returning to the app. Enabling on a phone
asks for notification permission when needed; denying permission still saves
the preference, but that phone cannot deliver reminders until permission is
allowed. Loading and saving preferences requires a connection, but registered
weekly reminders do not.

Each meeting weekday has one repeating notification. Rules continue through
breaks until the schedule/settings change or the account signs out on that device.
Class times are Pacific. On Android, reopen SlugNav after a time zone or daylight saving change to refresh weekly alarms.
Other devices keep their old rules until their next successful app check. Web
can edit preferences but does not deliver notifications.

Before release, test an installed build on both iOS and Android: save a class
with a reminder a few minutes away, verify delivery with the app closed, verify
a future occurrence after reboot without reopening, and disable reminders to
verify cancellation. Record device/OS versions and results in the PR. Mocked
tests and export do not verify native delivery; phone settings may delay or
silence alerts, and powered-off occurrences are not replayed by the app.

## Useful Terminal Commands

| Command | Purpose |
| --- | --- |
| `npm start` | Start Expo Go over the local network (default) |
| `npm start -- --tunnel` | Fallback for connection problems or blocked LAN callbacks |
| `npm run web` | Open the web preview |
| `npm run ios` / `npm run android` | Open an installed simulator/emulator |
| `npm run typecheck` | Check TypeScript |
| `npm test` | Run unit, component, and database tests locally |
| `npm run test:coverage` | Run tests with coverage reports in `coverage/` |
| `npm run export` | Check production bundling for iOS, Android, and web |
| `npm run scrape:local` | Scrapes class info off PISA UCSC and puts it onto your browser |
| `npm run scrape:export` | Scrapes class info off PISA UCSC and puts it onto Supabase Database |
| `npm run locations:export` | Imports known classrooms/buildings into places and links catalog classes; see [setup](docs/class-schema.md#classroom-and-building-places). |
| `npm run check:scripts` | Run TypeScript, ESLint, and tests with coverage |

Bundling does not test native device behavior.

Tests use Node's test runner and PGlite for data/database behavior, and
Jest with React Native Testing Library for components. They use synthetic data
and do not connect to the shared Supabase project.

CI runs TypeScript, ESLint, and tests with coverage on PRs into `main` and pushes
to `main`. Reports include untested `.ts` and `.tsx` source files, excluding
type-only `types.ts` and declaration files. Coverage also includes Edge Function
`handler.ts` files.

For PRs, at least **80% of added or modified measured source lines** must be
covered by tests, combining both reports. Unchanged code is not subject to this
target. Changes with no added or modified measured source lines pass the check.

## Working on the Project

- Screens and navigation: `src/app/`. Keep reusable code outside that directory.
- Shared Supabase client: `src/lib/supabase.ts`; native refresh hook: `src/hooks/`.
- Work on feature branches and open PRs into `main`.
- Use `npx expo install <package>` for native dependencies. Commit `package.json`
  and `package-lock.json` together; teammates install with `npm ci`.
- Run `npm run check:scripts` and `npm run export` before review. Bundling and
  device behavior need verification beyond CI.
- Database contributors can use the Supabase CLI for versioned SQL migrations.
  Add tables, explicit permissions, and row-level security policies together;
  test access as different users before deploying to the shared project. See the
  [class schema](docs/class-schema.md) for tables, access rules, and SQL setup
  required for saving classes. `supabase/classes.sql` is a destructive class-data
  reset, not a routine setup step for each teammate.
- Adding places requires applying
  [`20261103000000_places.sql`](supabase/migrations/20261103000000_places.sql)
  once in Supabase SQL Editor. On the home map, choose **Add place**, tap a
  location, enter its name/type, and save.
- Place voting, comments, and reports require applying
  [`20261104000000_place_feedback.sql`](supabase/migrations/20261104000000_place_feedback.sql)
  once in Supabase SQL Editor. Students can vote on predefined options by place
  type, like locations, leave comments, and submit reports for review. In the top
  navigation bar, **Feedback and Report** allows students to view and manage their
  submitted comments, votes/likes, and reports.
- Home and route searches share full-screen results and the same **Filters**.
  Focus search to browse or type to narrow the results. Category and distance
  filters apply together to results: **All places** has no distance
  limit; **Near me** includes mapped places within 1,000 ft in a straight line
  and requires location access. Classes linked to a classroom or building place
  can be selected on the map or as route endpoints, and participate in Near me.
  Unmapped classes retain their meeting text and are excluded from Near me.
  Tap a place or mapped class to show its map pin or choose it as a route endpoint. The map shows the selected
  place, your location when enabled, and any active route. Browsing or changing
  filters keeps the selected place until you choose another one.

`npm audit` currently reports upstream Expo dependency advisories. Review them
before releases; `npm audit fix --force` can break Expo SDK compatibility.

**Setup References:**
- [Expo / Expo Go](https://docs.expo.dev/get-started/create-a-project/)
- [Supabase React Native](https://supabase.com/docs/guides/auth/quickstarts/react-native).
- Planning:
  - [Release Plan](./RELEASE_PLAN.md).
  - [Sprint 1](./sprint_plans/sprint1.md)
  - [Sprint 2](./sprint_plans/sprint2.md)
