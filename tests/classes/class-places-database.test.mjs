import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const alice = "00000000-0000-4000-8000-000000000001";
const bob = "00000000-0000-4000-8000-000000000002";
const sql = (path) =>
  readFile(new URL(`../../supabase/${path}`, import.meta.url), "utf8");
const migration = await sql("migrations/20261202000000_class_places.sql");
const rollback = await sql(
  "rollbacks/20261202000000_class_places.rollback.sql",
);
const room = {
  import_key: "pisa:room:101",
  pisa_names: ["sample 101"],
  name: "Sample 101",
  type: "classroom",
  latitude: 37,
  longitude: -122,
};
const building = {
  ...room,
  import_key: "pisa:building",
  pisa_names: ["sample 102", "sample 103"],
  name: "Sample Building",
  type: "building",
};
const importPlaces = (places = [room, building]) =>
  db.query("select public.import_class_places($1::jsonb)", [
    JSON.stringify(places),
  ]);
const rows = async (query) => (await db.query(query)).rows;
const asUser = async (id) => {
  await db.exec("reset role; set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
};

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
  `);
  for (const file of [
    "classes.sql",
    "migrations/20261103000000_places.sql",
    "migrations/20261102010000_import_pisa_meetings.sql",
  ])
    await db.exec(await sql(file));
  await db.exec(migration);
});
after(() => db.close());
beforeEach(async () => {
  await db.exec(`reset role;
    truncate auth.users, public.classes, public.places restart identity cascade;
    insert into auth.users values ('${alice}'), ('${bob}');
    insert into public.classes (name, location, owner_id) values
      ('Room class', E'\tLEC:  SAMPLE  101 ', null),
      ('Building class', 'DIS: Sample 102', null),
      ('Online class', 'Online', null),
      ('Unknown class', 'Sample 10', null),
      ('Private class', 'Sample 101', '${alice}');
    insert into public.user_classes values ('${alice}', 1);
    set role service_role;
  `);
});

test("importing places links existing classes exactly, preserves saves and IDs, and leaves private classes alone", async () => {
  assert.deepEqual((await importPlaces()).rows[0].import_class_places, {
    imported_places: 2,
    linked_classes: 2,
    unmapped_classes: 2,
  });
  const original = await rows(
    "select id, name, place_id from public.classes order by id",
  );
  assert.deepEqual(
    original.map((c) => c.place_id),
    [1, 2, null, null, null],
  );
  await importPlaces([{ ...room, latitude: 37.001 }, building]);
  assert.deepEqual(
    await rows("select id, name, place_id from public.classes order by id"),
    original,
  );
  assert.deepEqual(
    await rows(
      "select id, latitude, created_by from public.places order by id",
    ),
    [
      { id: 1, latitude: 37.001, created_by: null },
      { id: 2, latitude: 37, created_by: null },
    ],
  );
  await asUser(alice);
  assert.deepEqual(await rows("select class_id from public.user_classes"), [
    { class_id: 1 },
  ]);
});

test("future PISA imports and room changes refresh the single place reference without changing class IDs", async () => {
  await importPlaces();
  const item = {
    class_number: 123,
    name: "New class",
    location: "LAB: Sample 103",
    meetings: [],
  };
  const importClass = (location) =>
    db.query("select public.import_pisa_classes(2268, $1::jsonb)", [
      JSON.stringify([{ ...item, location }]),
    ]);
  await importClass(item.location);
  const [first] = await rows(
    "select id, place_id from public.classes where class_number = 123",
  );
  assert.equal(first.place_id, 2);
  await importClass("Sample 101");
  assert.deepEqual(
    await rows(
      "select id, place_id from public.classes where class_number = 123",
    ),
    [{ id: first.id, place_id: 1 }],
  );
  await importClass("Sample 101 / Sample 103");
  assert.deepEqual(
    await rows("select place_id from public.classes where class_number = 123"),
    [{ place_id: null }],
  );
});

test("new room coordinates replace the building fallback, and failed imports roll back completely", async () => {
  await importPlaces();
  const mappedRoom = {
    ...room,
    import_key: "pisa:room:102",
    pisa_names: ["sample 102"],
    name: "Sample 102",
  };
  await importPlaces([room, mappedRoom]);
  const [linked] = await rows(
    "select place_id from public.classes where id = 2",
  );
  assert.ok(linked.place_id && linked.place_id !== 2);
  assert.deepEqual(
    await rows("select pisa_names from public.places where id = 2"),
    [{ pisa_names: [] }],
  );
  const original = await rows("select * from public.places order by id");
  await assert.rejects(importPlaces([]), /needs a key/);
  await assert.rejects(
    importPlaces([{ ...room, import_key: null }]),
    /needs a key/,
  );
  await assert.rejects(importPlaces([room, { ...building, latitude: 100 }]), {
    code: "23514",
  });
  assert.deepEqual(
    await rows("select * from public.places order by id"),
    original,
  );
  await importPlaces([room, { ...building, pisa_names: room.pisa_names }]);
  assert.deepEqual(
    await rows("select place_id from public.classes where id = 1"),
    [{ place_id: null }],
  );
});

test("students can read buildings but cannot run the import, forge mapping metadata, or read another student's class", async () => {
  await importPlaces();
  await asUser(bob);
  assert.equal(
    (await rows("select * from public.places where type = 'building'")).length,
    1,
  );
  assert.equal(
    (await rows("select * from public.classes where owner_id is not null"))
      .length,
    0,
  );
  await assert.rejects(importPlaces(), { code: "42501" });
  await assert.rejects(
    db.query(
      "insert into public.places(name, type, latitude, longitude, import_key) values ('Forged', 'classroom', 37, -122, 'pisa:classroom')",
    ),
    { code: "42501" },
  );
  await assert.rejects(
    db.query(
      "insert into public.places(name, type, latitude, longitude, pisa_names) values ('Forged', 'classroom', 37, -122, '{sample 101}')",
    ),
    { code: "42501" },
  );
  const addPlace = (type) =>
    db.query(
      "insert into public.places(name, type, latitude, longitude) values ('Student place', $1, 37, -122)",
      [type],
    );
  await assert.rejects(addPlace("building"), { code: "42501" });
  for (const type of ["classroom", "bathroom", "water_fountain"])
    await addPlace(type);
  const created = await db.query(
    "select public.create_manual_class('My private class') as result",
  );
  assert.equal(created.rows[0].result.owner_id, bob);
  assert.equal(created.rows[0].result.place_id, null);
  await db.exec("reset role; set role anon;");
  await assert.rejects(importPlaces(), { code: "42501" });
  await assert.rejects(db.query("select * from public.places"), {
    code: "42501",
  });
});

test("deleting a place clears the reference, and rollback preserves classes and places", async () => {
  await importPlaces([room]);
  await db.query("delete from public.places where id = 1");
  assert.deepEqual(
    await rows("select place_id from public.classes where id = 1"),
    [{ place_id: null }],
  );
  await importPlaces([room]);
  const original = await rows("select id, name from public.places");
  await db.exec("reset role;");
  await db.exec(rollback);
  assert.deepEqual(await rows("select id, name from public.places"), original);
  assert.equal((await rows("select * from public.classes")).length, 5);
  assert.equal((await rows("select * from public.user_classes")).length, 1);
  await db.exec(migration);
  await importPlaces();
  assert.deepEqual(
    await rows("select id, name from public.places where type = 'classroom'"),
    original,
  );
  assert.deepEqual(
    await rows("select place_id from public.classes where id = 1"),
    [{ place_id: original[0].id }],
  );
  await assert.rejects(db.exec(rollback), /Remove or reclassify building/);
  await db.exec("rollback;");
  assert.equal((await rows("select place_id from public.classes")).length, 5);
});
