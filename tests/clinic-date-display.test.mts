import assert from 'node:assert/strict'
import test from 'node:test'
import { formatClinicDate } from '../lib/clinic-date.ts'

test('consultation calendar dates keep the same day in both portal languages', () => {
  const options = { month: 'long', day: 'numeric' } as const
  assert.equal(formatClinicDate('2026-10-13', 'es', options), '13 de octubre')
  assert.equal(formatClinicDate('2026-10-13', 'en', options), 'October 13')
  assert.equal(formatClinicDate('2026-07-14', 'en', options), 'July 14')
})

test('appointment timestamps continue to show the Pacific calendar day', () => {
  const options = { month: 'long', day: 'numeric' } as const
  assert.equal(formatClinicDate('2026-10-13T00:30:00Z', 'en', options), 'October 12')
  assert.equal(formatClinicDate('2026-10-13T07:30:00Z', 'en', options), 'October 13')
})
