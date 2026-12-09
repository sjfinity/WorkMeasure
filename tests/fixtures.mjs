import { blankDimension, newCharge, rateDefaults } from '../src/model.ts'
import { readFile } from 'node:fs/promises'

export const plain = rateDefaults[0]
export const circular = rateDefaults[1]
export const measurement = {
  ...newCharge(plain),
  length: {feet: 6, inches: 3},
  width: {feet: 1, inches: 8},
}
export const item = {
  id: 'wall-panel',
  projectId: 'home',
  contractorId: 'painter',
  roomId: 'bedroom',
  title: 'Wall panel',
  notes: 'One coat confirmed.',
  charges: [measurement],
  verifiedAt: '2026-12-08T11:30:00.000Z',
  createdAt: '2026-12-08T09:30:00.000Z',
}
export const payment = {id: 'advance', projectId: 'home', contractorId: 'painter', date: '2026-12-08', paise: 100000, notes: 'Advance'}
export const project = {id: 'home', name: 'Home renovation'}
export const contractor = {id: 'painter', projectId: 'home', name: 'Painter'}
export const room = {id: 'bedroom', projectId: 'home', name: 'Bedroom'}
export const photo = async () => ({
  id: 'photo-1',
  itemId: item.id,
  width: 32, height: 32,
  blob: new Blob([await readFile(new URL('./photo.jpg', import.meta.url))], {type: 'image/jpeg'}),
})
export const sample = async () => ({
  projects: [project], contractors: [contractor], rooms: [room], rates: rateDefaults,
  items: [item], photos: [await photo()], payments: [payment],
})
export { blankDimension }
