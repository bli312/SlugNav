import assert from "node:assert/strict";
import { test } from "node:test";
import { searchResults } from "../../src/components/search/searchResults.ts";

const classes = [
  {
    id: "1",
    ownerId: null,
    term: 2268,
    courseCode: "TEST 101",
    title: "Field Studies",
    instructor: "Example Instructor",
    meetings: [{ location: "Sample Room", days: "Mon", time: "09:00–10:00" }],
  },
  {
    id: "2",
    ownerId: "student",
    term: null,
    courseCode: null,
    title: "My study group",
    instructor: null,
    meetings: [],
  },
];
const places = [
  {
    id: 1,
    name: "Sample Room",
    type: "classroom",
    latitude: 37,
    longitude: -122,
  },
  {
    id: 2,
    name: "Sample Restroom",
    type: "bathroom",
    latitude: 37.01,
    longitude: -122,
  },
  {
    id: 3,
    name: "Sample Fountain",
    type: "water_fountain",
    latitude: 37.02,
    longitude: -122,
  },
];

test("term filtering keeps manual classes and places, and defaults to Fall despite Winter imports", () => {
  const catalog = [
    ...classes,
    { ...classes[0], id: "winter", term: 2270 },
    { ...classes[0], id: "unknown", term: null },
  ];
  for (const [term, expected] of [
    [undefined, ["class:1", "class:2", "place:1"]],
    [2270, ["class:2", "class:winter", "place:1"]],
    [2262, ["class:2", "place:1"]],
    [null, ["class:1", "class:2", "class:winter", "class:unknown", "place:1"]],
  ]) {
    const results = searchResults(
      catalog,
      places,
      "",
      ["classes", "classroom"],
      term,
    );
    assert.deepEqual(
      results.map((item) => item.key),
      expected,
    );
  }
});

test("class search matches real codes, titles, instructors and locations without inventing coordinates", () => {
  for (const query of [" test 101 ", "FIELD", "instructor", "sample room"]) {
    const results = searchResults(classes, places, query, ["classes"]);
    assert.equal(results.length, 1);
    assert.equal(results[0].title, "TEST 101 · Field Studies");
    assert.match(results[0].detail, /Sample Room · Mon · 09:00–10:00/);
    assert.equal(results[0].place, undefined);
  }
  assert.equal(
    searchResults(classes, places, "study group", ["classes"])[0].detail,
    "Meeting details TBA",
  );
});

test("blank queries browse all matching categories; text narrows the results", () => {
  for (const query of ["", "  "]) {
    assert.deepEqual(
      searchResults(classes, places, query, [
        "classes",
        "classroom",
        "bathroom",
        "water_fountain",
      ]).map((item) => item.key),
      ["class:1", "class:2", "place:1", "place:2", "place:3"],
    );
    assert.deepEqual(
      searchResults(classes, places, query, ["bathroom"]).map(
        (item) => item.key,
      ),
      ["place:2"],
    );
  }
  assert.deepEqual(
    searchResults(classes, places, "fountain", [
      "bathroom",
      "water_fountain",
    ]).map((item) => item.place),
    [places[2]],
  );
  assert.deepEqual(searchResults(classes, places, "sample", []), []);
  assert.deepEqual(
    searchResults(classes, places, "missing", ["classes", "classroom"]),
    [],
  );
  assert.deepEqual(
    searchResults(classes, places, "sample room", ["classes", "classroom"]).map(
      (item) => item.key,
    ),
    ["class:1", "place:1"],
  );
});

test("class results select the referenced classroom or building by ID, never by a similar name", () => {
  const building = {
    ...places[0],
    id: 4,
    name: "Sample Building",
    type: "building",
  };
  const mapped = classes.map((item, index) => ({
    ...item,
    placeId: index ? building.id : places[0].id,
  }));
  const results = searchResults(mapped, [...places, building], "", ["classes"]);
  assert.deepEqual(
    results.map((result) => result.place),
    [places[0], building],
  );
  assert.equal(searchResults(mapped, [], "", ["classes"])[0].place, undefined);
  assert.deepEqual(
    searchResults([], [building], "", ["building"])[0].place,
    building,
  );
});
