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
    await sql("migrations/20261201000000_points_caps_and_comment_threading.sql"),
  );
});

beforeEach(async () => {
  await db.exec(`
    reset role;
    truncate auth.users, public.places, public.place_votes, public.place_comments,
             public.place_photos, public.place_reports, public.comment_reports,
             public.user_points, public.user_profiles
             restart identity cascade;
    insert into auth.users values ('${alice}'), ('${bob}'), ('${charlie}');
  `);
});

after(() => db.close());

test("US-4.10-T-1 AC1: comment points require >= 5 trimmed chars, enforce 30 pts/day cap, and ignore backdated timestamps", async () => {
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

  // Next 3 backdated comments earn +10 each (30 total) using server now()
  for (let i = 1; i <= 3; i += 1) {
    const {
      rows: [c],
    } = await db.query(
      "insert into public.place_comments (place_id, content, created_at) values ($1, $2, $3) returning id",
      [place.id, `Helpful tip #${i}`, `2020-01-0${i}T12:00:00Z`],
    );
    const {
      rows: [st],
    } = await db.query(
      "select * from public.get_contribution_point_status('comment', $1)",
      [String(c.id)],
    );
    assert.equal(st.points_awarded, 10);
  }

  // 4th..6th backdated comments still earn 0 pts because awards use now()
  for (let i = 4; i <= 6; i += 1) {
    const {
      rows: [c],
    } = await db.query(
      "insert into public.place_comments (place_id, content, created_at) values ($1, $2, $3) returning id",
      [place.id, `Backdated helpful comment #${i}`, `2020-01-0${i}T12:00:00Z`],
    );
    const {
      rows: [st],
    } = await db.query(
      "select * from public.get_contribution_point_status('comment', $1)",
      [String(c.id)],
    );
    assert.equal(st.points_awarded, 0);
    assert.match(st.description, /Daily comment points limit/);
  }

  const {
    rows: [rank],
  } = await db.query("select * from public.get_user_rank($1)", [alice]);
  assert.equal(Number(rank.total_points), 80); // 50 place + 30 comments
  assert.equal(Number(rank.contributions_count), 4);
});

test("US-4.10-T-1 AC1: places (3/day), photos (3/day), and votes (5/day) enforce daily caps and validate votes", async () => {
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

  await assert.rejects(
    db.query(
      "insert into public.place_votes (place_id, option_key, choice) values ($1, 'bogus', 'x')",
      [placeIds[0]],
    ),
    /Invalid vote/,
  );
});

test("US-4.10-T-1 AC5 AC6: self-delete reverses without penalty and DB RLS/RPC enforce hierarchical comment visibility", async () => {
  await asUser(alice, "alice@ucsc.edu");
  const {
    rows: [place],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('McHenry Study', 'classroom', 37.0, -122.06) returning id",
  );
  const {
    rows: [rootToDelete],
  } = await db.query(
    "insert into public.place_comments (place_id, content) values ($1, 'Secret deleted root comment') returning id",
    [place.id],
  );
  const {
    rows: [activeRoot],
  } = await db.query(
    "insert into public.place_comments (place_id, content) values ($1, 'Active top comment') returning id",
    [place.id],
  );
  const {
    rows: [subToDelete],
  } = await db.query(
    "insert into public.place_comments (place_id, parent_id, content) values ($1, $2, 'Secret deleted sub-reply') returning id",
    [place.id, activeRoot.id],
  );

  // Bob replies to both
  await asUser(bob, "bob@ucsc.edu");
  const {
    rows: [replyUnderDeletedRoot],
  } = await db.query(
    "insert into public.place_comments (place_id, parent_id, content) values ($1, $2, 'Reply to deleted root') returning id",
    [place.id, rootToDelete.id],
  );
  const {
    rows: [nestedUnderDeletedSub],
  } = await db.query(
    "insert into public.place_comments (place_id, parent_id, content) values ($1, $2, 'Visible nested reply') returning id",
    [place.id, subToDelete.id],
  );

  // Alice self-deletes rootToDelete and subToDelete -> points reversed with no penalty
  await asUser(alice, "alice@ucsc.edu");
  await db.query("select public.delete_own_comment($1)", [rootToDelete.id]);
  await db.query("select public.delete_own_comment($1)", [subToDelete.id]);
  const {
    rows: [afterSelfDelete],
  } = await db.query("select * from public.get_user_rank($1)", [alice]);
  assert.equal(Number(afterSelfDelete.total_points), 60); // 50 place + 10 activeRoot

  // Charlie cannot retrieve deleted comments or replies under deleted root via SQL or RPC
  await asUser(charlie, "charlie@ucsc.edu");
  const { rows: directRows } = await db.query(
    "select id from public.place_comments where id in ($1, $2, $3)",
    [rootToDelete.id, subToDelete.id, replyUnderDeletedRoot.id],
  );
  assert.equal(directRows.length, 0);

  const { rows: rpcVisible } = await db.query(
    "select id, parent_deleted from public.get_visible_place_comments($1)",
    [place.id],
  );
  assert.deepEqual(
    rpcVisible.map((r) => r.id).sort((a, b) => a - b),
    [activeRoot.id, nestedUnderDeletedSub.id].sort((a, b) => a - b),
  );
  assert.equal(
    rpcVisible.find((r) => r.id === nestedUnderDeletedSub.id).parent_deleted,
    true,
  );

  // Bob can still see his own reply in Feedback & Reports even under a deleted root
  await asUser(bob, "bob@ucsc.edu");
  const { rows: bobOwn } = await db.query(
    "select id from public.place_comments where id = $1",
    [replyUnderDeletedRoot.id],
  );
  assert.equal(bobOwn.length, 1);

  // Bob can report comments cleanly via comment_reports
  await db.query(
    "insert into public.comment_reports (comment_id, reason, details) values ($1, 'spam', 'Off-topic')",
    [activeRoot.id],
  );
});

test("US-4.10-T-1 AC3: leaderboard floors negative totals at 0 while preserving history entries", async () => {
  await db.exec(`
    reset role;
    insert into public.user_points (user_id, points, category, description, reference_type, reference_id)
    values ('${alice}', -25, 'moderation_penalty', 'Removed fake place (-50% penalty)', 'place_penalty', '1');
  `);
  await asUser(alice, "alice@ucsc.edu");
  const {
    rows: [rank],
  } = await db.query("select * from public.get_user_rank($1)", [alice]);
  assert.equal(Number(rank.total_points), 0);
  assert.equal(Number(rank.contributions_count), 0);

  const { rows: hist } = await db.query(
    "select points, description from public.get_user_points_history(10)",
  );
  assert.equal(hist[0].points, -25);
});

test("US-4.10-T-1 AC2: daily cap acquires transaction-scoped advisory lock per user and category", async () => {
  await asUser(alice, "alice@ucsc.edu");
  const {
    rows: [place],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Lock Spot', 'bathroom', 37.0, -122.06) returning id",
  );

  await assert.rejects(
    db.query("select public.lock_daily_points($1, 'add_comment')", [alice]),
  );

  await db.exec("begin");
  await db.query(
    "insert into public.place_comments (place_id, content) values ($1, 'Concurrent safe comment')",
    [place.id],
  );
  await db.exec("reset role");
  const {
    rows: [lockRow],
  } = await db.query(
    "select count(*)::int as cnt from pg_locks where locktype = 'advisory' and objsubid = 1",
  );
  assert.ok(lockRow.cnt >= 1);
  await db.exec("commit");

  const {
    rows: [afterCommitLock],
  } = await db.query(
    "select count(*)::int as cnt from pg_locks where locktype = 'advisory' and objsubid = 1",
  );
  assert.equal(afterCommitLock.cnt, 0);
});

test("US-4.10-T-1 AC8: rollback removes soft-deleted comments instead of exposing them publicly", async () => {
  await asUser(alice, "alice@ucsc.edu");
  const {
    rows: [place],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('RB Spot', 'bathroom', 37.0, -122.06) returning id",
  );
  const {
    rows: [deletedComment],
  } = await db.query(
    "insert into public.place_comments (place_id, content) values ($1, 'Private deleted root') returning id",
    [place.id],
  );
  const {
    rows: [activeComment],
  } = await db.query(
    "insert into public.place_comments (place_id, content) values ($1, 'Public live comment') returning id",
    [place.id],
  );

  await asUser(bob, "bob@ucsc.edu");
  const {
    rows: [replyUnderDeleted],
  } = await db.query(
    "insert into public.place_comments (place_id, parent_id, content) values ($1, $2, 'Reply under deleted root') returning id",
    [place.id, deletedComment.id],
  );

  await asUser(alice, "alice@ucsc.edu");
  await db.query("select public.delete_own_comment($1)", [deletedComment.id]);

  await db.exec("reset role;");
  await db.exec(
    await sql("rollbacks/20261201000000_points_caps_and_comment_threading.rollback.sql"),
  );

  const { rows: tables } = await db.query(
    "select tablename from pg_tables where schemaname = 'public' and tablename = 'comment_reports'",
  );
  assert.equal(tables.length, 0);

  await asUser(bob, "bob@ucsc.edu");
  const { rows: visibleAfterRollback } = await db.query(
    "select id from public.place_comments where id in ($1, $2, $3) order by id",
    [deletedComment.id, activeComment.id, replyUnderDeleted.id],
  );
  assert.deepEqual(
    visibleAfterRollback.map((r) => r.id),
    [activeComment.id],
  );

  await db.exec("reset role;");
  await db.exec(
    await sql("migrations/20261201000000_points_caps_and_comment_threading.sql"),
  );
});
