import { loadPopup } from "./LeafletPopup";
import type Marker from "./LeafletMarker";
import { placePickerScript } from "./placePicker.ts";
import { userLocationLayerScript } from "./userLocationLayer.ts";
import { routeLayerScript } from "./routeLayer.ts";

export default class LeafletMap {
  STARTING_LOCATION = {
    latitude: 36.99937065610728,
    longitude: -122.0616947376665,
  };
  leafletHTML: string;
  private markers: Array<Marker> = new Array<Marker>();

  constructor() {
    this.leafletHTML = this.createHTML();
  }

  private createHTML(): string {
    const markerScripts = this.displayMarkers();
    const markersJSON = JSON.stringify(
      this.markers.map((m) => [m.latitude, m.longitude]),
    );
    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
          <style>
            html, body, #map {
              height: 100%;
              width: 100%;
              margin: 0;
              padding: 0;
            }
          </style>
        </head>
        <body>
          <div id="map"></div>
          <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
          <script>
            window.map = L.map("map")
              .setView(
                [${this.STARTING_LOCATION.latitude}, ${this.STARTING_LOCATION.longitude}],
                16
              );
            L.tileLayer(
              "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
              {
                maxZoom: 19,
                attribution:
                  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              }
            ).addTo(window.map);
            const reportedPinIcon = L.icon({
              iconUrl:
                "data:image/svg+xml;utf8," +
                encodeURIComponent(
                  '<svg xmlns="http://www.w3.org/2000/svg" width="25" height="41" viewBox="0 0 25 41"><path fill="#C62828" stroke="#7F1D1D" stroke-width="1.5" d="M12.5 1C6.15 1 1 6.15 1 12.5c0 8.9 11.5 27.5 11.5 27.5S24 21.4 24 12.5C24 6.15 18.85 1 12.5 1z"/><circle cx="12.5" cy="12.5" r="4.5" fill="#FFFFFF"/></svg>',
                ),
              iconSize: [25, 41],
              iconAnchor: [12, 41],
              popupAnchor: [1, -34],
            });
            const markers = ${markersJSON}
            ${markerScripts}
            // fit bounds to do accurate zoom on average of markers
            if (markers.length > 0) {
              const bounds = L.latLngBounds(markers);
              window.map.fitBounds(bounds, {
                padding: [60, 60],
                maxZoom: 16
              });
            }
            ${placePickerScript}
            ${userLocationLayerScript}
            ${routeLayerScript}
          </script>
        </body>
      </html>
    `;
  }

  public setMarkers(markers: Array<Marker>): void {
    this.markers = markers;
    this.changeLocation(markers);
    this.leafletHTML = this.createHTML();
  }

  private changeLocation(markers: Array<Marker>): void {
    if (markers.length === 0) return;
    const total = markers.reduce(
      (acc, marker) => ({
        latitude: acc.latitude + marker.latitude,
        longitude: acc.longitude + marker.longitude,
      }),
      { latitude: 0, longitude: 0 },
    );
    this.STARTING_LOCATION = {
      latitude: total.latitude / markers.length,
      longitude: total.longitude / markers.length,
    };
  }

  private displayMarkers(): string {
    return this.markers
      .map((marker) => {
        const options =
          marker.variant === "reported" ? ", { icon: reportedPinIcon }" : "";
        let script = `L.marker([${marker.latitude}, ${marker.longitude}]${options}).addTo(window.map)`;
        if (marker.popup) {
          script += `.bindPopup(${loadPopup(marker.popup)})`;
          if (marker.openPopup) script += ".openPopup()";
        }
        return script + ";";
      })
      .join("\n");
  }
}
