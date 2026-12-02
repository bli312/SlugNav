# Class data schema

[`supabase/classes.sql`](../supabase/classes.sql) defines the class tables,
constraints, row-level security (RLS) policies, and manual-class creation function.

## `classes`

One row per class offering or private manual class.

| Field | Purpose |
| --- | --- |
| `id` | Generated `bigint` primary key, independent of PISA identifiers. |
| `owner_id` | Nullable reference to `auth.users.id`. Null means shared catalog; a user ID means private. |
| `code` | Optional full label, such as `CSE 115A - 02`; no separate section field. |
| `name` | Required, nonblank class name. |
| `instructor_name` | Optional instructor text. |
| `term` | Optional integer identifying the PISA quarter, such as `2268` for Fall 2026. |
| `class_number` | Optional integer identifying a PISA enrollment section within that quarter. |
| `location`, `day_and_time` | Optional raw PISA meeting text, displayed when there are no `class_meetings` rows. |
| `place_id` | Nullable reference to `places.id`: a mapped classroom, or its building when room coordinates are unavailable. Deleting the place clears this reference. |
| `updated_at` | Timestamp defaulting to insertion time. Writers must set it on updates to record when the row was refreshed. |

Imports use the unique `(term, class_number)` pair to identify an offering.
Private manual/custom classes must supply the owner's user ID and leave
`class_number` null. Every row still has its own generated `id`.

The importer uses `import_pisa_classes` to upsert by `(term, class_number)` and
replace the imported class's meetings in one transaction. Existing class IDs and
saved associations are preserved. Catalog rows have `owner_id = NULL`.
The raw meeting columns remain as a fallback for unrecognized schedule text.

## `class_meetings`

One row per meeting pattern. Monday/Wednesday at one time and Friday at another
are two rows referencing the same class.

| Field | Purpose |
| --- | --- |
| `id` | Generated `bigint` primary key. |
| `class_id` | Required `bigint` reference to `classes.id`. |
| `days_of_week` | Optional `smallint[]`; Monday = 1 through Sunday = 7. |
| `start_time`, `end_time` | Optional local times, interpreted in `America/Los_Angeles`. End must follow start when both are provided. |
| `starts_on`, `ends_on` | Optional dates limiting the schedule to its term/session. End cannot precede start. |
| `location_text` | Optional location as provided, including room names, `Online`, or `TBD`. |

Unknown meeting details stay null. These fields describe a recurring schedule,
not individual dated calendar events.

## `user_classes`

| Field | Purpose |
| --- | --- |
| `user_id` | Required UUID reference to `auth.users.id`. |
| `class_id` | Required `bigint` reference to `classes.id`. |

The pair is the primary key, preventing duplicate saves. Saving a catalog class
adds this association. Creating a manual class also creates its meetings and saved
association in one transaction, using `create_manual_class`.

In the app, removing a catalog class deletes only the saved association. Removing
a manual class deletes the private class; its meetings and association are removed
by cascading foreign keys.

## Access rules

- Signed-in students can read catalog classes and their own private classes and
  meetings. Only owners can create, edit, or delete private entries.
- Each student can read/add/remove only their own saved associations, and can
  save only classes they can access. Catalog visibility does not reveal who saved it.
- Logged-out requests have no access. Trusted backend/admin access manages the
  catalog; service-role credentials must never be included in the app.
- Foreign keys cascade deletes: deleting a class removes its meetings and saves;
  deleting a user removes their private classes and saved associations.

## Setup

Run the complete [`supabase/classes.sql`](../supabase/classes.sql) file in Supabase
SQL Editor after the team agrees to reset class data. **It deletes and recreates
`classes`, `class_meetings`, and `user_classes`, including all saved schedules.**
It does not change user accounts or the Google login setup. The catalog starts
empty; populate it with the importer below.

The file also installs `create_manual_class`, which uses the signed-in user's
permissions and RLS. Only authenticated users can call it.

For subsequent schema changes, add versioned migrations instead of rerunning this
reset script. Reconcile this manually applied baseline with migration history
before adopting CLI-based deployment.

## Importing PISA classes

Apply these migrations once in Supabase SQL Editor:

- [`20261102000000_remove_public_class_read.sql`](../supabase/migrations/20261102000000_remove_public_class_read.sql): removes the public-read policy left by the old `pisa_classes.sql`.
- [`20261102010000_import_pisa_meetings.sql`](../supabase/migrations/20261102010000_import_pisa_meetings.sql): installs the backend-only import function.

Set `BACKEND_SUPABASE_SECRET_KEY` in `.env.local` to a Supabase secret/service-role
key (never an `EXPO_PUBLIC_` variable). Run `npm run scrape:export` to scrape and import into `classes` and
`class_meetings`. Each request refreshes catalog meetings without changing saved
schedules or manual classes. `updated_at` records the import time.

## Classroom and building places

1. Apply [`20261202000000_class_places.sql`](../supabase/migrations/20261202000000_class_places.sql) after the existing class and places schemas.
2. With the backend key configured above, run `npm run locations:export`. It imports the complete curated location dataset into `places`, links existing catalog classes, and prints counts of imported places, linked classes, and unmapped classes. No browser or local server is needed.
3. Future PISA imports link classes automatically. Rerun the locations exporter after correcting or adding coordinates.

The source is Ian's hand-entered [location mappings](../src/components/places/data/Locations.ts), [room coordinates](../src/components/places/data/RoomLocations.ts), and [building coordinates](../src/components/places/data/BuildingLocations.ts). The room file references Google Maps and UCSC's campus map; it does not record provenance for every coordinate. A known incorrect B206 room coordinate is omitted, so that room uses its building.

Known room coordinates create `classroom` places. Rooms without usable coordinates share a `building` place. Students can search imported buildings and use them for routes. Students can add classrooms, bathrooms, and water fountains. `classes.place_id` is the sole reference: neither table has a `building_id`, and classes have no `classroom_id`.

Imported places have a unique `import_key` and a `pisa_names` array of room aliases. Only backend imports can write this metadata. Reimports update the same place IDs, preserving feedback and photos, and move class links from a building to a classroom when room coordinates become available. User-created places and private manual classes are left alone.

Matching ignores case, repeated whitespace, and PISA prefixes such as `LEC:`. Unknown, online, ambiguous, or multiple-room names stay unlinked; the importer never guesses by substring. Their original meeting text remains visible. Linked classes select their place in both map and route search, including the Near me filter.

The [rollback](../supabase/rollbacks/20261202000000_class_places.rollback.sql) removes class links and retains places and schedules. If imported places remain, it retains their import keys so a later import reuses their IDs and associated feedback. Building places must first be explicitly removed or reclassified before the rollback can restore the old place types.
