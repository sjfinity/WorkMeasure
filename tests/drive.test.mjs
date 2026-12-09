import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DRIVE_BACKUP_NAME,
  DriveAuthError,
  downloadDriveBackup,
  fetchGoogleUser,
  findDriveBackup,
  uploadDriveBackup,
} from '../src/drive.ts'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('fetchGoogleUser returns email and name', async () => {
  const user = await fetchGoogleUser('tok', async (url, init) => {
    assert.match(String(url), /userinfo/)
    assert.equal(init?.headers?.Authorization, 'Bearer tok')
    return jsonResponse({ email: 'user@example.com', name: 'Test User' })
  })
  assert.deepEqual(user, { email: 'user@example.com', name: 'Test User', picture: undefined })
})

test('findDriveBackup queries appDataFolder and returns latest file or null', async () => {
  const found = await findDriveBackup('tok', async url => {
    const parsed = new URL(String(url))
    assert.equal(parsed.searchParams.get('spaces'), 'appDataFolder')
    assert.match(parsed.searchParams.get('q') ?? '', new RegExp(DRIVE_BACKUP_NAME))
    return jsonResponse({
      files: [{ id: 'file-1', name: DRIVE_BACKUP_NAME, modifiedTime: '2026-12-09T03:00:00Z', size: '4096' }],
    })
  })
  assert.deepEqual(found, {
    id: 'file-1',
    name: DRIVE_BACKUP_NAME,
    modifiedTime: '2026-12-09T03:00:00Z',
    size: 4096,
  })

  const empty = await findDriveBackup('tok', async () => jsonResponse({ files: [] }))
  assert.equal(empty, null)
})

test('uploadDriveBackup creates new file in appDataFolder or updates existing file', async () => {
  const payload = new Blob(['zip-bytes'], { type: 'application/zip' })

  const created = await uploadDriveBackup('tok', payload, undefined, async (url, init) => {
    assert.equal(init?.method, 'POST')
    assert.match(String(url), /uploadType=multipart/)
    const text = await init.body.text()
    assert.match(text, /"parents":\["appDataFolder"\]/)
    assert.match(text, /zip-bytes/)
    return jsonResponse({ id: 'new-id', name: DRIVE_BACKUP_NAME, modifiedTime: '2026-12-09T03:05:00Z', size: '9' })
  })
  assert.equal(created.id, 'new-id')

  const updated = await uploadDriveBackup('tok', payload, 'existing-id', async (url, init) => {
    assert.equal(init?.method, 'PATCH')
    assert.match(String(url), /files\/existing-id\?uploadType=multipart/)
    const text = await init.body.text()
    assert.doesNotMatch(text, /appDataFolder/)
    return jsonResponse({ id: 'existing-id', name: DRIVE_BACKUP_NAME, modifiedTime: '2026-12-09T03:10:00Z', size: '9' })
  })
  assert.equal(updated.id, 'existing-id')
})

test('downloadDriveBackup returns blob and throws DriveAuthError on 401', async () => {
  const blob = await downloadDriveBackup('tok', 'file-1', async url => {
    assert.match(String(url), /files\/file-1\?alt=media/)
    return new Response('hello-zip', { status: 200 })
  })
  assert.equal(await blob.text(), 'hello-zip')

  await assert.rejects(
    () => downloadDriveBackup('expired', 'file-1', async () => new Response('', { status: 401 })),
    DriveAuthError,
  )
})
