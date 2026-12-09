const CLIENT_ID_STORAGE_KEY = 'workmeasure-google-client-id'

const envClientId =
  typeof import.meta !== 'undefined' &&
  typeof import.meta.env?.VITE_GOOGLE_CLIENT_ID === 'string'
    ? import.meta.env.VITE_GOOGLE_CLIENT_ID.trim()
    : ''

export function getGoogleClientId(): string {
  if (envClientId) return envClientId
  try {
    return (localStorage.getItem(CLIENT_ID_STORAGE_KEY) ?? '').trim()
  } catch {
    return ''
  }
}

export function hasEnvGoogleClientId(): boolean {
  return Boolean(envClientId)
}

export function saveGoogleClientId(clientId: string): void {
  const trimmed = clientId.trim()
  if (trimmed) localStorage.setItem(CLIENT_ID_STORAGE_KEY, trimmed)
  else localStorage.removeItem(CLIENT_ID_STORAGE_KEY)
}
