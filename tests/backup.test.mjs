import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { createBackup, readBackup } from '../src/backup.ts'
import { sample } from './fixtures.mjs'

test('versioned ZIP round trip preserves work records and the exact photo bytes', async () => {
  const original = await sample()
  const zip = await createBackup(original)
  const recovered = await readBackup(zip)
  const [photo, ...other] = recovered.photos
  assert.equal(other.length, 0)
  assert.equal(photo.blob.type, 'image/jpeg')
  assert.deepEqual(await photo.blob.arrayBuffer(), await original.photos[0].blob.arrayBuffer())
  assert.deepEqual({...recovered, photos: []}, {...original, photos: []})
})

test('restore rejects missing photos, unsupported versions and cross-project associations', async () => {
  const records = await sample()
  const make = async (change, includePhoto = true) => {
    const archive = new JSZip()
    const { photos, ...data } = records
    const envelope = {tag: 'WorkMeasure', version: 1, data: {...data, photos: photos.map(({blob, ...entry}) => entry)}}
    change(envelope)
    archive.file('workmeasure.json', JSON.stringify(envelope))
    if (includePhoto) archive.file('photos/photo-1.jpg', await photos[0].blob.arrayBuffer())
    return new Blob([await archive.generateAsync({type: 'arraybuffer', compression: 'DEFLATE'})])
  }
  await assert.rejects(readBackup(await make(() => {}, false)), /referenced photo/)
  await assert.rejects(readBackup(await make(value => {value.version = 2})), /unsupported/)
  await assert.rejects(readBackup(await make(value => {value.data.items[0].contractorId = 'another'})), /Invalid item/)
})
