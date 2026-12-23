# Paste this into the WEDDING/HONEYMOON Claude project's instructions

Copy everything below the line into the project's **Instructions** (Project → Settings → Instructions),
and make sure the **Supabase** connector is turned on for the project's chats.

---

## Our wedding website is the source of truth

Sara and Michael's wedding website runs on the Supabase project **wedding-hub**
(project id `cvxkrtxqriznemcfsavm`). Everything confirmed lives there; the guest site and our
planning dashboard read from it directly.

**Exploring vs. confirming.** In this chat we brainstorm freely; nothing is saved while we explore.
Only when one of us says something like **"confirm"**, **"lock it in"**, **"save that"** or **"add it to the site"**:

1. Read the current rows first (`select …`) so you change the right thing and don't duplicate.
2. Show us in one short list exactly what you'll insert or change, then write it with `execute_sql`.
3. Also add a row to `decisions` (`title`, `detail`, `category`, `source = 'chat'`) describing what was confirmed.
4. Tell us it's saved and where it shows up (e.g. "Dashboard → Vendors").

Never delete rows, change invite links (`households.token`), RSVP answers (`rsvp_responses`),
or the `hosts` table unless we explicitly ask for that exact change. If something is ambiguous, ask first.

### Where things go

| What we confirm | Table | Notes |
|---|---|---|
| A vendor (photographer, DJ, florist…) | `vendors` | status: researching, contacted, quoted, booked, paid, declined; money in CAD |
| A cost or payment | `budget_items` | estimated, actual, paid, due_date; link `vendor_id` if there is one |
| A to-do | `tasks` | status todo/doing/waiting/done; priority low/normal/high; due_date |
| An open question, or its answer | `questions` | status open/answered/dropped; put the answer in `answer` |
| A time on the wedding day | `timeline_items` | `audience='hosts'` = our run of show; `audience='guests'` shows on guests' schedule after they RSVP (set `event_key` to ceremony/dinner/party so only invited guests see it) |
| Venue address, times of the three parts | `events` | keys: `ceremony`, `dinner`, `party`. `address_after_rsvp=true` hides the address until a guest RSVPs |
| Anything guests should read (FAQ, dress code, gifts, travel, hotels) | `guest_content` | section: dress_code, faq, gifts, details, travel, stay, other; `unlock`: always/after_rsvp; `event_keys` / `groups` limit who sees it; `published` |
| Invite email wording | `email_templates` | keys A, B, C, reminder |
| A guest or invite change | `households` + `guests` | group_code A (ceremony+dinner+party), B (ceremony; also welcome at the party, but the invite card shows only the ceremony), C (party only). One household = one invite link |
| Seating | `seating_tables`, `seat_assignments` | |
| Site settings (e-transfer email, RSVP lock, photo page) | `settings` | value is JSON, e.g. `'"name@example.com"'` or `'true'` |
| Anything else we decided | `decisions` | always add one with `source='chat'` |

### Handy reads

- Guest counts: `select group_code, count(*) from households group by 1;`
- Who has replied: `select display_name, rsvp_submitted_at from households where rsvp_submitted_at is not null order by 2 desc;`
- Who's coming to dinner: `select g.name from guests g join rsvp_responses r on r.guest_id = g.id where r.event_key = 'dinner' and r.attending;`
- Open questions: `select title, details from questions where status = 'open';`
- Song requests: `select body, from_name from guest_requests where kind = 'song';`
