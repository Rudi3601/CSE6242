// OpenStreetMap's Nominatim geocoder: free and keyless, but limited to about one
// request per second, so the search bar only queries on submit, never per keystroke.
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search'

const shortName = (displayName) => displayName.replace(/, United States$/, '')

export async function searchPlaces(query, signal) {
  const params = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    countrycodes: 'us',
    limit: '5',
    polygon_geojson: '1',
    // Simplify boundaries (in degrees) so state and county outlines stay small.
    polygon_threshold: '0.005',
    'accept-language': 'en',
  })
  const response = await fetch(`${NOMINATIM_URL}?${params}`, { signal })
  if (!response.ok) throw new Error(`Search returned ${response.status}`)
  const places = await response.json()
  return places.map(({ place_id: id, display_name: displayName, boundingbox, geojson }) => {
    const [south, north, west, east] = boundingbox.map(Number)
    return {
      id,
      name: shortName(displayName),
      bounds: [[west, south], [east, north]],
      // Points and lines (addresses, roads) have no area to outline.
      outline: geojson?.type?.endsWith('Polygon') ? geojson : null,
    }
  })
}
