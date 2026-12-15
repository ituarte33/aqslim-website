'use client'

import { useState } from 'react'
import { normalizeFoodPreferences, type FoodPreferences } from '@/lib/nutrition/food-preferences'

const foods = [
  ['Pollo', 'Chicken'], ['Pavo', 'Turkey'], ['Res', 'Beef'], ['Cerdo', 'Pork'],
  ['Pescado', 'Fish'], ['Salmón', 'Salmon'], ['Atún', 'Tuna'], ['Mariscos', 'Seafood'],
  ['Huevo', 'Egg'], ['Lácteos', 'Dairy'], ['Queso', 'Cheese'], ['Nueces', 'Tree nuts'],
  ['Cacahuates', 'Peanuts'], ['Semillas', 'Seeds'], ['Soya', 'Soy'], ['Trigo', 'Wheat'],
  ['Frijoles', 'Beans'], ['Lentejas', 'Lentils'], ['Garbanzos', 'Chickpeas'],
  ['Brócoli', 'Broccoli'], ['Coliflor', 'Cauliflower'], ['Calabacita', 'Zucchini'],
  ['Espinaca', 'Spinach'], ['Champiñones', 'Mushrooms'], ['Nopales', 'Nopales'],
  ['Aguacate', 'Avocado'], ['Ejotes', 'Green beans'], ['Betabel', 'Beets'],
] as const

const groups = [
  ['preferredFoods', 'Me gusta', 'I like'],
  ['dislikedFoods', 'No me gusta', 'I dislike'],
  ['excludedFoods', 'Debo evitarlo', 'I need to avoid'],
] as const

function foodKey(food: string) {
  return food.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function foodLabel(food: string, es: boolean) {
  const known = foods.find(([name, english]) => [name, english].some(label => foodKey(label) === foodKey(food)))
  return known ? known[es ? 0 : 1] : food
}

export function FoodPreferencePicker({ language, initial, saving, error, onSave, onCancel }: {
  language: 'es' | 'en'
  initial: FoodPreferences | null
  saving: boolean
  error: boolean
  onSave: (preferences: FoodPreferences) => void
  onCancel: () => void
}) {
  const es = language === 'es'
  const [draft, setDraft] = useState(() => normalizeFoodPreferences(initial))

  function add(group: keyof FoodPreferences, food: string) {
    if (!food) return
    setDraft(current => {
      if (current[group].length >= 8) return current
      const selected = foodKey(foodLabel(food, true))
      if (group !== 'excludedFoods' && current.excludedFoods.some(value => foodKey(foodLabel(value, true)) === selected)) return current
      const next = {
        preferredFoods: current.preferredFoods.filter(value => foodKey(foodLabel(value, true)) !== selected),
        dislikedFoods: current.dislikedFoods.filter(value => foodKey(foodLabel(value, true)) !== selected),
        excludedFoods: current.excludedFoods.filter(value => foodKey(foodLabel(value, true)) !== selected),
      }
      next[group].push(food)
      return next
    })
  }

  return (
    <form className="aqb-persistent-feedback" aria-label={es ? 'Preferencias de comida' : 'Food preferences'}
      style={{ display: 'grid', gap: 8, padding: '12px 16px', maxHeight: '48dvh', overflowY: 'auto' }}
      onSubmit={event => { event.preventDefault(); onSave(draft) }}>
      <p>{es ? 'Elige hasta ocho alimentos por categoría.' : 'Choose up to eight foods per category.'}</p>
      {groups.map(([key, spanish, english]) => (
        <fieldset key={key} style={{ minWidth: 0, display: 'grid', gap: 6 }}>
          <legend>{es ? spanish : english}</legend>
          <select aria-label={es ? spanish : english} value="" disabled={saving || draft[key].length >= 8}
            style={{ minHeight: 44, fontSize: '1rem', width: '100%' }}
            onChange={event => add(key, event.target.value)}>
            <option value="">{es ? 'Selecciona un alimento' : 'Select a food'}</option>
            {foods.filter(([name]) => {
              const unavailable = key === 'excludedFoods' ? draft[key] : [...draft[key], ...draft.excludedFoods]
              return !unavailable.some(value => foodKey(foodLabel(value, true)) === foodKey(name))
            })
              .map(([name, translated]) => <option key={name} value={name}>{es ? name : translated}</option>)}
          </select>
          {draft[key].length > 0 && (
            <ul style={{ display: 'flex', flexWrap: 'wrap', gap: 6, listStyle: 'none', padding: 0 }}>
              {draft[key].map(food => (
                <li key={food}>
                  <button type="button" className="aqb-font-btn" disabled={saving}
                    style={{ minHeight: 44 }}
                    aria-label={`${es ? 'Quitar' : 'Remove'} ${foodLabel(food, es)}`}
                    onClick={() => setDraft(current => ({ ...current, [key]: current[key].filter(value => value !== food) }))}>
                    {foodLabel(food, es)} ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      ))}
      {error && <p role="alert">{es ? 'No se pudieron guardar las preferencias. Intenta de nuevo.' : 'Your preferences could not be saved. Try again.'}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" disabled={saving} className="aqb-font-btn" style={{ minHeight: 44 }}>{es ? 'Guardar preferencias' : 'Save preferences'}</button>
        <button type="button" disabled={saving} className="aqb-font-btn" style={{ minHeight: 44 }} onClick={onCancel}>{es ? 'Cancelar' : 'Cancel'}</button>
      </div>
    </form>
  )
}
