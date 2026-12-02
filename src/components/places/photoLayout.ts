export type Size = { width: number; height: number };

// The size a photo is drawn at when it is scaled to fit inside an area
// without cropping (resizeMode "contain"). Null until both sizes are known.
export function containSize(
  area: Size | null,
  photo: Size | null,
): Size | null {
  if (!area || !photo) return null;
  if (area.width <= 0 || area.height <= 0) return null;
  if (photo.width <= 0 || photo.height <= 0) return null;
  const scale = Math.min(area.width / photo.width, area.height / photo.height);
  return { width: photo.width * scale, height: photo.height * scale };
}

type LoadEvent = {
  source?: { width?: number; height?: number };
  target?: { naturalWidth?: number; naturalHeight?: number };
};

// A loaded photo's own size. Phones report it in `source`; on the web the
// event comes from the browser's <img>, which has naturalWidth/naturalHeight.
export function loadedSize(nativeEvent: LoadEvent): Size | null {
  const width = nativeEvent.source?.width ?? nativeEvent.target?.naturalWidth;
  const height =
    nativeEvent.source?.height ?? nativeEvent.target?.naturalHeight;
  return width && height ? { width, height } : null;
}
