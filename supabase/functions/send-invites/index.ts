// Sends invitation (or reminder) emails through Resend.
// Caller must be a signed-in host allowed to edit guests, or (split mode) a guest who just gave someone
// on their invite their own invite: { split: { token, household_id } } sends that one new invite once. Needs the RESEND_API_KEY secret,
// and the settings "email_from" and "site_url".
// { maybe_reminders: true } with the x-cron-secret header (the daily database job) emails every invite that still has a "maybe"
// on 21, 7 and 2 days before the RSVP deadline, at most once a day each.
// { announcement_id } (host) emails an update to everyone in its audience who has an email address.
// { rsvp_alert: { household_id, changed } } and { rsvp_digest: true } (database trigger / daily job, x-cron-secret) email the
// couple about new and changed replies; { rsvp_alert_test: true } (host) sends a sample alert to the alert recipients.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

// deno-lint-ignore no-explicit-any
type Admin = any
// Everyone on an invite, main guests first and plus-ones after, the same order as on the website.
type Person = { name: string | null; is_plus_one?: boolean; sort?: number | null }
const byInvite = (a: Person, b: Person) => Number(!!a.is_plus_one) - Number(!!b.is_plus_one) || (a.sort ?? 0) - (b.sort ?? 0)
const namesOf = (gs: Person[], fallback: string) => [...gs].sort(byInvite).map(g => g.name).filter(Boolean).join(' & ') || fallback
async function setting(admin: Admin, keys: string[]) {
  const { data } = await admin.from('settings').select('key,value').in('key', keys)
  return Object.fromEntries(((data ?? []) as { key: string; value: unknown }[]).map(r => [r.key, r.value])) as Record<string, unknown>
}
async function mail(_admin: Admin, cfg: Record<string, unknown>, to: string[], subject: string, html: string, text: string) {
  const key = Deno.env.get('RESEND_API_KEY')
  if (!key || !cfg.email_from) return { ok: false, error: 'Automatic email isn’t set up yet.' }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: cfg.email_from, to, subject, html, text, headers: { 'X-Entity-Ref-ID': crypto.randomUUID() } }),
  })
  return r.ok ? { ok: true, error: '' } : { ok: false, error: (await r.text()).slice(0, 160) }
}
// The green card every guest email sits in.
const shell = (rows: string, couple: string) => `<!doctype html><html><body style="margin:0;background:#efede0;padding:24px 12px;font-family:Georgia,serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:520px;background:#0c1f17;border-radius:18px;color:#f8f7e5" cellpadding="0" cellspacing="0">${rows}
<tr><td style="padding:0 30px 28px;text-align:center;font-family:'Courier New',monospace;font-size:13px;color:#b9c0b0">This link is just for you. Questions? Text Sara or Michael.<br>with love, ${esc(couple)}</td></tr>
</table></td></tr></table></body></html>`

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
    const cronOk = async () => (await admin.rpc('cron_secret_ok', { p_secret: req.headers.get('x-cron-secret') ?? '' })).data === true
    const hostOk = async () => (await asUser.rpc('host_can', { p_section: 'guests', p_write: true })).data === true

    if (body.dns_check) {
      // Diagnostic (job secret only): what the world sees for the email-sending DNS records.
      if (!(await cronOk())) return json({ error: 'Not allowed.' }, 403)
      const d = 'michaelandsara.life'
      const out: Record<string, unknown> = {}
      for (const [n, t] of [[`resend._domainkey.${d}`, 'TXT'], [`send.${d}`, 'TXT'], [`send.${d}`, 'MX'], [`send.${d}`, 'CNAME'], [`rsend.${d}`, 'CNAME'], [`rsend.${d}`, 'TXT'], [`_dmarc.${d}`, 'TXT'], [d, 'TXT'], [d, 'MX'], [d, 'NS']] as const) {
        try { out[`${n} ${t}`] = await Deno.resolveDns(n, t as 'TXT') } catch (e) { out[`${n} ${t}`] = String(e instanceof Error ? e.name : e) }
      }
      return json(out)
    }

    if (body.rsvp_alert || body.rsvp_digest || body.rsvp_alert_test) {
      if (body.rsvp_alert_test ? !(await hostOk()) : !(await cronOk())) return json({ error: 'Not allowed.' }, 403)
      const cfg = await setting(admin, ['rsvp_alerts', 'rsvp_alert_emails', 'email_from', 'site_url', 'couple'])
      const mode = String(cfg.rsvp_alerts ?? 'instant')
      if (body.rsvp_alert && mode !== 'instant') return json({ sent: 0, skipped: `alerts are ${mode}` })
      if (body.rsvp_digest && mode !== 'daily') return json({ sent: 0, skipped: `alerts are ${mode}` })
      let to = String(cfg.rsvp_alert_emails ?? '').split(/[,;\s]+/).map(e => e.trim()).filter(e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))
      if (!to.length) to = ((await admin.from('hosts').select('email').eq('role', 'owner').eq('active', true)).data ?? []).map(h => h.email)
      if (!to.length) return json({ sent: 0, skipped: 'no one to alert' })
      let q = admin.from('households').select('id,display_name,group_code,email,rsvp_submitted_at,rsvp_message,guests(name,is_plus_one,dietary,sort,rsvp_responses(event_key,attending))')
      if (body.rsvp_alert) q = q.eq('id', String(body.rsvp_alert.household_id))
      else if (body.rsvp_digest) q = q.gte('rsvp_submitted_at', new Date(Date.now() - 24 * 3600e3).toISOString()).order('rsvp_submitted_at')
      else q = q.not('rsvp_submitted_at', 'is', null).order('rsvp_submitted_at', { ascending: false }).limit(1)
      const { data: hs } = await q
      if (!hs?.length) return json({ sent: 0, skipped: body.rsvp_alert_test ? 'No one has replied yet, so there is nothing to show in a sample.' : 'no replies' })
      const { data: evs } = await admin.from('events').select('key,name').order('sort')
      const evName = (k: string) => (evs?.find(e => e.key === k)?.name ?? k).replace(/^The /, '')
      const blocks = hs.map(h => {
        const gs = (h.guests as any[]).sort(byInvite)
        const lines = gs.map(g => {
          const rs = (g.rsvp_responses as { event_key: string; attending: boolean | null }[])
            .sort((a, b) => (evs?.findIndex(e => e.key === a.event_key) ?? 0) - (evs?.findIndex(e => e.key === b.event_key) ?? 0))
            .map(r => `${evName(r.event_key)}: ${r.attending === true ? 'yes' : r.attending === false ? 'no' : 'maybe'}`).join(' · ')
          return { name: g.name || 'Plus-one', rs, diet: g.dietary as string | null }
        })
        return { h, lines }
      })
      const verb = body.rsvp_alert?.changed ? 'updated their RSVP' : 'replied'
      const subject = body.rsvp_digest ? `RSVPs: ${hs.length} new or changed in the last day`
        : `${body.rsvp_alert_test ? '[Sample] ' : ''}RSVP: ${hs[0].display_name} ${verb}`
      const site = String(cfg.site_url ?? '').replace(/\/$/, '')
      const html = `<!doctype html><html><body style="margin:0;background:#f6f5ec;padding:20px 12px;font-family:Arial,sans-serif;color:#242424">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:14px;border:1px solid #e3e1d3" cellpadding="0" cellspacing="0">
<tr><td style="padding:20px 22px 6px;font-size:20px;font-weight:bold;color:#0c1f17">${esc(subject.replace(/^\[Sample\] /, ''))}</td></tr>
${body.rsvp_alert_test ? '<tr><td style="padding:0 22px 6px;font-size:13px;color:#8a5f36">This is a sample using the most recent reply.</td></tr>' : ''}
${blocks.map(({ h, lines }) => `<tr><td style="padding:12px 22px;border-top:1px solid #eee">
<div style="font-size:16px;font-weight:bold">${esc(h.display_name)} <span style="font-weight:normal;color:#777;font-size:13px">· group ${esc(h.group_code)}</span></div>
${lines.map(l => `<div style="font-size:14px;margin-top:6px"><b>${esc(l.name)}</b>: ${esc(l.rs || 'no answer')}${l.diet ? `<br><span style="color:#666">Dietary: ${esc(l.diet)}</span>` : ''}</div>`).join('')}
${h.rsvp_message ? `<div style="font-size:14px;margin-top:8px;padding:8px 10px;background:#f6f5ec;border-radius:8px">“${esc(h.rsvp_message)}”</div>` : ''}
${h.email ? `<div style="font-size:12px;color:#888;margin-top:6px">Email for updates: ${esc(h.email)}</div>` : ''}
</td></tr>`).join('')}
<tr><td style="padding:14px 22px 20px;border-top:1px solid #eee;font-size:13px"><a href="${site}/host/guests" style="color:#0c1f17">Open the guest list</a> · <a href="${site}/host/updates" style="color:#0c1f17">Change alert settings</a></td></tr>
</table></body></html>`
      const text = `${subject}\n\n` + blocks.map(({ h, lines }) => `${h.display_name} (group ${h.group_code})\n` + lines.map(l => `- ${l.name}: ${l.rs || 'no answer'}${l.diet ? ` (dietary: ${l.diet})` : ''}`).join('\n') + (h.rsvp_message ? `\n"${h.rsvp_message}"` : '')).join('\n\n') + `\n\n${site}/host/guests`
      const r = await mail(admin, cfg, to, subject, html, text)
      return r.ok ? json({ sent: 1, to: to.length }) : json({ error: r.error }, 400)
    }

    if (body.announcement_id) {
      if (!(await hostOk())) return json({ error: 'Only hosts can send updates.' }, 403)
      const { data: a } = await admin.from('announcements').select('*').eq('id', String(body.announcement_id)).maybeSingle()
      if (!a) return json({ error: 'That update wasn’t found.' }, 404)
      const cfg = await setting(admin, ['email_from', 'site_url', 'couple'])
      if (!Deno.env.get('RESEND_API_KEY') || !cfg.email_from || !cfg.site_url) return json({ error: 'Automatic email isn’t set up yet, so this update is only on the website for now.' }, 400)
      const site = String(cfg.site_url).replace(/\/$/, '')
      const { data: ids } = await admin.rpc('announcement_household_ids', { p_audience: a.audience })
      const idList = ((ids ?? []) as unknown[]).map(x => typeof x === 'string' ? x : (x as any).announcement_household_ids)
      const { data: hs } = idList.length ? await admin.from('households').select('id,display_name,email,token,guests(name,is_plus_one,sort)').in('id', idList) : { data: [] }
      const results: { id: string; status: string }[] = []
      let sent = 0
      for (const h of hs ?? []) {
        if (!h.email) { results.push({ id: h.id, status: 'no email' }); continue }
        const names = namesOf(h.guests as Person[], h.display_name)
        const link = `${site}/w/${h.token}`
        const paras = String(a.body).split(/\n{2,}/).map(p => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('')
        const html = shell(`
<tr><td style="padding:28px 28px 0;text-align:center;font-family:'Courier New',monospace;font-size:15px;color:#dfe2d2">dear ${esc(names.toLowerCase())},</td></tr>
<tr><td style="padding:14px 28px 0;text-align:center;font-size:28px;line-height:1.2">${esc(a.subject)}</td></tr>
<tr><td style="padding:18px 30px 0;font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#eceadb">${paras}</td></tr>
<tr><td align="center" style="padding:14px 20px 30px"><a href="${link}" style="display:inline-block;background:#f8f7e5;color:#0c1f17;text-decoration:none;font-family:Arial,sans-serif;font-weight:bold;font-size:17px;padding:14px 30px;border-radius:999px">Open your wedding page</a></td></tr>`, String(cfg.couple ?? 'Sara & Michael'))
        const text = `${names},\n\n${a.subject}\n\n${a.body}\n\nYour wedding page: ${link}\n\nLove, ${cfg.couple ?? 'Sara & Michael'}`
        const r = await mail(admin, cfg, [h.email], a.subject, html, text)
        if (!r.ok) { results.push({ id: h.id, status: `failed: ${r.error}` }); continue }
        sent++; results.push({ id: h.id, status: 'sent' })
      }
      if (sent) await admin.from('announcements').update({ emailed_at: new Date().toISOString(), email_count: (a.email_count ?? 0) + sent }).eq('id', a.id)
      return json({ sent, no_email: results.filter(r => r.status === 'no email').length, failed: results.filter(r => r.status.startsWith('failed')).length, results })
    }

    if (body.maybe_reminders) {
      if (!(await cronOk())) return json({ error: 'Not allowed.' }, 403)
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
      if (!(await hostOk()) && !(await cronOk())) return json({ error: 'Only hosts can send invites.' }, 403)
      household_ids = body.household_ids
      if (!Array.isArray(household_ids) || household_ids.length === 0) return json({ error: 'No invites selected.' }, 400)
      if (household_ids.length > 200) return json({ error: 'Send at most 200 at a time.' }, 400)
    }

    const key = Deno.env.get('RESEND_API_KEY')
    const { data: settings } = await admin.from('settings').select('key,value').in('key', ['email_from', 'site_url', 'couple', 'wedding_date', 'rsvp_deadline'])
    const s = Object.fromEntries((settings ?? []).map(r => [r.key, r.value]))
    const longDate = (iso: unknown) => new Date(`${String(iso)}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    const when = longDate(s.wedding_date ?? '2027-04-10'), rsvpBy = longDate(s.rsvp_deadline ?? '2027-01-10')
    if (!key || !s.email_from || !s.site_url) {
      return json({ error: 'Automatic email isn’t set up yet (needs an email service key, a sender address and the website address). Use “Send them yourself” for now.' }, 400)
    }
    const site = String(s.site_url).replace(/\/$/, '')

    const { data: tpls } = await admin.from('email_templates').select('*')
    const { data: hs, error } = await admin.from('households').select('id,display_name,email,token,group_code,invite_status,guests(name,is_plus_one,sort)').in('id', household_ids)
    if (error) throw error

    const results: { id: string; status: string }[] = []
    let sent = 0
    for (const h of hs ?? []) {
      if (!h.email) { results.push({ id: h.id, status: 'no email' }); continue }
      const t = tpls?.find(t => t.key === (template === 'reminder' || template === 'maybe' ? template : h.group_code))
      const names = namesOf(h.guests as Person[], h.display_name)
      const link = template === 'maybe' ? `${site}/w/${h.token}#rsvp` : `${site}/i/${h.token}`
      const cta = template === 'maybe' ? 'Update your RSVP' : 'Open your invitation'
      const party = h.group_code === 'C'
      const gif = `${site}/email/${party ? 'card-party' : 'card'}.gif`
      // Invitations: greeting, title, the photo (with its "click to open" button), date and RSVP-by; the rest waits behind the click.
      const isInvite = template !== 'maybe' && template !== 'reminder'
      const cheer = party ? 'Come party with us!' : 'Celebrate with us!'
      const title = `We’re getting married! ${cheer}`
      const html = isInvite ? `<!doctype html><html><head><meta name="color-scheme" content="light only"></head><body style="margin:0;padding:0;background:#0c1f17" bgcolor="#0c1f17">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(title)}. ${esc(when)}.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0c1f17" style="background:#0c1f17"><tr><td align="center" style="padding:28px 12px 22px">
<table role="presentation" width="100%" style="max-width:480px;background:#f8f7e5;border-radius:18px" bgcolor="#f8f7e5" cellpadding="0" cellspacing="0"><tr><td style="padding:10px">
<table role="presentation" width="100%" style="border:1.5px solid #0c1f17;border-radius:12px" cellpadding="0" cellspacing="0">
<tr><td style="padding:28px 22px 0;text-align:center;font-family:'Courier New',monospace;font-size:16px;color:#4f5a54">dear ${esc(names.toLowerCase())},</td></tr>
${fromName ? `<tr><td style="padding:10px 22px 0;text-align:center;font-family:Arial,sans-serif;font-size:14px;color:#4f5a54">${esc(fromName)} passed along your very own invitation.</td></tr>` : ''}
<tr><td style="padding:12px 22px 0;text-align:center;font-family:Georgia,serif;font-size:30px;line-height:1.2;color:#0c1f17">We’re getting married!</td></tr>
<tr><td style="padding:6px 22px 0;text-align:center;font-family:Georgia,serif;font-style:italic;font-size:21px;line-height:1.3;color:#0c1f17">${esc(cheer)}</td></tr>
<tr><td align="center" style="padding:22px 16px 0"><a href="${link}" style="display:block;text-decoration:none"><img src="${site}/email/invite-photo.jpg?v=2" width="440" alt="Click to open your invitation" style="display:block;width:100%;max-width:440px;height:auto;border:0;border-radius:12px"></a></td></tr>
<tr><td style="padding:24px 22px 0;text-align:center;font-family:Georgia,serif;font-size:22px;color:#0c1f17">${esc(when)}</td></tr>
<tr><td style="padding:12px 22px 0;text-align:center;font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#3c4540"><a href="${link}" style="color:#0c1f17;font-weight:bold">Open your invitation</a> to see the details.</td></tr>
<tr><td style="padding:4px 22px 28px;text-align:center;font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#3c4540">RSVP by ${esc(rsvpBy)}.</td></tr>
</table></td></tr></table>
<div style="padding:18px 12px 0;text-align:center;font-family:'Courier New',monospace;font-size:13px;line-height:1.6;color:#b9c0b0">with love, ${esc(String(s.couple ?? 'Sara & Michael'))}</div>
</td></tr></table></body></html>` : `<!doctype html><html><body style="margin:0;background:#efede0;padding:24px 12px;font-family:Georgia,serif">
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
      const text = isInvite ? `Dear ${names},\n\n${fromName ? `${fromName} passed along your very own invitation.\n\n` : ''}${title}\n\n${when}\n\nOpen your invitation to see the details: ${link}\n\nRSVP by ${rsvpBy}.\n\nLove, ${s.couple ?? 'Sara & Michael'}`
        : `${names},\n\n${fromName ? `${fromName} passed along your very own invitation, so you can reply yourself.\n\n` : ''}${t?.greeting ?? ''}\n\n${t?.body ?? ''}\n\n${cta}: ${link}\n\nLove, ${s.couple ?? 'Sara & Michael'}`
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: s.email_from, to: [h.email], subject: t?.subject ?? 'You’re invited!', html, text, headers: { 'X-Entity-Ref-ID': crypto.randomUUID() } }),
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
