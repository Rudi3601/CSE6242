async function getJson(path) {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`${path} returned ${response.status}`)
  return response.json()
}

export const fetchHealth = () => getJson('/api/health')

export const fetchMeta = () => getJson('/api/meta')

export const fetchCrashSummary = (year) =>
  getJson(`/api/crashes/summary?${new URLSearchParams({ year })}`)

export const fetchHotspots = (method, window) =>
  getJson(`/api/hotspots?${new URLSearchParams({ method, window })}`)

export const fetchCrashPoints = (year) =>
  getJson(`/api/crashes/points?${new URLSearchParams({ year })}`)
