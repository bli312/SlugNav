import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classroomPlaces,
  saveLocations,
} from "../../src/components/places/data/SaveLocations.ts";

const building = { name: "Sample Building", latitude: 37, longitude: -122 };
const room = { building, name: "101", latitude: 37.0001, longitude: -122.0001 };
const location = (pisaName, room) => ({
  name: `Sample ${pisaName}`,
  pisaName,
  building,
  room,
});

test("classroom imports use room coordinates and share one building fallback across unmapped rooms", () => {
  const result = classroomPlaces([
    location("SAMPLE 101", room),
    location(" Sample  102 "),
    location("Sample 103", { ...room, latitude: NaN }),
    location("Sample 102"),
  ]);
  assert.deepEqual(result, [
    {
      import_key: "pisa:classroom:Sample Building:101",
      pisa_names: ["sample 101"],
      name: "Sample SAMPLE 101",
      type: "classroom",
      latitude: room.latitude,
      longitude: room.longitude,
    },
    {
      import_key: "pisa:building:Sample Building:",
      pisa_names: ["sample 102", "sample 103"],
      name: building.name,
      type: "building",
      latitude: building.latitude,
      longitude: building.longitude,
    },
  ]);
  assert.throws(
    () => classroomPlaces([{ ...location("Missing"), building: undefined }]),
    /coordinates/,
  );
  assert.throws(() => classroomPlaces([location(" ")]), /PISA name/);
});

test("the reusable exporter sends the places mapping to the backend and preserves errors", async () => {
  const error = { message: "Synthetic import failure" };
  const locations = [location("Sample 101", room)];
  const client = {
    async rpc(name, args) {
      assert.equal(name, "import_class_places");
      assert.deepEqual(args, { p_places: classroomPlaces(locations) });
      return { data: null, error };
    },
  };
  assert.equal((await saveLocations(client, locations)).error, error);
  await assert.rejects(saveLocations({}, []), /No locations/);
});
