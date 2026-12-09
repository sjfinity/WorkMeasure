import { useCallback, useEffect, useRef, useState } from 'react'
import { createBackup, readBackup } from './backup.ts'
import { getGoogleClientId } from './config.ts'
import { db } from './db.ts'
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
} from './drive.ts'
import { message } from './files.ts'
import type { Records } from './model.ts'

export type SyncState = 'idle' | 'syncing' | 'synced' | 'pending' | 'error'

export type DriveSync = {
  clientId: string
  setClientId: (id: string) => void
  session: GoogleSession | null
  remote: DriveBackupFile | null
  syncState: SyncState
  syncError: string
  busy: string
  signIn: () => Promise<void>
  signOut: () => Promise<void>
  syncNow: () => Promise<void>
  loadFromDrive: () => Promise<Records | undefined>
  applyFromDrive: (records: Records) => Promise<void>
}

function isWorkspaceEmpty(records: Records | undefined): boolean {
  if (!records) return true
  return records.projects.length === 0 && records.items.length === 0 && records.payments.length === 0
}

export function useDriveSync(
  records: Records | undefined,
  online: boolean,
  notify: (text: string) => void,
): DriveSync {
  const [clientId, setClientId] = useState(getGoogleClientId)
  const [session, setSession] = useState<GoogleSession | null>(null)
  const [remote, setRemote] = useState<DriveBackupFile | null>(null)
  const [syncState, setSyncState] = useState<SyncState>('idle')
  const [syncError, setSyncError] = useState('')
  const [busy, setBusy] = useState('')

  const initializedRef = useRef(false)
  const skipNextChangeRef = useRef(false)
  const dirtyRef = useRef(false)
  const uploadingRef = useRef(false)
  const recordsRef = useRef(records)
  const sessionRef = useRef(session)
  const remoteRef = useRef(remote)

  recordsRef.current = records
  sessionRef.current = session
  remoteRef.current = remote

  const pushToDrive = useCallback(async (activeSession: GoogleSession, currentRecords: Records, existingId?: string) => {
    if (uploadingRef.current) return
    uploadingRef.current = true
    setSyncState('syncing')
    setSyncError('')
    try {
      if (Date.now() >= activeSession.expiresAt) throw new DriveAuthError()
      const blob = await createBackup(currentRecords)
      const fileId = existingId ?? remoteRef.current?.id ?? (await findDriveBackup(activeSession.accessToken))?.id
      const saved = await uploadDriveBackup(activeSession.accessToken, blob, fileId)
      remoteRef.current = saved
      setRemote(saved)
      dirtyRef.current = false
      setSyncState('synced')
    } catch (err) {
      if (err instanceof DriveAuthError) {
        sessionRef.current = null
        setSession(null)
        setSyncState('pending')
      } else {
        setSyncState('error')
      }
      setSyncError(message(err))
    } finally {
      uploadingRef.current = false
    }
  }, [])

  // Detect any local database mutation and auto-sync to Google Drive.
  useEffect(() => {
    if (!records) return
    if (!initializedRef.current) {
      initializedRef.current = true
      return
    }
    if (skipNextChangeRef.current) {
      skipNextChangeRef.current = false
      return
    }
    dirtyRef.current = true
    if (!session || !online) {
      setSyncState('pending')
      return
    }
    setSyncState('pending')
    const timer = window.setTimeout(() => {
      if (sessionRef.current && recordsRef.current && navigator.onLine) {
        void pushToDrive(sessionRef.current, recordsRef.current)
      }
    }, 1200)
    return () => window.clearTimeout(timer)
  }, [records, session, online, pushToDrive])

  // Flush pending local changes as soon as we are back online and signed in.
  useEffect(() => {
    if (online && session && dirtyRef.current && recordsRef.current && !uploadingRef.current) {
      void pushToDrive(session, recordsRef.current)
    }
  }, [online, session, pushToDrive])

  const signIn = useCallback(async () => {
    if (busy) return
    setBusy('Signing in…')
    setSyncError('')
    try {
      const { accessToken, expiresAt } = await requestGoogleToken(clientId, 'select_account')
      const [user, existing] = await Promise.all([
        fetchGoogleUser(accessToken),
        findDriveBackup(accessToken),
      ])
      const nextSession: GoogleSession = { accessToken, expiresAt, user }
      sessionRef.current = nextSession
      setSession(nextSession)
      remoteRef.current = existing
      setRemote(existing)

      const current = recordsRef.current
      if (existing && isWorkspaceEmpty(current)) {
        setBusy('Loading from Drive…')
        const blob = await downloadDriveBackup(accessToken, existing.id)
        const restored = await readBackup(blob)
        skipNextChangeRef.current = true
        await db.replaceAll(restored)
        dirtyRef.current = false
        setSyncState('synced')
        notify(`Signed in as ${user.email}. Loaded data from Google Drive.`)
      } else if (current && (!isWorkspaceEmpty(current) && (!existing || dirtyRef.current))) {
        await pushToDrive(nextSession, current, existing?.id)
        notify(`Signed in as ${user.email}. Synced to Google Drive.`)
      } else {
        setSyncState(existing ? 'synced' : 'idle')
        notify(`Signed in as ${user.email}. Auto-sync to Google Drive is on.`)
      }
    } catch (err) {
      setSyncError(message(err))
    } finally {
      setBusy('')
    }
  }, [busy, clientId, notify, pushToDrive])

  const signOut = useCallback(async () => {
    const token = sessionRef.current?.accessToken ?? ''
    sessionRef.current = null
    remoteRef.current = null
    setSession(null)
    setRemote(null)
    setSyncState(dirtyRef.current ? 'pending' : 'idle')
    setSyncError('')
    await revokeGoogleToken(token)
    notify('Signed out of Google.')
  }, [notify])

  const syncNow = useCallback(async () => {
    if (!sessionRef.current || !recordsRef.current || busy) return
    await pushToDrive(sessionRef.current, recordsRef.current)
    if (!syncError) notify('Synced to Google Drive.')
  }, [busy, notify, pushToDrive, syncError])

  const loadFromDrive = useCallback(async (): Promise<Records | undefined> => {
    const active = sessionRef.current
    const file = remoteRef.current
    if (!active || !file || busy) return undefined
    setBusy('Loading from Drive…')
    setSyncError('')
    try {
      if (Date.now() >= active.expiresAt) throw new DriveAuthError()
      const blob = await downloadDriveBackup(active.accessToken, file.id)
      return await readBackup(blob)
    } catch (err) {
      if (err instanceof DriveAuthError) {
        sessionRef.current = null
        setSession(null)
      }
      setSyncError(message(err))
      return undefined
    } finally {
      setBusy('')
    }
  }, [busy])

  const applyFromDrive = useCallback(async (restored: Records) => {
    skipNextChangeRef.current = true
    await db.replaceAll(restored)
    dirtyRef.current = false
    setSyncState('synced')
    notify('Loaded workspace from Google Drive.')
  }, [notify])

  return {
    clientId,
    setClientId,
    session,
    remote,
    syncState,
    syncError,
    busy,
    signIn,
    signOut,
    syncNow,
    loadFromDrive,
    applyFromDrive,
  }
}
