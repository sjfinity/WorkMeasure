import test from 'node:test'
import assert from 'node:assert/strict'
import { createBill } from '../src/pdf.ts'
import { item, payment, photo, room } from './fixtures.mjs'

test('PDF has the itemized pages, a monetary summary and a JPEG photo', async () => {
  const blob = await createBill({
    project: 'Home renovation', contractor: 'Painter', date: '2026-12-08',
    items: [item], rooms: [room], photos: [await photo()], payments: [payment], verifiedOnly: true,
  })
  assert.equal(blob.type, 'application/pdf')
  const pdf = Buffer.from(await blob.arrayBuffer()).toString('latin1')
  assert.match(pdf, /^%PDF-/)
  assert.match(pdf, /\/Count 2/)
  assert.match(pdf, /\/Subtype \/Image/)
  assert.match(pdf, /\/DCTDecode/)
  assert.match(pdf, /%%EOF/)
})
