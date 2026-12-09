import test from 'node:test'
import assert from 'node:assert/strict'
import { calculate, chargeError, fromRupees, ledgerTotals, newCharge, rateDefaults, rateRevision } from '../src/model.ts'
import { blankDimension, circular, item, measurement, payment, plain } from './fixtures.mjs'

test('six reconciled paint rates are seeded in paise with the correct billing units', () => {
  assert.deepEqual(rateDefaults.map(({name, unit, paise}) => [name, unit, paise]), [
    ['Plain PU', 'sqft', 14000], ['3D PU', 'sqft', 16000], ['Patta PU', 'rft', 7000],
    ['Leafing', 'rft', 2000], ['Groove', 'rft', 1000], ['Glossy PU', 'sqft', 14000],
  ])
})

test('rectangles use feet and inches and round verified bill examples to paise', () => {
  assert.equal(calculate(measurement).paise, 145833)
  assert.equal(calculate({...measurement, ratePaise: 16000, width: {feet: 2, inches: 5}}).paise, 241667)
  assert.equal(calculate({...measurement, quantity: 2}).paise, 291667)
})

test('circles use diameter and produce the actual circular area', () => {
  const line = {...newCharge(circular), shape: 'circle', length: {feet: 2, inches: 11}}
  assert.equal(calculate(line).paise, 106901)
  assert.equal(chargeError(line), undefined)
})

test('running-foot prices multiply measured length and quantity', () => {
  const line = {...newCharge(rateDefaults[2]), length: {feet: 14, inches: 0}, quantity: 2}
  assert.equal(calculate(line).billable, 28)
  assert.equal(calculate(line).paise, 196000)
})

test('percentage and quantity deductions apply to each piece before multiplying', () => {
  const line = {...newCharge(circular), length: {feet: 6, inches: 6}, width: {feet: 1, inches: 2},
    deductions: [{label: 'Unpainted', mode: 'percent', value: 60}]}
  assert.equal(calculate(line).paise, 48533)
  const mixed = {...line, quantity: 2, deductions: [...line.deductions, {label: 'Opening', mode: 'amount', value: 0.5}]}
  assert.equal(calculate(mixed).paise, 81067)
})

test('invalid dimensions, excessive deductions and fractional quantity are rejected', () => {
  assert.match(chargeError({...measurement, quantity: 1.5}), /whole quantity/)
  assert.match(chargeError({...measurement, length: {feet: 0, inches: 12}}), /whole feet/)
  assert.match(chargeError({...measurement, width: blankDimension()}), /greater than zero/)
  assert.match(chargeError({...measurement, deductions: [{label: '', mode: 'amount', value: 20}]}), /exceed/)
  assert.equal(chargeError({...measurement, deductions: [{label: '', mode: 'percent', value: 100}]}), undefined)
})

test('fixed line totals and rounded line sums drive contractor balances', () => {
  const fixed = {...newCharge({id: 'fixed', name: 'Fitting', unit: 'fixed', paise: fromRupees(250.45)}), quantity: 3}
  assert.equal(calculate(fixed).paise, 75135)
  assert.deepEqual(ledgerTotals([{...item, charges: [measurement, measurement, fixed]}], [payment]), {
    billed: 366801, paid: 100000, balance: 266801,
  })
  assert.equal(ledgerTotals([], [payment]).balance, -100000)
  assert.equal(fromRupees(1.005), 101)
})

test('rate revision affects matching snapshots and resets verification', () => {
  assert.equal(rateRevision(item, plain), item)
  const amended = rateRevision(item, {...plain, paise: 17000})
  assert.equal(amended.verifiedAt, null)
  assert.equal(amended.charges[0].ratePaise, 17000)
  assert.equal(item.charges[0].ratePaise, 14000)
})
