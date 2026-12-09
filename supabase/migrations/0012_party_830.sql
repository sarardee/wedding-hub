-- The party now starts at 8:30 pm (toasts and activities run until then).
update public.events set time_label = '8:30 pm until late', starts_at = '2027-04-10 20:30-07' where key = 'party';
update public.timeline_items set time_label = '8:30 pm', start_time = '20:30' where start_time = '20:00' and time_label = '8:00 pm';
update public.timeline_items set time_label = '~6:30 – 8:30 pm' where time_label = '~6:30 – 8:00 pm';
update public.email_templates set body = replace(body, '8:00 pm', '8:30 pm'), updated_at = now() where key in ('B', 'C');
update public.guest_content set body = replace(body, 'party starts at 8:00 pm', 'party starts at 8:30 pm'), updated_at = now()
 where title = 'What happens between the ceremony and the party?';
