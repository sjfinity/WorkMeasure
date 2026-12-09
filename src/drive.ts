export const DRIVE_BACKUP_NAME = 'workmeasure-backup.zip'
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client'
const DRIVE_API = 'https://www.googleapis.com/drive/v3/files'
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files'
const USERINFO_API = 'https://www.googleapis.com/oauth2/v3/userinfo'
const SCOPES = [
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
].join(' ')

export type GoogleUser = {
  email: string
  name: string
  picture?: string
}

export type GoogleSession = {
  accessToken: string
  expiresAt: number
  user: GoogleUser
}

export type DriveBackupFile = {
  id: string
  name: string
  modifiedTime: string
  size: number
}

export class DriveAuthError extends Error {
  constructor(message = 'Google session expired. Sign in again.') {
    super(message)
    this.name = 'DriveAuthError'
  }
}

type TokenResponse = {
  access_token?: string
  expires_in?: number
  error?: string
  error_description?: string
}

type GoogleOAuth2 = {
  initTokenClient(config: {
    client_id: string
    scope: string
    callback: (response: TokenResponse) => void
    error_callback?: (error: { type?: string; message?: string }) => void
  }): { requestAccessToken(options?: { prompt?: '' | 'consent' | 'select_account' }): void }
  revoke(token: string, done?: () => void): void
}

declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOAuth2 } }
  }
}

let gisPromise: Promise<void> | undefined

export function loadGisScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  if (gisPromise) return gisPromise
  gisPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_URL}"]`)
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true })
      existing.addEventListener('error', () => {
        gisPromise = undefined
        reject(new Error('Could not load Google Sign-In. Check your internet connection.'))
      }, { once: true })
      return
    }
    const script = document.createElement('script')
    script.src = GIS_SCRIPT_URL
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () => {
      gisPromise = undefined
      reject(new Error('Could not load Google Sign-In. Check your internet connection.'))
    }
    document.head.appendChild(script)
  })
  return gisPromise
}

export async function requestGoogleToken(
  clientId: string,
  prompt: '' | 'consent' | 'select_account' = '',
): Promise<{ accessToken: string; expiresAt: number }> {
  if (!clientId.trim()) throw new Error('Google OAuth Client ID is not configured.')
  await loadGisScript()
  const oauth2 = window.google?.accounts?.oauth2
  if (!oauth2) throw new Error('Google Sign-In failed to initialize.')
  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: SCOPES,
      callback: response => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description || response.error || 'Google sign-in was cancelled.'))
          return
        }
        const ttlMs = Math.max(60, Number(response.expires_in ?? 3600) - 60) * 1000
        resolve({ accessToken: response.access_token, expiresAt: Date.now() + ttlMs })
      },
      error_callback: error => {
        reject(new Error(error.message || 'Google sign-in popup was closed or blocked.'))
      },
    })
    client.requestAccessToken({ prompt })
  })
}

export function revokeGoogleToken(accessToken: string): Promise<void> {
  return new Promise(resolve => {
    const oauth2 = window.google?.accounts?.oauth2
    if (!oauth2 || !accessToken) {
      resolve()
      return
    }
    oauth2.revoke(accessToken, () => resolve())
  })
}

async function checkResponse(response: Response, fallback: string): Promise<Response> {
  if (response.status === 401) throw new DriveAuthError()
  if (!response.ok) {
    let detail = ''
    try {
      const body = await response.json() as { error?: { message?: string } }
      detail = body?.error?.message ?? ''
    } catch {
      // Ignore non-JSON error bodies.
    }
    throw new Error(detail ? `${fallback}: ${detail}` : `${fallback} (HTTP ${response.status}).`)
  }
  return response
}

export async function fetchGoogleUser(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<GoogleUser> {
  const response = await checkResponse(
    await fetchFn(USERINFO_API, { headers: { Authorization: `Bearer ${accessToken}` } }),
    'Could not read Google account profile',
  )
  const data = await response.json() as { email?: string; name?: string; picture?: string }
  if (!data.email) throw new Error('Google account email was not returned.')
  return { email: data.email, name: data.name || data.email, picture: data.picture }
}

export async function findDriveBackup(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<DriveBackupFile | null> {
  const params = new URLSearchParams({
    spaces: 'appDataFolder',
    q: `name='${DRIVE_BACKUP_NAME}' and trashed=false`,
    fields: 'files(id,name,modifiedTime,size)',
    pageSize: '1',
    orderBy: 'modifiedTime desc',
  })
  const response = await checkResponse(
    await fetchFn(`${DRIVE_API}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
    'Could not check Google Drive app folder',
  )
  const data = await response.json() as {
    files?: Array<{ id?: string; name?: string; modifiedTime?: string; size?: string | number }>
  }
  const file = data.files?.[0]
  if (!file?.id) return null
  return {
    id: file.id,
    name: file.name ?? DRIVE_BACKUP_NAME,
    modifiedTime: file.modifiedTime ?? '',
    size: Number(file.size ?? 0),
  }
}

export async function uploadDriveBackup(
  accessToken: string,
  blob: Blob,
  existingFileId?: string,
  fetchFn: typeof fetch = fetch,
): Promise<DriveBackupFile> {
  const boundary = `workmeasure_${crypto.randomUUID().replace(/-/g, '')}`
  const metadata = existingFileId
    ? { name: DRIVE_BACKUP_NAME }
    : { name: DRIVE_BACKUP_NAME, parents: ['appDataFolder'] }
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: application/zip\r\n\r\n`,
    blob,
    `\r\n--${boundary}--`,
  ], { type: `multipart/related; boundary=${boundary}` })

  const url = existingFileId
    ? `${DRIVE_UPLOAD_API}/${encodeURIComponent(existingFileId)}?uploadType=multipart&fields=id,name,modifiedTime,size`
    : `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,modifiedTime,size`

  const response = await checkResponse(
    await fetchFn(url, {
      method: existingFileId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }),
    'Could not upload backup to Google Drive',
  )
  const file = await response.json() as { id: string; name?: string; modifiedTime?: string; size?: string | number }
  return {
    id: file.id,
    name: file.name ?? DRIVE_BACKUP_NAME,
    modifiedTime: file.modifiedTime ?? new Date().toISOString(),
    size: Number(file.size ?? blob.size),
  }
}

export async function downloadDriveBackup(
  accessToken: string,
  fileId: string,
  fetchFn: typeof fetch = fetch,
): Promise<Blob> {
  const response = await checkResponse(
    await fetchFn(`${DRIVE_API}/${encodeURIComponent(fileId)}?alt=media`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
    'Could not download backup from Google Drive',
  )
  return response.blob()
}
