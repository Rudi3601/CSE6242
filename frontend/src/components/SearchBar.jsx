import { useEffect, useRef, useState } from 'react'
import { searchPlaces } from '../api/geocode.js'

export default function SearchBar({ focusArea, onSelect, onClear }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(null)
  const [status, setStatus] = useState('idle')
  const controllerRef = useRef(null)

  useEffect(() => () => controllerRef.current?.abort(), [])

  const select = (place) => {
    setResults(null)
    onSelect(place)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const trimmed = query.trim()
    if (!trimmed) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setStatus('loading')
    try {
      const places = await searchPlaces(trimmed, controller.signal)
      setStatus('idle')
      if (places.length === 1) select(places[0])
      else setResults(places)
    } catch (error) {
      if (error.name === 'AbortError') return
      setResults(null)
      setStatus('error')
    }
  }

  return (
    <div className="search">
      <form className="search-form" role="search" onSubmit={handleSubmit}>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="City, county, state, or ZIP"
          aria-label="Search for a US area"
        />
        <button type="submit" disabled={status === 'loading'}>
          {status === 'loading' ? '…' : 'Go'}
        </button>
      </form>

      {status === 'error' && <p className="hint search-error">Search failed. Try again in a moment.</p>}
      {results && results.length === 0 && <p className="hint">No US places match “{query.trim()}”.</p>}
      {results && results.length > 0 && (
        <ul className="search-results">
          {results.map((place) => (
            <li key={place.id}>
              <button type="button" onClick={() => select(place)}>{place.name}</button>
            </li>
          ))}
        </ul>
      )}

      {focusArea && (
        <p className="hint search-focus">
          Focused on <strong>{focusArea.name}</strong>.{' '}
          <button type="button" className="link-button" onClick={onClear}>Clear</button>
        </p>
      )}
    </div>
  )
}
