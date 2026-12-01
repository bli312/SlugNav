import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { userLocationLayerScript } from "../../src/components/leaflet/userLocationLayer.ts";

// A tiny stand-in for Leaflet that records the location dot and map pans.
function loadMap() {
  let onMessage;
  const map = { dots: [], pans: [] };
  // Copy the point: arrays made inside the vm sandbox fail strict deepEqual.
  map.panTo = (point) => map.pans.push([...point]);
  const L = {
    circleMarker: ([latitude, longitude]) => {
      const dot = { latitude, longitude };
      dot.bindTooltip = (tooltip) => {
        dot.tooltip = tooltip;
        return dot;
      };
      dot.addTo = (target) => {
        target.dots.push(dot);
        return dot;
      };
      dot.remove = () => {
        map.dots = map.dots.filter((item) => item !== dot);
      };
      return dot;
    },
  };
  const window = {
    origin: "https://example.test",
    parent: {},
    map,
    addEventListener: (_type, callback) => {
      onMessage = callback;
    },
  };
  runInNewContext(userLocationLayerScript, { window, L });
  return { window, map, send: (event) => onMessage(event) };
}

test("one 'you are here' dot moves with the location and is removed with null", () => {
  const { window, map } = loadMap();
  window.setUserLocation({ latitude: 37, longitude: -122 }, true);
  window.setUserLocation({ latitude: 37.001, longitude: -122 }, true);
  assert.equal(map.dots.length, 1);
  assert.equal(map.dots[0].latitude, 37.001);
  assert.equal(map.dots[0].tooltip, "You are here");
  window.setUserLocation(null, true);
  assert.equal(map.dots.length, 0);
});

test("the map pans to the dot only when asked", () => {
  const { window, map } = loadMap();
  window.setUserLocation({ latitude: 37, longitude: -122 }, false);
  assert.deepEqual(map.pans, []);
  window.setUserLocation({ latitude: 37, longitude: -122 }, true);
  assert.deepEqual(map.pans, [[37, -122]]);
});

test("the dot can be set by a message from the app", () => {
  const { window, map, send } = loadMap();
  const data = {
    type: "set-user-location",
    location: { latitude: 37, longitude: -122 },
    pan: true,
  };
  send({ source: {}, origin: window.origin, data });
  send({ source: window.parent, origin: "https://evil.test", data });
  send({
    source: window.parent,
    origin: window.origin,
    data: { ...data, type: "other" },
  });
  assert.equal(map.dots.length, 0);
  send({ source: window.parent, origin: window.origin, data });
  assert.equal(map.dots.length, 1);
  assert.deepEqual(map.pans, [[37, -122]]);
});
