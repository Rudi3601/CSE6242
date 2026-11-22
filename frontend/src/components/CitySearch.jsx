import { useEffect, useId, useState } from 'react'
import { PLACES_URL } from '../mapConfig.js'

const normalize = (name) => name.trim().toLowerCase()

// Cities come from places.json (built by scripts/build_places.py). Only the chosen
// state's cities are offered, and typed text only counts once it matches one of them.
// A city zooms the map; crash filters stay at the state level because FARS records
// in the dashboard carry no city field.
export default function CitySearch({ state, city, onCity }) {
  const [places, setPlaces] = useState(null)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const listId = useId()

  useEffect(() => {
    let cancelled = false
    fetch(PLACES_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`${PLACES_URL} returned ${response.status}`)
        return response.json()
      })
      .then((data) => !cancelled && setPlaces(data.states))
      .catch(() => !cancelled && setFailed(true))
    return () => { cancelled = true }
  }, [])

  // Keep the text box in step when the city is cleared or changed elsewhere.
  useEffect(() => setQuery(city?.name ?? ''), [city])

  const cities = places?.find((entry) => entry.name === state)?.cities ?? []

  const onInput = (value) => {
    setQuery(value)
    if (!value.trim()) {
      if (city) onCity(null)
      return
    }
    const match = cities.find((entry) => normalize(entry.name) === normalize(value))
    if (match && match !== city) onCity(match)
  }

  // Leaving the box with unmatched text drops back to the last valid city.
  const onBlur = () => {
    if (!cities.some((entry) => normalize(entry.name) === normalize(query))) setQuery(city?.name ?? '')
  }

  const placeholder = failed ? 'City list unavailable'
    : !state ? 'Choose a state first'
      : !places ? 'Loading cities…'
        : `Search ${cities.length} cities in ${state}`

  return (
    <label className="select-field city-search">
      <span className="field-label">City</span>
      <input
        type="search"
        list={listId}
        value={query}
        onChange={(event) => onInput(event.target.value)}
        onBlur={onBlur}
        disabled={!state || !cities.length}
        placeholder={placeholder}
        autoComplete="off"
      />
      <datalist id={listId}>
        {cities.map(({ name }) => <option key={name} value={name} />)}
      </datalist>
      {city && (
        <span className="field-hint city-hint">
          Zoomed to <strong>{city.name}</strong> · {city.crashes.toLocaleString()} fatal crashes, 2015–2024.{' '}
          <button type="button" className="text-button" onClick={() => onCity(null)}>Clear</button>
        </span>
      )}
    </label>
  )
}
