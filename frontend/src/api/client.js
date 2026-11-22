export async function getJson(path, signal) {
  let response
  try {
    response = await fetch(path, { signal })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new Error('Cannot reach the crash API. Start the project backend on port 8001, then retry. See README.md for the startup command.')
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    if (response.status >= 500 && !body.detail) throw new Error('The frontend cannot reach the crash API. Start the project backend on port 8001, or check API_TARGET if using another port.')
    if (response.status === 404 && path.startsWith('/api/analysis')) throw new Error('The connected server does not provide the analysis API. Start this project’s updated backend on port 8001, then retry.')
    throw new Error(body.detail || `Request failed (${response.status})`)
  }
  return response.json()
}

export const fetchHealth = () => getJson('/api/health')

export const fetchMeta = () => getJson('/api/meta')

export const fetchCrashSummary = (year) =>
  getJson(`/api/crashes/summary?${new URLSearchParams({ year })}`)

export const fetchHotspots = (method, window) =>
  getJson(`/api/hotspots?${new URLSearchParams({ method, window })}`)

export async function loadAnalysis(settings, signal, onProgress) {
  const query = new URLSearchParams(settings)
  query.set('retry_failed', 'true')
  while (!signal.aborted) {
    const job = await getJson(`/api/analysis?${query}`, signal)
    query.delete('retry_failed')
    if (job.status === 'complete') return job.result
    if (job.status === 'failed') throw new Error(job.message)
    onProgress(job.message)
    await new Promise((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer)
        reject(new DOMException('Aborted', 'AbortError'))
      }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', abort)
        resolve()
      }, 800)
      signal.addEventListener('abort', abort, { once: true })
    })
  }
  throw new DOMException('Aborted', 'AbortError')
}
