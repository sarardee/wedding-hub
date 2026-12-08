# Sara & Michael · Wedding Hub

One website for guests and hosts.

- **Guests** get a personal link by email → an animated invitation card → their invite page with RSVP.
  After they reply, the rest unlocks: full schedule, addresses, song/food/entertainment requests, gifts,
  and (after the wedding) photos. Each invite only ever sees its own details.
- **Hosts** sign in at `/host` for guests & RSVPs, sending invites, seating, schedule, to-dos, open questions,
  vendors, budget, documents, guest-site content, photos, a decisions log, and who has access.

## How it's built

| Part | Where |
|---|---|
| Website (React + Vite, static) | `src/` → deployed to GitHub Pages by `.github/workflows/deploy.yml` |
| Database, logins, file storage | Supabase project `wedding-hub` (`fytxpmxcewobmcyyajko`, Canada) |
| Database setup | `supabase/migrations/*.sql` (already applied) |
| Email sending, guest photos | `supabase/functions/send-invites`, `supabase/functions/guest-photos` (deployed) |
| Claude chat → website | `CLAUDE_CHAT_INSTRUCTIONS.md` |

Guest access never uses a password: a random 16-character token in each invite link, checked by database
functions (`guest_portal`, `guest_submit_rsvp`, `guest_add_request`). All tables have row-level security;
hosts are matched by confirmed email against the `hosts` table, with owner / editor / viewer roles and
optional per-section access.

## Routes

| Path | What |
|---|---|
| `/` | Public teaser (names, date, city only) |
| `/i/<token>` | Animated invitation card |
| `/w/<token>` | Guest's invite page, RSVP and unlocked extras |
| `/host` | Planning dashboard (sign in) |
| `/card-demo`, `/card-demo/party` | Generic card used to record the email GIF |

## Local development

```bash
npm install
npm run dev
```

## One-time setup still to do

1. **Hosting:** push this repo to GitHub, then Settings → Pages → Source: GitHub Actions.
2. **Supabase → Authentication → URL Configuration:** set Site URL to the live address and add `<site>/host` to Redirect URLs.
3. **Website settings** (dashboard → Guest website → Website settings): `site_url`, and later `email_from`, `etransfer_email`.
4. **Automatic email (optional):** create a Resend account, verify your domain, then add the secret
   `RESEND_API_KEY` under Supabase → Edge Functions → Secrets. Until then use "Send them yourself" in the Send dialog.
