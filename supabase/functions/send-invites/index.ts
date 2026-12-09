// Sends invitation (or reminder) emails through Resend.
// Caller must be a signed-in host allowed to edit guests, or (split mode) a guest who just gave someone
// on their invite their own invite: { split: { token, household_id } } sends that one new invite once. Needs the RESEND_API_KEY secret,
// and the settings "email_from" and "site_url".
// { maybe_reminders: true } with the x-cron-secret header (the daily database job) emails every invite that still has a "maybe"
// on 21, 7 and 2 days before the RSVP deadline, at most once a day each.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const auth = req.headers.get('Authorization') ?? ''
    const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const body = await req.json()
    let household_ids: string[]
    let template = body.template ?? 'invite'
    let fromName = ''
    if (body.maybe_reminders) {
      const { data: ok } = await admin.rpc('cron_secret_ok', { p_secret: req.headers.get('x-cron-secret') ?? '' })
      if (ok !== true) return json({ error: 'Not allowed.' }, 403)
      const { data: dl } = await admin.from('settings').select('value').eq('key', 'rsvp_deadline').maybeSingle()
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date())   // YYYY-MM-DD
      const days = Math.round((Date.parse(String(dl?.value)) - Date.parse(today)) / 864e5)
      if (!body.force && ![21, 7, 2].includes(days)) return json({ sent: 0, skipped: `not a reminder day (${days} days to go)` })
      const { data: maybes } = await admin.from('rsvp_responses').select('guests!inner(household_id)').is('attending', null)
      const ids = [...new Set((maybes ?? []).map(m => (m.guests as unknown as { household_id: string }).household_id))]
      const startOfDay = new Date(Date.now() - 20 * 3600e3).toISOString()
      const { data: due } = ids.length ? await admin.from('households').select('id,maybe_reminded_at').in('id', ids) : { data: [] }
      household_ids = (due ?? []).filter(h => !h.maybe_reminded_at || h.maybe_reminded_at < startOfDay).map(h => h.id)
      template = 'maybe'
      if (!household_ids.length) return json({ sent: 0, results: [] })
    } else if (body.split) {
      // A guest passing part of their invite along: only the brand-new, never-sent invite split from theirs.
      const { token, household_id } = body.split
      const { data: src } = await admin.from('households').select('id,display_name').eq('token', String(token)).maybeSingle()
      const { data: dst } = await admin.from('households').select('id,split_from,invite_status,created_at').eq('id', String(household_id)).maybeSingle()
      if (!src || !dst || dst.split_from !== src.id || dst.invite_status !== 'not_sent'
          || Date.now() - new Date(dst.created_at).getTime() > 3600e3) return json({ error: 'That invite can’t be sent from here.' }, 403)
      household_ids = [dst.id]; template = 'invite'; fromName = src.display_name
    } else {
      const { data: allowed } = await asUser.rpc('host_can', { p_section: 'guests', p_write: true })
      if (allowed !== true) return json({ error: 'Only hosts can send invites.' }, 403)
      household_ids = body.household_ids
      if (!Array.isArray(household_ids) || household_ids.length === 0) return json({ error: 'No invites selected.' }, 400)
      if (household_ids.length > 200) return json({ error: 'Send at most 200 at a time.' }, 400)
    }

    const key = Deno.env.get('RESEND_API_KEY')
    const { data: settings } = await admin.from('settings').select('key,value').in('key', ['email_from', 'site_url', 'couple'])
    const s = Object.fromEntries((settings ?? []).map(r => [r.key, r.value]))
    if (!key || !s.email_from || !s.site_url) {
      return json({ error: 'Automatic email isn’t set up yet (needs an email service key, a sender address and the website address). Use “Send them yourself” for now.' }, 400)
    }
    const site = String(s.site_url).replace(/\/$/, '')

    const { data: tpls } = await admin.from('email_templates').select('*')
    const { data: hs, error } = await admin.from('households').select('id,display_name,email,token,group_code,invite_status,guests(name,is_plus_one)').in('id', household_ids)
    if (error) throw error

    const results: { id: string; status: string }[] = []
    let sent = 0
    for (const h of hs ?? []) {
      if (!h.email) { results.push({ id: h.id, status: 'no email' }); continue }
      const t = tpls?.find(t => t.key === (template === 'reminder' || template === 'maybe' ? template : h.group_code))
      const names = (h.guests as { name: string | null }[]).map(g => g.name).filter(Boolean).join(' & ') || h.display_name
      const link = template === 'maybe' ? `${site}/w/${h.token}#rsvp` : `${site}/i/${h.token}`
      const cta = template === 'maybe' ? 'Update your RSVP' : 'Open your invitation'
      const party = h.group_code === 'C'
      const gif = `${site}/email/${party ? 'card-party' : 'card'}.gif`
      const html = `<!doctype html><html><body style="margin:0;background:#efede0;padding:24px 12px;font-family:Georgia,serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:520px;background:#0c1f17;border-radius:18px;color:#f8f7e5" cellpadding="0" cellspacing="0">
<tr><td style="padding:28px 28px 0;text-align:center;font-family:'Courier New',monospace;font-size:16px;color:#dfe2d2">dear ${esc(names.toLowerCase())},</td></tr>
<tr><td align="center" style="padding:16px 20px 0"><a href="${link}"><img src="${gif}" width="440" alt="${party ? 'Sara & Michael just got married! Saturday, April 10, 2027' : 'Sara & Michael are getting married! Saturday, April 10, 2027'}" style="display:block;width:100%;max-width:440px;border-radius:12px;border:0"></a></td></tr>
${fromName ? `<tr><td style="padding:18px 30px 0;text-align:center;font-family:'Courier New',monospace;font-size:14px;color:#dfe2d2">${esc(fromName)} passed along your very own invitation, so you can reply yourself.</td></tr>` : ''}
<tr><td style="padding:22px 30px 0;text-align:center;font-size:19px;line-height:1.5">${esc(t?.greeting ?? '')}</td></tr>
<tr><td style="padding:12px 30px 0;text-align:center;font-family:'Courier New',monospace;font-size:15px;line-height:1.6;color:#dfe2d2">${esc(t?.body ?? '')}</td></tr>
<tr><td align="center" style="padding:26px 20px 30px"><a href="${link}" style="display:inline-block;background:#f8f7e5;color:#0c1f17;text-decoration:none;font-family:Arial,sans-serif;font-weight:bold;font-size:18px;padding:16px 34px;border-radius:999px">${cta}</a></td></tr>
<tr><td style="padding:0 30px 28px;text-align:center;font-family:'Courier New',monospace;font-size:13px;color:#b9c0b0">This link is just for you. Questions? Text Sara or Michael.<br>with love, ${esc(String(s.couple ?? 'Sara & Michael'))}</td></tr>
</table></td></tr></table></body></html>`
      const text = `${names},\n\n${fromName ? `${fromName} passed along your very own invitation, so you can reply yourself.\n\n` : ''}${t?.greeting ?? ''}\n\n${t?.body ?? ''}\n\n${cta}: ${link}\n\nLove, ${s.couple ?? 'Sara & Michael'}`
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: s.email_from, to: [h.email], subject: t?.subject ?? 'You’re invited!', html, text }),
      })
      if (!r.ok) { results.push({ id: h.id, status: `failed: ${(await r.text()).slice(0, 120)}` }); continue }
      sent++
      results.push({ id: h.id, status: 'sent' })
      if (template === 'maybe') await admin.from('households').update({ maybe_reminded_at: new Date().toISOString() }).eq('id', h.id)
      else await admin.from('households').update({
        invite_sent_at: new Date().toISOString(),
        invite_status: h.invite_status === 'not_sent' ? 'sent' : h.invite_status,
      }).eq('id', h.id)
    }
    return json({ sent, results })
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
