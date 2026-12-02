import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const ownerId = "00000000-0000-4000-8000-000000000001";
const devId = "00000000-0000-4000-8000-000000000002";
const reviewerId = "00000000-0000-4000-8000-000000000003";
const studentId = "00000000-0000-4000-8000-000000000004";
const reporterId = "00000000-0000-4000-8000-000000000005";

const sql = (path) =>
  readFile(new URL(`../../supabase/${path}`, import.meta.url), "utf8");

const asUser = async (id, email) => {
  await db.exec("reset role; set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: id, email }),
  ]);
};

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    grant usage on schema auth to anon, authenticated;

    create schema storage;
    create table storage.buckets (
      id text primary key, name text not null, public boolean default false,
      file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects (
      id uuid primary key default gen_random_uuid(),
      bucket_id text references storage.buckets(id),
      name text not null,
      owner uuid default auth.uid(),
      unique (bucket_id, name)
    );
    create function storage.foldername(name text) returns text[]
      language sql immutable as
      $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon, authenticated;
    grant select on storage.objects to anon;
    grant select, insert, delete on storage.objects to authenticated;
  `);

  await db.exec(await sql("migrations/20261103000000_places.sql"));
  await db.exec(await sql("migrations/20261104000000_place_feedback.sql"));
  await db.exec(await sql("migrations/20261113000000_place_photos.sql"));
  await db.exec(await sql("migrations/20261117000000_leaderboard.sql"));
  await db.exec(
    await sql("migrations/20261201000000_points_caps_and_comment_threading.sql"),
  );
  await db.exec(
    await sql("migrations/20261201010000_flagged_pins_roles_and_moderation.sql"),
  );
});

beforeEach(async () => {
  await db.exec(`
    reset role;
    truncate auth.users, public.places, public.place_votes, public.place_comments,
             public.place_photos, public.place_reports, public.comment_reports,
             public.photo_reports, public.user_points, public.user_profiles,
             public.moderators, public.moderation_actions
             restart identity cascade;
    insert into auth.users values
      ('${ownerId}'), ('${devId}'), ('${reviewerId}'), ('${studentId}'), ('${reporterId}');
    insert into public.moderators (email, role) values
      ('bli312@ucsc.edu', 'owner'),
      ('dpham26@ucsc.edu', 'developer'),
      ('reviewer@ucsc.edu', 'reviewer');
  `);
});

after(() => db.close());

test("US-4.10-T-1 AC1: role hierarchy: owner manages devs/reviewers, dev manages reviewers only, reviewer cannot manage team", async () => {
  await asUser(studentId, "student@ucsc.edu");
  await assert.rejects(
    db.query("select public.update_moderator_role('dpham26@ucsc.edu', 'reviewer')"),
    /Only the owner/,
  );
  await assert.rejects(
    db.query("select public.add_moderator('newrev@ucsc.edu', 'reviewer')"),
    /Only moderators/,
  );

  await asUser(reviewerId, "reviewer@ucsc.edu");
  await assert.rejects(
    db.query("select public.add_moderator('newrev@ucsc.edu', 'reviewer')"),
    /Reviewers cannot manage/,
  );

  await asUser(devId, "dpham26@ucsc.edu");
  await assert.rejects(
    db.query("select public.add_moderator('newdev@ucsc.edu', 'developer')"),
    /Developers can only add reviewers/,
  );
  await db.query("select public.add_moderator('newrev@ucsc.edu', 'reviewer')");
  await assert.rejects(
    db.query(
      "select public.update_moderator_role('newrev@ucsc.edu', 'developer')",
    ),
    /Only the owner/,
  );
  await db.query("select public.remove_moderator('newrev@ucsc.edu')");
  await assert.rejects(
    db.query("select public.remove_moderator('bli312@ucsc.edu')"),
    /Owner cannot be removed/,
  );

  await asUser(ownerId, "bli312@ucsc.edu");
  await db.query("select public.add_moderator('newdev@ucsc.edu', 'developer')");
  await db.query("select public.update_moderator_role('newdev@ucsc.edu', 'reviewer')");
  await db.query("select public.remove_moderator('newdev@ucsc.edu')");
  await assert.rejects(
    db.query("select public.update_moderator_role('bli312@ucsc.edu', 'reviewer')"),
    /Owner role cannot be modified/,
  );
});

test("US-4.10-T-1 AC4 AC5 AC6: photo reports, moderation removal, report status retention, outer-table ID RLS, and role-based undo", async () => {
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [place],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Bathroom 1', 'bathroom', 37.0, -122.06) returning id",
  );
  const photoPath = `${studentId}/${place.id}/bad.jpg`;
  const {
    rows: [photo],
  } = await db.query(
    "insert into public.place_photos (place_id, storage_path) values ($1, $2) returning id",
    [place.id, photoPath],
  );
  await db.query(
    "insert into storage.objects (bucket_id, name) values ('place-photos', $1)",
    [photoPath],
  );
  const {
    rows: [comment],
  } = await db.query(
    "insert into public.place_comments (place_id, content) values ($1, 'Spam comment here') returning id",
    [place.id],
  );
  // Simulate place points earned yesterday so we verify undo restores original created_at
  const yesterdayIso = "2026-11-01T12:00:00.000Z";
  await db.exec("reset role");
  await db.query(
    "update public.user_points set created_at = $1 where user_id = $2 and reference_type = 'place' and reference_id = $3",
    [yesterdayIso, studentId, String(place.id)],
  );

  // Another user's place & photo (not reported by student) to verify qualified ID RLS
  await asUser(ownerId, "bli312@ucsc.edu");
  const {
    rows: [unrelatedPlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Unrelated Hidden', 'bathroom', 37.01, -122.06) returning id",
  );
  const {
    rows: [unrelatedPhoto],
  } = await db.query(
    "insert into public.place_photos (place_id, storage_path) values ($1, $2) returning id",
    [unrelatedPlace.id, `${ownerId}/${unrelatedPlace.id}/u.jpg`],
  );

  // Non-mod reporter cannot forge moderation status/review columns on insert
  await asUser(reporterId, "reporter@ucsc.edu");
  await assert.rejects(
    db.query(
      "insert into public.photo_reports (photo_id, reason, status) values ($1, 'blurry', 'approved')",
      [photo.id],
    ),
  );
  await assert.rejects(
    db.query(
      "insert into public.comment_reports (comment_id, reason, reviewed_by_email) values ($1, 'spam', 'fake@ucsc.edu')",
      [comment.id],
    ),
  );
  await assert.rejects(
    db.query(
      "insert into public.place_reports (place_id, reason, reviewed_at) values ($1, 'closed', now())",
      [place.id],
    ),
  );

  // Storage object is readable by signed-in users while photo is active
  const { rows: liveStorageRows } = await db.query(
    "select name from storage.objects where bucket_id = 'place-photos' and name = $1",
    [photoPath],
  );
  assert.deepEqual(liveStorageRows.map((r) => r.name), [photoPath]);

  await db.query(
    "insert into public.photo_reports (photo_id, reason, details) values ($1, 'blurry', 'Too dark')",
    [photo.id],
  );
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'closed')",
    [place.id],
  );

  // Reviewer reports photo, comment, and place as well, then moderates photo/comment
  await asUser(reviewerId, "reviewer@ucsc.edu");
  await db.query(
    "insert into public.photo_reports (photo_id, reason, details) values ($1, 'blurry', 'Too dark')",
    [photo.id],
  );
  await db.query(
    "insert into public.comment_reports (comment_id, reason) values ($1, 'spam')",
    [comment.id],
  );
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'closed')",
    [place.id],
  );

  // Reviewer removes photo (-10 penalty, +20 revoked -> total 60) and comment (-5 penalty, +10 revoked -> total 45)
  await db.query("select public.moderate_remove_photo($1)", [photo.id]);
  await db.query("select public.moderate_remove_comment($1)", [comment.id]);
  const {
    rows: [afterPhotoCommentMod],
  } = await db.query("select * from public.get_user_rank($1)", [studentId]);
  assert.equal(Number(afterPhotoCommentMod.total_points), 35); // 50 place - 10 photo penalty - 5 comment penalty

  // Non-mod reporter sees status = 'approved' but CANNOT read reviewed_by_email
  await asUser(reporterId, "reporter@ucsc.edu");
  const { rows: photoReports } = await db.query(
    "select status from public.photo_reports where photo_id = $1",
    [photo.id],
  );
  assert.equal(photoReports[0].status, "approved");
  await assert.rejects(
    db.query("select reviewed_by_email from public.photo_reports"),
  );

  // Developer removes the place + unrelatedPlace + unrelatedPhoto
  await asUser(devId, "dpham26@ucsc.edu");
  await db.query("select public.moderate_remove_place($1)", [place.id]);
  await db.query("select public.moderate_remove_place($1)", [unrelatedPlace.id]);
  await db.query("select public.moderate_remove_photo($1)", [unrelatedPhoto.id]);
  const {
    rows: [afterPlaceMod],
  } = await db.query("select * from public.get_user_rank($1)", [studentId]);
  assert.equal(Number(afterPlaceMod.total_points), 0); // floored at 0

  // Non-mod reporter CANNOT see unrelated deleted place, unrelated deleted photo, or moderated comment
  await asUser(reporterId, "reporter@ucsc.edu");
  const { rows: repPlaces } = await db.query(
    "select id from public.places where id in ($1, $2)",
    [place.id, unrelatedPlace.id],
  );
  assert.deepEqual(
    repPlaces.map((r) => r.id),
    [place.id],
  );
  const { rows: repPhotos } = await db.query(
    "select id from public.place_photos where id in ($1, $2)",
    [photo.id, unrelatedPhoto.id],
  );
  assert.deepEqual(
    repPhotos.map((r) => r.id),
    [photo.id],
  );
  const { rows: hiddenComment } = await db.query(
    "select id from public.place_comments where id = $1",
    [comment.id],
  );
  assert.equal(hiddenComment.length, 0);

  // Removed photo's Storage object is hidden from ordinary students AND author, but readable by moderators
  const { rows: repStorageRows } = await db.query(
    "select name from storage.objects where bucket_id = 'place-photos' and name = $1",
    [photoPath],
  );
  assert.equal(repStorageRows.length, 0);
  await asUser(studentId, "student@ucsc.edu");
  const { rows: authorStorageRows } = await db.query(
    "select name from storage.objects where bucket_id = 'place-photos' and name = $1",
    [photoPath],
  );
  assert.equal(authorStorageRows.length, 0);

  // Moderator CAN inspect deleted place/comment/photo and Storage object
  await asUser(devId, "dpham26@ucsc.edu");
  const { rows: devReadModComment } = await db.query(
    "select id from public.place_comments where id = $1",
    [comment.id],
  );
  assert.equal(devReadModComment.length, 1);
  const { rows: modStorageRows } = await db.query(
    "select name from storage.objects where bucket_id = 'place-photos' and name = $1",
    [photoPath],
  );
  assert.deepEqual(modStorageRows.map((r) => r.name), [photoPath]);

  // Reviewer tries to undo Developer's action -> rejected!
  await asUser(reviewerId, "reviewer@ucsc.edu");
  const { rows: allHistory } = await db.query(
    "select * from public.get_moderation_history('all', 20)",
  );
  const devPlaceAction = allHistory.find(
    (a) => a.actor_email === "dpham26@ucsc.edu" && a.target_id === place.id,
  );
  const revPhotoAction = allHistory.find(
    (a) => a.actor_email === "reviewer@ucsc.edu" && a.target_type === "photo",
  );

  await assert.rejects(
    db.query("select public.undo_moderation_action($1)", [devPlaceAction.id]),
    /Reviewers can only undo their own/,
  );

  // Reviewer CAN undo their own photo removal -> filtered out from active history & Storage file readable again
  await db.query("select public.undo_moderation_action($1)", [revPhotoAction.id]);
  const { rows: remainingMy } = await db.query(
    "select * from public.get_moderation_history('my', 20)",
  );
  assert.ok(!remainingMy.some((a) => a.id === revPhotoAction.id));
  await asUser(reporterId, "reporter@ucsc.edu");
  const { rows: restoredStorageRows } = await db.query(
    "select name from storage.objects where bucket_id = 'place-photos' and name = $1",
    [photoPath],
  );
  assert.deepEqual(restoredStorageRows.map((r) => r.name), [photoPath]);

  // Developer CAN undo Developer's place removal, preserving yesterday's original created_at (does not consume today's cap)
  await asUser(devId, "dpham26@ucsc.edu");
  await db.query("select public.undo_moderation_action($1)", [devPlaceAction.id]);
  const {
    rows: [revertedPlace],
  } = await db.query("select deleted_at from public.places where id = $1", [
    place.id,
  ]);
  assert.equal(revertedPlace.deleted_at, null);
  const {
    rows: [restoredPoint],
  } = await db.query(
    "select created_at from public.user_points where user_id = $1 and reference_type = 'place' and reference_id = $2",
    [studentId, String(place.id)],
  );
  assert.equal(restoredPoint.created_at.toISOString(), yesterdayIso);

  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [newTodayPlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Today Spot', 'bathroom', 37.02, -122.06) returning id",
  );
  const {
    rows: [todayStatus],
  } = await db.query(
    "select points_awarded from public.get_contribution_point_status('place', $1)",
    [String(newTodayPlace.id)],
  );
  assert.equal(todayStatus.points_awarded, 50);
});

test("US-4.10-T-1 AC8: moderation rollback cleans up soft-deleted items, roles, photo_reports, and ledger cleanly", async () => {
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [livePlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Live RB Place', 'bathroom', 37.0, -122.06) returning id",
  );
  const {
    rows: [deletedPlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Moderated RB Place', 'bathroom', 37.01, -122.06) returning id",
  );
  const {
    rows: [deletedPhoto],
  } = await db.query(
    "insert into public.place_photos (place_id, storage_path) values ($1, $2) returning id",
    [livePlace.id, `${studentId}/${livePlace.id}/mod.jpg`],
  );
  await asUser(devId, "dpham26@ucsc.edu");
  await db.query("select public.moderate_remove_place($1)", [deletedPlace.id]);
  await db.query("select public.moderate_remove_photo($1)", [deletedPhoto.id]);

  await db.exec("reset role;");
  await db.exec(
    await sql("rollbacks/20261201010000_flagged_pins_roles_and_moderation.rollback.sql"),
  );

  const { rows: tables } = await db.query(
    "select tablename from pg_tables where schemaname = 'public' and tablename in ('moderators', 'photo_reports', 'moderation_actions')",
  );
  assert.equal(tables.length, 0);

  await asUser(studentId, "student@ucsc.edu");
  const { rows: remainingPlaces } = await db.query(
    "select id from public.places where id in ($1, $2)",
    [livePlace.id, deletedPlace.id],
  );
  assert.deepEqual(remainingPlaces.map((r) => r.id), [livePlace.id]);
  const { rows: remainingPhotos } = await db.query(
    "select id from public.place_photos where id = $1",
    [deletedPhoto.id],
  );
  assert.equal(remainingPhotos.length, 0);

  await db.exec("reset role;");
  await db.exec(
    await sql("migrations/20261201010000_flagged_pins_roles_and_moderation.sql"),
  );
});
