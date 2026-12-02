// Updates the "you are here" dot without reloading the native or web map.
export const userLocationLayerScript = `
  let userDot;
  window.setUserLocation = (location, pan) => {
    if (userDot) userDot.remove();
    userDot = undefined;
    if (!location) return;
    const point = [location.latitude, location.longitude];
    userDot = L.circleMarker(point, {
      radius: 8, color: '#ffffff', weight: 3,
      fillColor: '#1a73e8', fillOpacity: 1
    }).bindTooltip('You are here').addTo(window.map);
    if (pan) window.map.panTo(point);
  };
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || event.origin !== window.origin) return;
    if (event.data?.type === 'set-user-location') {
      window.setUserLocation(event.data.location, event.data.pan === true);
    }
  });
`;
