import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const alice = "00000000-0000-4000-8000-000000000001";
const bob = "00000000-0000-4000-8000-000000000002";
const charlie = "00000000-0000-4000-8000-000000000003";

const sql = (path) =>
  readFile(new URL(`../../supabase/${path}`, import.meta.url), "utf8");

const asUser = async (id, email = "student@ucsc.edu") => {
  await db.exec("reset role; set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
  await db.query("select set_config('request.jwt.claim.email', $1, false)", [
    email,
  ]);
};

const asSignedOut = async () => {
  await db.exec("reset role; set role anon");
  await db.query("select set_config('request.jwt.claim.sub', '', false)");
  await db.query("select set_config('request.jwt.claim.email', '', false)");
};

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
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
    await sql("migrations/20261201000000_improve_points_and_moderation.sql"),
  );
});

beforeEach(async () => {
  await db.exec(`
    reset role;
    truncate auth.users, public.places, public.place_votes, public.place_comments,
             public.place_photos, public.place_reports, public.comment_reports,
             public.user_points, public.user_profiles, public.moderators
             restart identity cascade;
    insert into auth.users values ('${alice}'), ('${bob}'), ('${charlie}');
    insert into public.moderators (email) values ('bli312@ucsc.edu'), ('dpham26@ucsc.edu');
  `);
});

after(() => db.close());

test("comment points require >= 5 trimmed chars and enforce 30 pts/day cap", async () => {
  await asUser(alice, "alice@ucsc.edu");
  const {
    rows: [place],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Bathroom #2', 'bathroom', 37.0, -122.06) returning id",
  );

  // Short comment (< 5 chars) posts but gets 0 pts
  const {
    rows: [shortComment],
  } = await db.query(
    "insert into public.place_comments (place_id, content) values ($1, '  ok  ') returning id",
    [place.id],
  );
  const {
    rows: [shortStatus],
  } = await db.query(
    "select * from public.get_contribution_point_status('comment', $1)",
    [String(shortComment.id)],
  );
  assert.equal(shortStatus.points_awarded, 0);
  assert.match(shortStatus.description, /5 characters/);

  // Next 3 valid comments earn +10 each (30 total)
  for (let i = 1; i <= 3; i += 1) {
    const {
      rows: [c],
    } = await db.query(
      "insert into public.place_comments (place_id, content) values ($1, $2) returning id",
      [place.id, `Helpful tip #${i}`],
    );
    const {
      rows: [st],
    } = await db.query(
      "select * from public.get_contribution_point_status('comment', $1)",
      [String(c.id)],
    );
    assert.equal(st.points_awarded, 10);
  }

  // 4th valid comment today earns 0 pts due to 30 pts/day cap
  const {
    rows: [fourthComment],
  } = await db.query(
    "insert into public.place_comments (place_id, content) values ($1, 'Fourth helpful comment today') returning id",
    [place.id],
  );
  const {
    rows: [fourthStatus],
  } = await db.query(
    "select * from public.get_contribution_point_status('comment', $1)",
    [String(fourthComment.id)],
  );
  assert.equal(fourthStatus.points_awarded, 0);
  assert.match(fourthStatus.description, /Daily comment points limit/);

  const {
    rows: [rank],
  } = await db.query("select * from public.get_user_rank($1)", [alice]);
  assert.equal(Number(rank.total_points), 80); // 50 place + 30 comments
  assert.equal(Number(rank.contributions_count), 4);
});

test("places (3/day), photos (3/day), and votes (5/day) enforce daily caps", async () => {
  await asUser(alice, "alice@ucsc.edu");

  const placeIds = [];
  for (let i = 1; i <= 4; i += 1) {
    const {
      rows: [p],
    } = await db.query(
      "insert into public.places (name, type, latitude, longitude) values ($1, 'classroom', 37.0, -122.06) returning id",
      [`Room ${i}`],
    );
    placeIds.push(p.id);
    const {
      rows: [st],
    } = await db.query(
      "select * from public.get_contribution_point_status('place', $1)",
      [String(p.id)],
    );
    assert.equal(st.points_awarded, i <= 3 ? 50 : 0);
  }

  for (let i = 1; i <= 4; i += 1) {
    const {
      rows: [photo],
    } = await db.query(
      "insert into public.place_photos (place_id, storage_path) values ($1, $2) returning id",
      [placeIds[0], `${alice}/${placeIds[0]}/photo-${i}.jpg`],
    );
    const {
      rows: [st],
    } = await db.query(
      "select * from public.get_contribution_point_status('photo', $1)",
      [String(photo.id)],
    );
    assert.equal(st.points_awarded, i <= 3 ? 20 : 0);
  }

  // 5 votes across places earn +5 each (25 total), 6th vote earns 0
  const voteTargets = [
    [placeIds[0], "like", "liked"],
    [placeIds[0], "outlets", "many"],
    [placeIds[0], "projector", "yes"],
    [placeIds[0], "wheelchair", "yes"],
    [placeIds[1], "like", "liked"],
    [placeIds[1], "outlets", "few"],
  ];
  for (let i = 0; i < voteTargets.length; i += 1) {
    const [pid, key, choice] = voteTargets[i];
    await db.query(
      "insert into public.place_votes (place_id, option_key, choice) values ($1, $2, $3)",
      [pid, key, choice],
    );
    const {
      rows: [st],
    } = await db.query(
      "select * from public.get_contribution_point_status('vote', $1)",
      [`${pid}:${key}`],
    );
    assert.equal(st.points_awarded, i < 5 ? 5 : 0);
  }
});

test("self-delete reverses without penalty; moderation removes with 50% penalty and floors total at 0", async () => {
  await asUser(alice, "alice@ucsc.edu");
  const {
    rows: [place],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Fake Fountain', 'water_fountain', 37.0, -122.06) returning id",
  );
  const {
    rows: [c1],
  } = await db.query(
    "insert into public.place_comments (place_id, content) values ($1, 'Alice first comment') returning id",
    [place.id],
  );
  const {
    rows: [c2],
  } = await db.query(
    "insert into public.place_comments (place_id, content) values ($1, 'Spam comment to moderate') returning id",
    [place.id],
  );

  // Alice self-deletes c1 -> soft-deleted, +10 reversed, no penalty
  await db.query("select public.delete_own_comment($1)", [c1.id]);
  const {
    rows: [afterSelfDelete],
  } = await db.query("select * from public.get_user_rank($1)", [alice]);
  assert.equal(Number(afterSelfDelete.total_points), 60); // 50 place + 10 c2

  // Bob reports c2 and place; Charlie & Bob & another user report place
  await asUser(bob, "bob@ucsc.edu");
  await db.query(
    "insert into public.comment_reports (comment_id, reason, details) values ($1, 'spam', 'Meaningless')",
    [c2.id],
  );
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'inaccurate')",
    [place.id],
  );

  await asUser(charlie, "charlie@ucsc.edu");
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'duplicate')",
    [place.id],
  );

  // Aggregated report summaries available without leaking reporter identities
  const { rows: summaries } = await db.query(
    "select * from public.get_place_report_summaries()",
  );
  assert.equal(summaries.length, 2);
  assert.equal(Number(summaries[0].total_reports), 2);

  // Moderator bli312@ucsc.edu removes c2 (-10 reversed + -5 penalty) then removes fake place (-50 reversed + -25 penalty)
  await asUser(bob, "bli312@ucsc.edu");
  await db.query("select public.moderate_remove_comment($1)", [c2.id]);
  const {
    rows: [afterCommentMod],
  } = await db.query("select * from public.get_user_rank($1)", [alice]);
  assert.equal(Number(afterCommentMod.total_points), 45); // 50 - 5

  await db.query("select public.moderate_remove_place($1)", [place.id]);
  const {
    rows: [afterPlaceMod],
  } = await db.query("select * from public.get_user_rank($1)", [alice]);
  // Raw sum is -30 (-5 + -25), floored to 0 on leaderboard
  assert.equal(Number(afterPlaceMod.total_points), 0);
  assert.equal(Number(afterPlaceMod.contributions_count), 0);

  // Alice's points history preserves full negative penalty entries
  await asUser(alice, "alice@ucsc.edu");
  const { rows: history } = await db.query(
    "select * from public.get_user_points_history(10)",
  );
  assert.deepEqual(
    history.map((h) => h.points),
    [-25, -5],
  );
});

test("moderator access is enforced in DB and add_moderator accepts only @ucsc.edu from moderators", async () => {
  // Regular student cannot access moderation RPCs or add moderators
  await asUser(alice, "student@ucsc.edu");
  const {
    rows: [isAliceMod],
  } = await db.query("select public.is_moderator() as ok");
  assert.equal(isAliceMod.ok, false);

  await assert.rejects(
    db.query("select public.add_moderator('student@ucsc.edu')"),
    /Only moderators/,
  );
  await assert.rejects(
    db.query("select * from public.list_moderators()"),
    /Only moderators/,
  );
  await assert.rejects(
    db.query("select * from public.get_reported_places_for_moderation()"),
    /Only moderators/,
  );
  await assert.rejects(
    db.query("insert into public.moderators (email) values ('hacker@ucsc.edu')"),
  );

  // bli312@ucsc.edu is a seeded moderator and can add a new @ucsc.edu developer
  await asUser(bob, "bli312@ucsc.edu");
  const {
    rows: [isMod],
  } = await db.query("select public.is_moderator() as ok");
  assert.equal(isMod.ok, true);

  await assert.rejects(
    db.query("select public.add_moderator('outsider@gmail.com')"),
    /@ucsc\.edu/,
  );

  await db.query("select public.add_moderator('  NewDev@UCSC.edu ')");
  const { rows: mods } = await db.query("select * from public.list_moderators()");
  assert.deepEqual(
    mods.map((m) => m.email),
    ["bli312@ucsc.edu", "dpham26@ucsc.edu", "newdev@ucsc.edu"],
  );

  // New developer now passes is_moderator()
  await asUser(charlie, "newdev@ucsc.edu");
  const {
    rows: [isNewDevMod],
  } = await db.query("select public.is_moderator() as ok");
  assert.equal(isNewDevMod.ok, true);

  await asSignedOut();
  await assert.rejects(db.query("select public.is_moderator()"));
});

test("rollback cleanly removes new objects and restores original points schema", async () => {
  const rollbackSql = await sql(
    "rollbacks/20261201000000_improve_points_and_moderation.rollback.sql",
  );
  await db.exec("reset role;");
  await db.exec(rollbackSql);

  const { rows: tables } = await db.query(
    "select tablename from pg_tables where schemaname = 'public' and tablename in ('moderators', 'comment_reports')",
  );
  assert.equal(tables.length, 0);

  await db.exec(
    await sql("migrations/20261201000000_improve_points_and_moderation.sql"),
  );
});
