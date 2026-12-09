import { Cloud, CloudDownload, LogIn, LogOut, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { hasEnvGoogleClientId, saveGoogleClientId } from '../config.ts'
import type { Records } from '../model.ts'
import type { DriveSync } from '../use-drive-sync.ts'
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

export function DrivePanel({ online, drive, notify }: { online: boolean; drive: DriveSync; notify: (text: string) => void }) {
  const [clientInput, setClientInput] = useState(drive.clientId)
  const [editingClient, setEditingClient] = useState(false)
  const [restore, setRestore] = useState<Records>()
  const [confirming, setConfirming] = useState(false)
  const [applying, setApplying] = useState(false)

  const envConfigured = hasEnvGoogleClientId()
  const isBusy = !!drive.busy || drive.syncState === 'syncing' || applying

  function saveClient() {
    const trimmed = clientInput.trim()
    saveGoogleClientId(trimmed)
    drive.setClientId(trimmed)
    setEditingClient(false)
    notify(trimmed ? 'Google Client ID saved.' : 'Google Client ID cleared.')
  }

  return <section className="panel settings-panel">
    <h2><Cloud size={18} style={{ display: 'inline', verticalAlign: '-3px', marginRight: 6 }} />Google Drive storage</h2>
    <p>When signed in, every new project, measurement, photo, rate, and payment is automatically saved to your private Google Drive app folder.</p>

    {(!drive.clientId || editingClient) && !envConfigured && <div className="stack">
      <label className="field">Google OAuth Web Client ID
        <Input
          value={clientInput}
          onChange={event => setClientInput(event.target.value)}
          placeholder="1234567890-xxxx.apps.googleusercontent.com"
        />
      </label>
      <div className="button-group">
        <Button size="small" onClick={saveClient} disabled={!clientInput.trim()}>Save Client ID</Button>
        {editingClient && <Button size="small" variant="secondary" onClick={() => { setClientInput(drive.clientId); setEditingClient(false) }}>Cancel</Button>}
      </div>
    </div>}

    {drive.clientId && !editingClient && !drive.session && <div className="stack">
      <div className="button-group">
        <Button disabled={!online || isBusy} onClick={() => void drive.signIn()}>
          <LogIn size={17} /> {drive.busy || 'Sign in with Google'}
        </Button>
        {!envConfigured && <Button variant="ghost" size="small" disabled={isBusy} onClick={() => setEditingClient(true)}>Change Client ID</Button>}
      </div>
      {!online && <p className="muted-text">Connect to the internet to sign in with Google.</p>}
    </div>}

    {drive.session && <div className="stack">
      <div className="row-between">
        <div>
          <strong>{drive.session.user.name}</strong>
          <div className="muted-text">{drive.session.user.email}</div>
        </div>
        <Button variant="ghost" size="small" disabled={isBusy} onClick={() => void drive.signOut()}>
          <LogOut size={16} /> Sign out
        </Button>
      </div>

      <p className="muted-text">
        {drive.syncState === 'syncing'
          ? 'Saving to Google Drive…'
          : drive.syncState === 'pending'
            ? 'Changes saved locally — waiting to sync to Google Drive.'
            : drive.remote
              ? `Auto-synced to Google Drive: ${formatSyncTime(drive.remote.modifiedTime)} (${formatBytes(drive.remote.size)})`
              : 'Auto-sync is active. New data will be stored in Google Drive automatically.'}
      </p>

      <div className="button-group">
        <Button variant="secondary" disabled={!online || isBusy} onClick={() => void drive.syncNow()}>
          <RefreshCw size={16} /> Sync now
        </Button>
        {drive.remote && <Button variant="secondary" disabled={!online || isBusy} onClick={async () => {
          const loaded = await drive.loadFromDrive()
          if (loaded) {
            setRestore(loaded)
            setConfirming(true)
          }
        }}>
          <CloudDownload size={17} /> Load from Drive
        </Button>}
      </div>
      {drive.busy && <p role="status">{drive.busy}</p>}
    </div>}

    {!!drive.syncError && !confirming && <p className="error" role="alert">{drive.syncError}</p>}

    {confirming && restore && <Dialog title="Load data from Google Drive?" close={() => { if (!applying) { setConfirming(false); setRestore(undefined) } }}>
      <div className="dialog-body stack">
        <p>This replaces the work on this device with {restore.projects.length} projects, {restore.items.length} items, and {restore.photos.length} photos stored in Google Drive.</p>
      </div>
      <footer className="dialog-foot end">
        <Button variant="secondary" disabled={applying} onClick={() => { setConfirming(false); setRestore(undefined) }}>Cancel</Button>
        <Button variant="danger" disabled={applying} onClick={async () => {
          setApplying(true)
          try {
            await drive.applyFromDrive(restore)
            setConfirming(false)
            setRestore(undefined)
          } finally {
            setApplying(false)
          }
        }}>{applying ? 'Loading…' : 'Load from Drive'}</Button>
      </footer>
    </Dialog>}
  </section>
}
