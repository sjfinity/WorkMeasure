import { Cloud, CloudDownload, CloudUpload, LogIn, LogOut, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { createBackup, readBackup } from '../backup.ts'
import { getGoogleClientId, hasEnvGoogleClientId, saveGoogleClientId } from '../config.ts'
import { db } from '../db.ts'
import {
  DriveAuthError,
  downloadDriveBackup,
  fetchGoogleUser,
  findDriveBackup,
  requestGoogleToken,
  revokeGoogleToken,
  uploadDriveBackup,
  type DriveBackupFile,
  type GoogleSession,
} from '../drive.ts'
import { message } from '../files.ts'
import type { Records } from '../model.ts'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'
import { Input } from './ui/field.tsx'

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatSyncTime(iso: string): string {
  const parsed = Date.parse(iso)
  if (!Number.isFinite(parsed)) return iso
  return new Date(parsed).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

export function DrivePanel({ online, notify }: { online: boolean; notify: (text: string) => void }) {
  const [clientId, setClientId] = useState(getGoogleClientId)
  const [clientInput, setClientInput] = useState(getGoogleClientId)
  const [editingClient, setEditingClient] = useState(false)
  const [session, setSession] = useState<GoogleSession | null>(null)
  const [remote, setRemote] = useState<DriveBackupFile | null>(null)
  const [restore, setRestore] = useState<Records>()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const envConfigured = hasEnvGoogleClientId()

  async function run(label: string, action: () => Promise<void>) {
    if (busy) return
    setBusy(label)
    setError('')
    try {
      await action()
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setSession(null)
        setRemote(null)
      }
      setError(message(err))
    } finally {
      setBusy('')
    }
  }

  async function signIn() {
    await run('Signing in…', async () => {
      const { accessToken, expiresAt } = await requestGoogleToken(clientId, 'select_account')
      const [user, existing] = await Promise.all([
        fetchGoogleUser(accessToken),
        findDriveBackup(accessToken),
      ])
      setSession({ accessToken, expiresAt, user })
      setRemote(existing)
      notify(`Signed in as ${user.email}.`)
    })
  }

  async function signOut() {
    const token = session?.accessToken ?? ''
    setSession(null)
    setRemote(null)
    setError('')
    await revokeGoogleToken(token)
    notify('Signed out of Google.')
  }

  async function refreshStatus() {
    if (!session) return
    await run('Checking Drive…', async () => {
      if (Date.now() >= session.expiresAt) throw new DriveAuthError()
      setRemote(await findDriveBackup(session.accessToken))
    })
  }

  async function backupToDrive() {
    if (!session) return
    await run('Uploading backup…', async () => {
      if (Date.now() >= session.expiresAt) throw new DriveAuthError()
      const blob = await createBackup(await db.snapshot())
      const existing = remote ?? await findDriveBackup(session.accessToken)
      const saved = await uploadDriveBackup(session.accessToken, blob, existing?.id)
      setRemote(saved)
      notify('Backed up to Google Drive.')
    })
  }

  async function prepareRestore() {
    if (!session || !remote) return
    await run('Downloading backup…', async () => {
      if (Date.now() >= session.expiresAt) throw new DriveAuthError()
      const blob = await downloadDriveBackup(session.accessToken, remote.id)
      setRestore(await readBackup(blob))
      setConfirming(true)
    })
  }

  function saveClient() {
    const trimmed = clientInput.trim()
    saveGoogleClientId(trimmed)
    setClientId(trimmed)
    setEditingClient(false)
    setError('')
    notify(trimmed ? 'Google Client ID saved.' : 'Google Client ID cleared.')
  }

  return <section className="panel settings-panel">
    <h2><Cloud size={18} style={{ display: 'inline', verticalAlign: '-3px', marginRight: 6 }} />Google Drive sync</h2>
    <p>Store an encrypted-in-transit backup in your private Google Drive app folder. Only WorkMeasure can access this folder.</p>

    {(!clientId || editingClient) && !envConfigured && <div className="stack">
      <label className="field">Google OAuth Web Client ID
        <Input
          value={clientInput}
          onChange={event => setClientInput(event.target.value)}
          placeholder="1234567890-xxxx.apps.googleusercontent.com"
        />
      </label>
      <div className="button-group">
        <Button size="small" onClick={saveClient} disabled={!clientInput.trim()}>Save Client ID</Button>
        {editingClient && <Button size="small" variant="secondary" onClick={() => { setClientInput(clientId); setEditingClient(false) }}>Cancel</Button>}
      </div>
    </div>}

    {clientId && !editingClient && !session && <div className="stack">
      <div className="button-group">
        <Button disabled={!online || !!busy} onClick={() => void signIn()}>
          <LogIn size={17} /> {busy || 'Sign in with Google'}
        </Button>
        {!envConfigured && <Button variant="ghost" size="small" disabled={!!busy} onClick={() => setEditingClient(true)}>Change Client ID</Button>}
      </div>
      {!online && <p className="muted-text">Connect to the internet to sign in and sync with Google Drive.</p>}
    </div>}

    {session && <div className="stack">
      <div className="row-between">
        <div>
          <strong>{session.user.name}</strong>
          <div className="muted-text">{session.user.email}</div>
        </div>
        <Button variant="ghost" size="small" disabled={!!busy} onClick={() => void signOut()}>
          <LogOut size={16} /> Sign out
        </Button>
      </div>

      <p className="muted-text">
        {remote
          ? `Last Drive backup: ${formatSyncTime(remote.modifiedTime)} (${formatBytes(remote.size)})`
          : 'No backup in Google Drive app folder yet.'}
      </p>

      <div className="button-group">
        <Button disabled={!online || !!busy} onClick={() => void backupToDrive()}>
          <CloudUpload size={17} /> Backup to Drive
        </Button>
        <Button variant="secondary" disabled={!online || !!busy || !remote} onClick={() => void prepareRestore()}>
          <CloudDownload size={17} /> Restore from Drive
        </Button>
        <Button variant="ghost" size="icon" aria-label="Refresh Drive status" disabled={!online || !!busy} onClick={() => void refreshStatus()}>
          <RefreshCw size={16} />
        </Button>
      </div>
      {busy && <p role="status">{busy}</p>}
    </div>}

    {!!error && !confirming && <p className="error" role="alert">{error}</p>}

    {confirming && restore && <Dialog title="Replace workspace from Drive?" close={() => { if (!busy) { setConfirming(false); setRestore(undefined) } }}>
      <div className="dialog-body stack">
        <p>This replaces the work currently on this device with {restore.projects.length} projects, {restore.items.length} items, and {restore.photos.length} photos from Google Drive.</p>
        {!!error && <p role="alert" className="error">{error}</p>}
      </div>
      <footer className="dialog-foot end">
        <Button variant="secondary" disabled={!!busy} onClick={() => { setConfirming(false); setRestore(undefined) }}>Cancel</Button>
        <Button variant="danger" disabled={!!busy} onClick={() => void run('Restoring…', async () => {
          await db.replaceAll(restore)
          setConfirming(false)
          setRestore(undefined)
          notify('Workspace restored from Google Drive.')
        })}>{busy || 'Replace workspace'}</Button>
      </footer>
    </Dialog>}
  </section>
}
