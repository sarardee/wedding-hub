-- Wording tweaks: refreshments "until ~3:00 pm", no "toasts to follow" at dinner, semi-formal dress code.
update public.timeline_items set time_label = 'after the ceremony until ~3:00 pm' where title = 'Light refreshments';
update public.timeline_items set description = 'A relaxed dinner together.' where description = 'A relaxed dinner together, with toasts to follow.';
update public.guest_content
   set body = 'Semi-formal. It''s a church, so dress accordingly, but if you can''t moonwalk in your outfit, that''s a sign that your outfit might be too fancy 😂', updated_at = now()
 where title = 'What to wear';
-- the host schedule's refreshments entry is no longer a surprise, and ends with the guests' ~3:00 pm
update public.timeline_items set time_label = '~2:00 – 3:00 pm', title = 'Refreshments and greetings after the ceremony'
 where title = 'Refreshments and greetings after the ceremony (not on invites — a surprise)';
