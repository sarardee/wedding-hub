// Guest photo gallery. Guests have no login: they send their private invite token.
// Only guests who have RSVP'd, and only once hosts have opened the photo page (setting photos_open).
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const EXT = new Set(['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'gif'])

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const { token, action, filename, type } = await req.json()
    if (typeof token !== 'string' || token.length < 8) return json({ error: 'Invite not found.' }, 404)
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    const { data: h } = await db.from('households').select('id,display_name,rsvp_submitted_at').eq('token', token).maybeSingle()
    if (!h) return json({ error: 'Invite not found.' }, 404)
    const { data: open } = await db.from('settings').select('value').eq('key', 'photos_open').maybeSingle()
    if (open?.value !== true || !h.rsvp_submitted_at) return json({ error: 'Photos aren’t open yet.' }, 403)

    if (action === 'list') {
      const { data: rows } = await db.from('photos').select('id,storage_path,caption').eq('approved', true).order('created_at', { ascending: false }).limit(500)
      if (!rows?.length) return json({ photos: [] })
      const { data: urls } = await db.storage.from('photos').createSignedUrls(rows.map(r => r.storage_path), 3600)
      return json({ photos: rows.map((r, i) => ({ id: r.id, caption: r.caption, url: urls?.[i]?.signedUrl })).filter(p => p.url) })
    }

    if (action === 'upload') {
      const ext = String(filename ?? '').split('.').pop()?.toLowerCase() ?? ''
      if (!EXT.has(ext) || !String(type ?? '').startsWith('image/')) return json({ error: 'Photos only, please.' }, 400)
      const { count } = await db.from('photos').select('id', { count: 'exact', head: true }).eq('household_id', h.id)
      if ((count ?? 0) >= 300) return json({ error: 'Upload limit reached. Thank you for all the photos!' }, 429)
      const path = `guests/${h.id}/${crypto.randomUUID()}.${ext}`
      const { data, error } = await db.storage.from('photos').createSignedUploadUrl(path)
      if (error) throw error
      await db.from('photos').insert({ storage_path: path, household_id: h.id, uploaded_by: h.display_name, approved: true })
      return json({ path, token: data.token })
    }
    return json({ error: 'Unknown action' }, 400)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
