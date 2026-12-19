'use client'

// Dashboard: download the shown user's last year as CSV files (to analyze in a spreadsheet or an AI).

import { useState } from 'react'
import { LuDownload, LuLoaderCircle } from 'react-icons/lu'
import { exportClimbingCsv, exportTrainingCsv, exportWellnessCsv } from '@/lib/csv-export'

const FILES = [
  { key: 'wellness', label: 'וולנס', sub: 'אנרגיה, שינה, כאבים', run: exportWellnessCsv },
  { key: 'training', label: 'אימונים ותרגילים', sub: 'כל סט: חזרות, משקל, זמן', run: exportTrainingCsv },
  { key: 'climbing', label: 'יומן טיפוס', sub: 'מסלולים, דירוגים, ניסיונות', run: exportClimbingCsv },
] as const

export default function DataExport({ email, name }: { email: string; name: string }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const run = async (f: typeof FILES[number]) => {
    setBusy(f.key); setMsg(null)
    try {
      const n = await f.run(email, name)
      setMsg({ ok: true, text: n ? `ירד קובץ ${f.label} · ${n} שורות` : `אין נתוני ${f.label} בשנה האחרונה (ירד קובץ ריק)` })
    } catch (e) {
      setMsg({ ok: false, text: `ההורדה נכשלה: ${e instanceof Error ? e.message : String(e)}` })
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="bg-surface rounded-xl border p-6">
      <h2 className="text-xl font-bold text-fg flex items-center gap-2">
        <LuDownload aria-hidden className="w-5 h-5 shrink-0 text-accent" />הורדת נתונים
      </h2>
      <p className="text-sm text-muted mt-1 mb-4">השנה האחרונה, כקובצי CSV. אפשר לפתוח באקסל או להעלות ל-AI ולבקש ניתוח.</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {FILES.map(f => (
          <button
            key={f.key}
            type="button"
            disabled={!!busy}
            onClick={() => run(f)}
            className="min-h-16 rounded-xl border border-line-strong bg-raised hover:bg-surface px-3 py-2 flex items-center gap-3 text-start disabled:opacity-60"
          >
            {busy === f.key
              ? <LuLoaderCircle aria-hidden className="w-5 h-5 text-accent animate-spin shrink-0" />
              : <LuDownload aria-hidden className="w-5 h-5 text-accent shrink-0" />}
            <span className="min-w-0">
              <span className="block font-bold">{f.label}</span>
              <span className="block text-xs text-muted">{f.sub}</span>
            </span>
          </button>
        ))}
      </div>
      {msg && <p role="status" className={`text-sm mt-3 font-semibold ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p>}
    </section>
  )
}
