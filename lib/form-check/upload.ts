// lib/form-check/upload.ts
// Uploads a form-check photo to the trainee's Drive folder through the existing media routes
// (/api/media/init-upload → PUT to Drive → /api/media/register) and returns its MediaFiles FileID.

import { supabase } from '../supabaseClient'

async function token() {
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? ''
}

export async function photoUrl(fileId: number) {
  return `/api/media/stream/${fileId}?token=${encodeURIComponent(await token())}`
}

export async function uploadFormPhoto(blob: Blob, email: string, fileName: string): Promise<number> {
  const t = await token()
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }
  const mimeType = 'image/jpeg'

  const init = await fetch('/api/media/init-upload', { method: 'POST', headers, body: JSON.stringify({ email, fileName, mimeType, fileSize: blob.size }) })
  const initJson = await init.json()
  if (!init.ok) throw new Error(initJson.error || 'שגיאה בפתיחת ההעלאה')

  const driveFileId = await new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.addEventListener('load', () => {
      if (xhr.status === 200 || xhr.status === 201) {
        try { resolve(JSON.parse(xhr.responseText).id) } catch { reject(new Error('תשובה לא צפויה מ-Drive')) }
      } else reject(new Error(`שגיאת העלאה: ${xhr.status}`))
    })
    xhr.addEventListener('error', () => reject(new Error('שגיאת רשת')))
    xhr.open('PUT', initJson.uploadUrl)
    xhr.setRequestHeader('Content-Range', `bytes 0-${blob.size - 1}/${blob.size}`)
    xhr.setRequestHeader('Content-Type', mimeType)
    xhr.send(blob)
  })

  const reg = await fetch('/api/media/register', { method: 'POST', headers, body: JSON.stringify({ email, driveFileId, fileName, mimeType, fileSize: blob.size }) })
  const regJson = await reg.json()
  if (!reg.ok) throw new Error(regJson.error || 'שגיאה בשמירת הקובץ')
  return regJson.file.FileID as number
}
