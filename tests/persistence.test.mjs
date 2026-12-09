import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { WorkDatabase } from '../src/db.ts'
import { contractor, item, measurement, payment, photo, plain, project, room, sample } from './fixtures.mjs'

test('IndexedDB transaction persists records, blobs and historical rate snapshots after reopening', async () => {
  const name = crypto.randomUUID()
  const db = new WorkDatabase(name)
  const reopened = new WorkDatabase(name)
  try {
    await db.projects.add(project)
    await db.contractors.add(contractor)
    await db.rooms.add(room)
    const picture = await photo()
    await db.saveItem(item, [picture])
    await db.items.update(item.id, {verifiedAt: item.verifiedAt})
    await db.payments.add(payment)
    db.close()

    assert.equal((await reopened.snapshot()).rates.length, 6)
    assert.deepEqual(await (await reopened.photos.get(picture.id)).blob.arrayBuffer(), await picture.blob.arrayBuffer())
    assert.equal((await reopened.payments.get(payment.id)).paise, 100000)
    assert.equal(await reopened.saveRate({...plain, paise: 15000}, false), 0)
    assert.equal((await reopened.items.get(item.id)).charges[0].ratePaise, measurement.ratePaise)
    assert.equal(await reopened.saveRate({...plain, paise: 15000}, true), 1)
    assert.equal((await reopened.items.get(item.id)).verifiedAt, null)
    assert.equal((await reopened.items.get(item.id)).charges[0].ratePaise, 15000)
    await reopened.dropItem(item.id)
    assert.equal(await reopened.photos.count(), 0)
  } finally {
    db.close()
    await reopened.delete()
  }
})

test('failed workspace replacement rolls back previously stored rows', async () => {
  const db = new WorkDatabase(crypto.randomUUID())
  try {
    const original = await sample()
    await db.replaceAll(original)
    await assert.rejects(db.replaceAll({...original, projects: [project, project]}))
    assert.deepEqual((await db.snapshot()).projects, original.projects)
    assert.equal((await db.snapshot()).items.length, 1)
    assert.equal((await db.snapshot()).photos.length, 1)
  } finally {
    await db.delete()
  }
})
