import JSZip from 'jszip'
import { chargeError, MAX_PAISE, shapes, shapeUnits, units, type Charge, type Item, type Photo, type Rate, type Records } from './model.ts'

const archiveLimit = 250 * 1024 * 1024
const photoLimit = 3 * 1024 * 1024
const maxJsonBytes = 20 * 1024 * 1024
const version = 1
const tag = 'WorkMeasure'
const photoPath = (id: string) => `photos/${id}.jpg`
const validId = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(value)
const validText = (value: unknown, max: number, empty = false) =>
  typeof value === 'string' && value.length <= max && (empty || !!value.trim())
const validPaise = (value: number, minimum = 0) => Number.isSafeInteger(value) && value >= minimum && value <= MAX_PAISE
const validTimestamp = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value))
const validDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
const isRecord = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value)

function requireData(test: unknown, description: string): asserts test {
  if (!test) throw new Error(`Invalid backup. ${description}`)
}

function index<T extends {id: string}>(rows: T[], name: string): Map<string, T> {
  requireData(Array.isArray(rows) && rows.length <= 50_000, `Invalid ${name} list.`)
  const result = new Map<string, T>()
  for (const row of rows) {
    requireData(isRecord(row) && validId(row.id) && !result.has(row.id), `Invalid or duplicate ${name} ID.`)
    result.set(row.id, row)
  }
  return result
}

function validateCharge(charge: Charge, rates: Map<string, Rate>) {
  requireData(isRecord(charge.length) && isRecord(charge.width) && Array.isArray(charge.deductions) && charge.deductions.length <= 30, 'Invalid dimensions or deductions.')
  requireData(shapes.includes(charge.shape) && validId(charge.rateId) &&
    rates.get(charge.rateId)?.unit === shapeUnits[charge.shape] &&
    validText(charge.rateName, 80) && validPaise(charge.ratePaise), 'Invalid charge rate or shape.')
  for (const deduction of charge.deductions) {
    requireData(isRecord(deduction) && validText(deduction.label, 100, true) &&
      (deduction.mode === 'amount' || deduction.mode === 'percent'), 'Invalid deduction.')
  }
  requireData(!chargeError(charge), 'Invalid measurement or charge amount.')
}

type PhotoInfo = Omit<Photo, 'blob'>
type BackupRows = Omit<Records, 'photos'> & { photos: PhotoInfo[] }

export function validateRecords(data: BackupRows) {
  requireData(isRecord(data), 'Missing workspace data.')
  const projects = index(data.projects, 'project')
  const contractors = index(data.contractors, 'contractor')
  const rooms = index(data.rooms, 'room')
  const rates = index(data.rates, 'rate')
  const items = index(data.items, 'item')
  const photos = index(data.photos, 'photo')
  const payments = index(data.payments, 'payment')
  for (const row of projects.values()) requireData(validText(row.name, 100), 'Invalid project name.')
  for (const row of [...contractors.values(), ...rooms.values()]) {
    requireData(projects.has(row.projectId) && validText(row.name, 100), 'Invalid room or contractor.')
  }
  for (const rate of rates.values()) {
    requireData(validText(rate.name, 80) && units.includes(rate.unit) && validPaise(rate.paise), 'Invalid rate.')
  }
  const matchesContractor = (row: Item | Records['payments'][number]) =>
    projects.has(row.projectId) && contractors.get(row.contractorId)?.projectId === row.projectId
  for (const item of items.values()) {
    requireData(matchesContractor(item) && rooms.get(item.roomId)?.projectId === item.projectId &&
      validText(item.title, 120) && validText(item.notes, 1200, true) && validTimestamp(item.createdAt) &&
      (item.verifiedAt === null || validTimestamp(item.verifiedAt)), 'Invalid item.')
    requireData(Array.isArray(item.charges) && item.charges.length > 0 && item.charges.length <= 20, 'Invalid list of charges.')
    for (const charge of index(item.charges, 'charge').values()) validateCharge(charge, rates)
  }
  const photoCounts = new Map<string, number>()
  for (const photo of photos.values()) {
    const count = (photoCounts.get(photo.itemId) ?? 0) + 1
    requireData(count <= 6 && items.has(photo.itemId) && [photo.width, photo.height].every(
      value => Number.isInteger(value) && value > 0 && value <= 1600), 'Invalid photo.')
    photoCounts.set(photo.itemId, count)
  }
  for (const row of payments.values()) {
    requireData(matchesContractor(row) && validDate(row.date) && validPaise(row.paise, 1) &&
      validText(row.notes, 240, true), 'Invalid payment.')
  }
}

// Count streamed bytes before building a Blob. This also bounds deflated imports.
type ByteStream = {
  on(event: 'data', callback: (chunk: Uint8Array) => void): ByteStream
  on(event: 'end', callback: () => void): ByteStream
  on(event: 'error', callback: (error: Error) => void): ByteStream
  pause(): ByteStream
  resume(): ByteStream
}
type StreamableZipObject = JSZip.JSZipObject & {internalStream(type: 'uint8array'): ByteStream}

function readLimited(file: JSZip.JSZipObject, limit: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const chunks: BlobPart[] = []
    let received = 0
    const stream = (file as StreamableZipObject).internalStream('uint8array')
    stream.on('data', (chunk: Uint8Array) => {
      received += chunk.byteLength
      if (received > limit) {
        stream.pause()
        reject(new Error('The backup exceeds the supported size.'))
        return
      }
      chunks.push(chunk.slice().buffer as ArrayBuffer)
    })
    stream.on('end', () => resolve(new Blob(chunks)))
    stream.on('error', reject)
    stream.resume()
  })
}

export async function createBackup(records: Records): Promise<Blob> {
  const zip = new JSZip()
  const data = { ...records, photos: records.photos.map(({blob: _blob, ...photo}) => photo) }
  const metadata = new TextEncoder().encode(JSON.stringify({ tag, version, exportedAt: new Date().toISOString(), data }))
  if (metadata.byteLength > maxJsonBytes ||
      records.photos.reduce((size, photo) => size + photo.blob.size + 250, metadata.byteLength + 512) > archiveLimit) {
    throw new Error('The workspace exceeds the 250 MB backup size limit.')
  }
  zip.file('workmeasure.json', metadata)
  for (const photo of records.photos) zip.file(photoPath(photo.id), await photo.blob.arrayBuffer())
  return new Blob([await zip.generateAsync({ type: 'arraybuffer', compression: 'STORE' })], { type: 'application/zip' })
}

export async function readBackup(file: Blob): Promise<Records> {
  requireData(file.size <= archiveLimit, 'A backup may be up to 250 MB.')
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const metadata = zip.file('workmeasure.json')
  requireData(metadata, 'workmeasure.json is missing.')
  const contents = await readLimited(metadata, maxJsonBytes)
  const { tag: format, version: revision, data } = JSON.parse(await contents.text())
  requireData(format === tag && revision === version, 'This backup format or version is unsupported.')
  validateRecords(data)
  const photos: Photo[] = []
  let total = contents.size
  for (const photo of (data as BackupRows).photos) {
    const image = zip.file(photoPath(photo.id))
    requireData(image, 'A referenced photo is missing.')
    const contents = await readLimited(image, Math.min(photoLimit, archiveLimit - total))
    const head = new Uint8Array(await contents.slice(0, 3).arrayBuffer())
    const tail = new Uint8Array(await contents.slice(-2).arrayBuffer())
    requireData(head[0] === 255 && head[1] === 216 && head[2] === 255 && tail[0] === 255 && tail[1] === 217, 'A photo is damaged.')
    photos.push({ ...photo, blob: contents.slice(0, contents.size, 'image/jpeg') })
    total += contents.size
  }
  return { ...data, photos }
}
