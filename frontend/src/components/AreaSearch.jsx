import { useEffect, useId, useState } from 'react'
import { PLACES_URL } from '../mapConfig.js'

const normalize = (name) => name.trim().toLowerCase()

// The city list only ever holds the chosen state's cities, and typed text only
// counts once it matches one of them, so a city outside the state cannot be picked.
export default function AreaSearch({ area, onAreaChange, onError }) {
  const [states, setStates] = useState([])
  const [cityQuery, setCityQuery] = useState('')
  const cityListId = useId()

  useEffect(() => {
    let cancelled = false
    fetch(PLACES_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`${PLACES_URL} returned ${response.status}`)
        return response.json()
      })
      .then((places) => !cancelled && setStates(places.states))
      .catch((error) => !cancelled && onError(`Could not load places: ${error.message}`))
    return () => { cancelled = true }
  }, [onError])

  // Keep the text box in step when the area is cleared or changed elsewhere.
  useEffect(() => setCityQuery(area?.city?.name ?? ''), [area])

  const state = area?.state ?? null
  const cities = state?.cities ?? []

  const selectState = (name) => {
    const next = states.find((candidate) => candidate.name === name)
    onAreaChange(next ? { state: next, city: null } : null)
  }

  const handleCityInput = (value) => {
    setCityQuery(value)
    if (!value.trim()) {
      if (area?.city) onAreaChange({ state, city: null })
      return
    }
    const match = cities.find((city) => normalize(city.name) === normalize(value))
    if (match && match !== area?.city) onAreaChange({ state, city: match })
  }

  // Leaving the box with unmatched text drops back to the last valid city.
  const handleCityBlur = () => {
    if (!cities.some((city) => normalize(city.name) === normalize(cityQuery))) {
      setCityQuery(area?.city?.name ?? '')
    }
  }

  const focused = area?.city ?? area?.state

  return (
    <div className="area-search">
      <label className="field">
        <span>State</span>
        <select
          value={state?.name ?? ''}
          onChange={(event) => selectState(event.target.value)}
          disabled={!states.length}
        >
          <option value="">All states</option>
          {states.map(({ name }) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>

      <label className="field">
        <span>City</span>
        <input
          type="search"
          list={cityListId}
          value={cityQuery}
          onChange={(event) => handleCityInput(event.target.value)}
          onBlur={handleCityBlur}
          disabled={!state}
          placeholder={state ? `Search ${cities.length} cities in ${state.name}` : 'Choose a state first'}
          autoComplete="off"
        />
        <datalist id={cityListId}>
          {cities.map(({ name }) => <option key={name} value={name} />)}
        </datalist>
      </label>

      {focused && (
        <p className="hint">
          Focused on <strong>{area.city ? `${area.city.name}, ${state.name}` : state.name}</strong>
          {area.city && <> · {area.city.crashes.toLocaleString()} fatal crashes, 2015–2024</>}.{' '}
          <button type="button" className="link-button" onClick={() => onAreaChange(null)}>Clear</button>
        </p>
      )}
    </div>
  )
}
