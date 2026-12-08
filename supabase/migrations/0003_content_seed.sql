-- Group-specific guest content (e.g. a note only for group B) and the starting content,
-- taken from the "Wedding Day Schedule" and "Wedding Invite Wording" docs (Dec 3, 2026).
alter table public.guest_content add column groups text[];   -- null = every group

create or replace function public.guest_content_for(h public.households, unlocked boolean)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'section', c.section, 'title', c.title, 'body', c.body)
         order by c.sort, c.title), '[]'::jsonb)
  from public.guest_content c
  where c.published and (c.unlock = 'always' or unlocked)
    and (c.event_keys is null or c.event_keys && h.invited_events)
    and (c.groups is null or h.group_code = any(c.groups))
$$;

-- point guest_portal at the group-aware content filter
do $$
declare src text;
begin
  select pg_get_functiondef('public.guest_portal(text)'::regprocedure) into src;
  src := regexp_replace(src,
    $re$'content', \(select coalesce\(jsonb_agg.*?c\.event_keys && h\.invited_events\)\),$re$,
    $rp$'content', public.guest_content_for(h, unlocked),$rp$);
  if position('guest_content_for' in src) = 0 then raise exception 'guest_portal patch failed'; end if;
  execute src;
end $$;

insert into public.settings (key, value, description, is_public) values
 ('couple', '"Sara & Michael"', 'Names as shown on the site', true),
 ('wedding_date', '"2027-04-10"', 'Wedding date', true),
 ('city', '"Vancouver, BC"', 'City', true),
 ('rsvp_deadline', '"2027-01-10"', 'RSVP deadline', true),
 ('contact_note', '"Questions? Text or call Sara or Michael."', 'Shown at the bottom of guest pages', true),
 ('photos_open', 'false', 'Turn on after the wedding so guests can see and upload photos', true),
 ('rsvp_locked', 'false', 'Turn on to stop guests changing RSVPs', false),
 ('site_url', '""', 'Public address of the website, used in invite links', false),
 ('email_from', '""', 'Sender for invite emails, e.g. "Sara & Michael <hello@yourdomain.com>"', false),
 ('etransfer_email', '""', 'Email for Interac e-Transfer gifts', true);

insert into public.events (key, name, time_label, starts_at, venue_name, address, maps_query, address_after_rsvp, description, sort) values
 ('ceremony', 'The ceremony', '1:00 pm', '2027-04-10 13:00-07', 'Our Lady of Perpetual Help',
  E'2465 Crown Street\nVancouver, BC V6R 3V9', 'Our Lady of Perpetual Help Church, 2465 Crown Street, Vancouver, BC', false,
  'Doors open at 12:30, so come early and grab a good seat.', 1),
 ('dinner', 'Dinner', '3:30 pm', '2027-04-10 15:30-07', 'The Angus House', null, null, true,
  'Head over after the ceremony. There''ll be things to do from about 3:30 while we sneak off for photos, and dinner is served at 5:30.', 2),
 ('party', 'The party', '8:00 pm until late', '2027-04-10 20:00-07', 'The Angus House', null, null, true,
  'Come dance, snack and celebrate with us. Stay as long as your feet will let you.', 3);

-- What guests see (after RSVP), filtered by the events they're invited to
insert into public.timeline_items (start_time, time_label, title, description, location, audience, event_key, confirmed, sort) values
 ('12:30', '12:30 pm', 'Doors open', 'Find a seat at the church.', 'Our Lady of Perpetual Help', 'guests', 'ceremony', true, 1),
 ('13:00', '1:00 pm', 'The ceremony', null, 'Our Lady of Perpetual Help', 'guests', 'ceremony', true, 2),
 ('15:30', '3:30 pm', 'Drinks & games', 'Make yourself at home while we sneak off for photos.', 'The Angus House', 'guests', 'dinner', false, 3),
 ('17:30', '5:30 pm', 'Dinner', 'A relaxed dinner together, with toasts to follow.', 'The Angus House', 'guests', 'dinner', true, 4),
 ('20:00', '8:00 pm', 'The party', 'Dancing, snacks and good company. We go late!', 'The Angus House', 'guests', 'party', true, 5);

-- The full run of the day (hosts only)
insert into public.timeline_items (start_time, time_label, title, location, audience, who, confirmed, sort) values
 ('12:30', '12:30 pm', 'Guests arrive and are seated', 'Our Lady of Perpetual Help', 'hosts', 'A, B', true, 1),
 ('13:00', '1:00 pm', 'Ceremony begins (45–60 min)', 'Our Lady of Perpetual Help', 'hosts', 'A, B', true, 2),
 ('14:00', '~2:00 – 3:30 pm', 'Refreshments and greetings after the ceremony (not on invites — a surprise)', 'Our Lady of Perpetual Help', 'hosts', 'A, B', false, 3),
 ('14:30', '~2:30 pm', 'Sara and Michael leave for photos', 'Photo location TBD', 'hosts', 'Sara, Michael, photographer', false, 4),
 ('15:00', '~3:00 – 3:30 pm', 'Dinner guests make their way to the Angus House', null, 'hosts', 'A', false, 5),
 ('15:30', '~3:30 – 5:00 pm', 'Activities while waiting for the couple, hosted by Sara''s siblings', 'Angus House', 'hosts', 'A', false, 6),
 ('17:00', '~5:00 pm', 'Sara and Michael arrive', 'Angus House', 'hosts', 'Sara, Michael', false, 7),
 ('17:30', '5:30 pm', 'Dinner is served', 'Angus House', 'hosts', 'A', true, 8),
 ('18:30', '~6:30 – 8:00 pm', 'Toasts, speeches and other activities', 'Angus House', 'hosts', 'A', false, 9),
 ('20:00', '8:00 pm', 'Afterparty begins; afterparty guests arrive; light snacks and party food from here on', 'Angus House', 'hosts', 'A, B, C', true, 10),
 ('22:00', '~10:00 pm', 'Party moves down to the basement for drinks and snacks', 'Angus House basement', 'hosts', 'Anyone staying', false, 11),
 (null, '2:00 – 3:00 am', 'Last call; party ends', 'Angus House basement', 'hosts', null, false, 12);

insert into public.guest_content (section, title, body, event_keys, groups, unlock, published, sort) values
 ('dress_code', 'What to wear', 'Dressy casual. It''s a church, so dress the part, but save room to dance.', array['ceremony'], null, 'always', true, 1),
 ('dress_code', 'What to wear', 'Whatever you''ll dance in.', null, array['C'], 'always', true, 1),
 ('faq', 'Who is my invitation for?', 'Your invitation is for the people named on it. Each person can answer for themselves in the reply form.', null, null, 'always', true, 10),
 ('faq', 'When do I need to reply by?', 'Please reply by Sunday, January 10, 2027. You can change your answer any time before then.', null, null, 'always', true, 11),
 ('faq', 'What time should I arrive?', 'Doors open at 12:30 pm. Please be seated by 1:00 pm so we can start on time.', array['ceremony'], null, 'always', true, 12),
 ('faq', 'Where do I park at the church?', 'There''s street parking around the church. Give yourself a few extra minutes to find a spot.', array['ceremony'], null, 'always', true, 13),
 ('faq', 'What''s the food like?', 'Dinner is relaxed, not a plated sit-down service. If you have a food allergy or dietary need, tell us in your reply so we can plan for it.', array['dinner'], null, 'after_rsvp', true, 20),
 ('faq', 'What happens between the ceremony and dinner?', 'Head over to the Angus House from about 3:30 pm. There''ll be drinks and games while we sneak off for photos, and we''ll join you before dinner at 5:30 pm.', array['dinner'], null, 'after_rsvp', true, 21),
 ('faq', 'What happens between the ceremony and the party?', 'The ceremony ends mid-afternoon and the party starts at 8:00 pm, so you have a few hours in between. Go grab a bite, rest your feet, and come back ready to dance.', null, array['B'], 'after_rsvp', true, 22),
 ('faq', 'How late does the party go?', 'Late! There''s no set end time, so come when you can and stay as long as you like.', array['party'], null, 'after_rsvp', true, 23),
 ('gifts', 'Gifts', 'Having you there is the best gift. If you''d like to give something, we''re saving for our honeymoon: you can send an Interac e-Transfer, or bring a card on the day.', null, null, 'after_rsvp', false, 30);

insert into public.email_templates (key, label, subject, greeting, body) values
 ('A', 'Group A — ceremony, dinner & party', 'Sara & Michael are getting married! 💍', 'We''re getting married, and we want you there for all of it!',
  'Saturday, April 10, 2027 · Ceremony at 1:00 pm, then dinner and a party at the Angus House. Open your invitation to see the details and RSVP by Sunday, January 10, 2027.'),
 ('B', 'Group B — ceremony & party', 'Sara & Michael are getting married! 💍', 'We''re getting married, and we''d love for you to celebrate with us!',
  'Saturday, April 10, 2027 · Ceremony at 1:00 pm, and the party from 8:00 pm until late. Open your invitation to see the details and RSVP by Sunday, January 10, 2027.'),
 ('C', 'Group C — party only', 'You''re invited: Sara & Michael''s wedding party! 🎉', 'We just got married, and now it''s time to party!',
  'Saturday, April 10, 2027 · 8:00 pm until late at the Angus House. Open your invitation to see the details and RSVP by Sunday, January 10, 2027.'),
 ('reminder', 'RSVP reminder', 'A little reminder: RSVP for Sara & Michael''s wedding', 'Just a friendly nudge!',
  'We''d love to know if you can make it. Please reply by Sunday, January 10, 2027. It only takes a minute.');

insert into public.questions (title, details, category, status) values
 ('Full Mass or ceremony only?', 'A Nuptial Mass runs about an hour; a ceremony without Mass is closer to 30–45 minutes. Confirm with the priest.', 'Ceremony', 'open'),
 ('Church refreshments', 'Ask the parish whether the hall or grounds can be used until about 3:30 pm, and decide what to serve.', 'Ceremony', 'open'),
 ('Activities at the Angus House (3:30–5:30)', 'Sara''s siblings (Gabriel, Max, Simi, Angel, Jonathan) will host until Sara and Michael arrive; they''ll need to leave the church a little early to get there first.', 'Reception', 'open'),
 ('Ceremony-only guests'' gap', 'Group B leaves the church around 3:30 pm and returns at 8:00 pm (about 4½ hours). A note is on their page; adjust it if needed.', 'Guests', 'open'),
 ('Photos', 'Where, how long, and whether Sara and Michael stay for part of the church refreshments first.', 'Photos', 'open'),
 ('Getting there', 'Travel time from the church to the Angus House, and parking or a shuttle.', 'Logistics', 'open'),
 ('Moving to the basement', 'A set time (e.g. 10:00 pm) or whenever it happens naturally.', 'Reception', 'open'),
 ('Angus House late night', 'Confirm the booking, bar service and noise allowance run until 2–3 am.', 'Reception', 'open'),
 ('Angus House address', 'Add it under Schedule → Events once the booking is confirmed. Guests see it after they RSVP.', 'Reception', 'open'),
 ('E-transfer email for gifts', 'Which email should guests send Interac e-Transfers to? Then publish the Gifts note under Guest content.', 'Gifts', 'open');

insert into public.tasks (title, details, status, priority, category, due_date) values
 ('Add emails for every invite', 'Guests → open each household and add an email (or phone).', 'todo', 'high', 'Invites', '2026-12-12'),
 ('Send invitations', 'Guests → Send invites. Target: no later than December 13.', 'todo', 'high', 'Invites', '2026-12-13'),
 ('Merge families into shared invites', 'Each guest list row is its own invite for now (e.g. the Angcos are three). Move people into one household where a family should share one invite.', 'todo', 'normal', 'Invites', '2026-12-12'),
 ('Buy a domain for the website', 'About $15/year. Needed for invite emails to land in inboxes.', 'todo', 'normal', 'Website', '2026-12-11'),
 ('Confirm Angus House booking', 'Then add the address to the Dinner and Party events.', 'todo', 'high', 'Reception', null),
 ('RSVP deadline', 'Chase anyone who hasn''t replied.', 'todo', 'normal', 'Invites', '2027-01-10');

insert into public.vendors (name, category, status, notes) values
 ('Our Lady of Perpetual Help', 'Ceremony venue', 'booked', '2465 Crown Street, Vancouver, BC V6R 3V9. Ceremony 1:00 pm.'),
 ('The Angus House', 'Reception venue', 'contacted', 'Booking to confirm, including bar service and noise allowance until 2–3 am.');

insert into public.decisions (title, detail, category, source, decided_on) values
 ('Wedding date', 'Saturday, April 10, 2027, ceremony at 1:00 pm', 'Basics', 'chat', '2026-12-03'),
 ('Three guest groups', 'A = ceremony + dinner + party, B = ceremony + party, C = party only', 'Guests', 'chat', '2026-12-08'),
 ('RSVP deadline', 'Sunday, January 10, 2027 (90 days before)', 'Invites', 'chat', '2026-12-03'),
 ('Dress code', 'Dressy casual, church-appropriate but relaxed', 'Guests', 'chat', '2026-12-03'),
 ('Dinner style', 'Not plated; RSVP asks only about allergies', 'Food', 'chat', '2026-12-03'),
 ('Church refreshments are a surprise', 'Not mentioned on invites', 'Ceremony', 'chat', '2026-12-03'),
 ('Gifts', 'E-transfer or cash; no registry', 'Gifts', 'chat', '2026-12-08');

insert into public.hosts (email, display_name, role) values ('<owner email>', 'Sara', 'owner');  -- real email set directly in the database
