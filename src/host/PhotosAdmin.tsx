import { useEffect, useState } from 'react'
import { errText, supabase } from '../lib/supabase'
import { useHost } from './HostApp'

type Photo = { id: string; storage_path: string; caption: string | null; uploaded_by: string | null; approved: boolean; created_at: string; url?: string }

export default function PhotosAdmin() {
  const { can, me } = useHost()
  const write = can('photos', true)
  const [photos, setPhotos] = useState<Photo[]>([])
  const [open, setOpen] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function reload() {
    const { data, error } = await supabase.from('photos').select('*').order('created_at', { ascending: false })
    if (error) { setMsg(errText(error)); return }
    const list = data as Photo[]
    if (list.length) {
      const { data: urls } = await supabase.storage.from('photos').createSignedUrls(list.map(p => p.storage_path), 3600)
      urls?.forEach((u, i) => { list[i].url = u.signedUrl ?? undefined })
    }
    setPhotos(list)
    const s = await supabase.from('settings').select('value').eq('key', 'photos_open').maybeSingle()
    setOpen(s.data?.value === true)
  }
  useEffect(() => { reload() }, [])

  async function upload(files: FileList | null) {
    if (!files?.length) return
    setBusy(true)
    for (const f of Array.from(files)) {
      const path = `hosts/${crypto.randomUUID()}.${f.name.split('.').pop()}`
      const up = await supabase.storage.from('photos').upload(path, f, { contentType: f.type })
      if (up.error) { setMsg(errText(up.error)); continue }
      await supabase.from('photos').insert({ storage_path: path, uploaded_by: me.display_name || 'Sara & Michael', approved: true })
    }
    setBusy(false); reload()
  }
  async function toggleOpen() {
    if (!can('content', true)) { setMsg('You need access to the Guest website section to change this.'); return }
    await supabase.from('settings').update({ value: !open }).eq('key', 'photos_open'); reload()
  }
  async function approve(p: Photo) { await supabase.from('photos').update({ approved: !p.approved }).eq('id', p.id); reload() }
  async function remove(p: Photo) {
    if (!confirm('Delete this photo?')) return
    await supabase.storage.from('photos').remove([p.storage_path]); await supabase.from('photos').delete().eq('id', p.id); reload()
  }

  return (
    <>
      <h1>Photos</h1>
      <p className="lede">Upload your photographer’s favourites. When you open the photo page, guests who have RSVP’d can see these and add their own.</p>
      {msg && <div className="msg bad">{msg}</div>}
      <div className="toolbar">
        {write && <label className="hbtn primary">{busy ? 'Uploading…' : '⬆ Upload photos'}<input type="file" accept="image/*" multiple hidden onChange={e => upload(e.target.files)} /></label>}
        {open !== null && <button className="hbtn" onClick={toggleOpen}>{open ? '✓ Guests can see & upload photos (turn off)' : 'Open the photo page to guests'}</button>}
      </div>
      <div className="photos-grid">
        {photos.map(p => (
          <div key={p.id} style={{ opacity: p.approved ? 1 : .45 }}>
            {p.url && <a href={p.url} target="_blank" rel="noopener"><img src={p.url} alt={p.caption ?? ''} /></a>}
            <div className="small muted">{p.uploaded_by}</div>
            {write && <div className="row small"><button className="hbtn" onClick={() => approve(p)}>{p.approved ? 'Hide' : 'Show'}</button><button className="hbtn danger" onClick={() => remove(p)}>Delete</button></div>}
          </div>
        ))}
      </div>
      {photos.length === 0 && <p className="muted">No photos yet.</p>}
    </>
  )
}
