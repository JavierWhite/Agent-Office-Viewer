import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findPlaces, nearestPlace, places, validZone } from '../src/engine/timeZones.ts'

test('map points identify zones in both hemispheres and on either side of the date line', () => {
  assert.ok(places.length > 380)
  assert.equal(nearestPlace(-74, 40.72).zone, 'America/New_York')
  assert.equal(nearestPlace(-118.24, 34.05).zone, 'America/Los_Angeles')
  assert.equal(nearestPlace(139.7, 35.7).zone, 'Asia/Tokyo')
  assert.equal(nearestPlace(151.21, -33.86).zone, 'Australia/Sydney')
  assert.equal(nearestPlace(178.44, -18.14).zone, 'Pacific/Fiji')
  assert.equal(nearestPlace(-171.75, -13.83).zone, 'Pacific/Apia')
  for (const { lon, lat } of places) assert.ok(Math.abs(lon) <= 180 && Math.abs(lat) <= 90)
})
test('city, zone and country searches keep fractional-offset and DST zones', () => {
  assert.equal(findPlaces('new york')[0].zone, 'America/New_York')
  assert.equal(findPlaces('São Paulo')[0].zone, 'America/Sao_Paulo')
  assert.equal(findPlaces('Nepal')[0].zone, 'Asia/Kathmandu')
  assert.equal(findPlaces('Australia/Eucla')[0].city, 'Eucla')
  assert.ok(validZone('UTC'))
  assert.equal(validZone('America/Unknown'), false)
})
