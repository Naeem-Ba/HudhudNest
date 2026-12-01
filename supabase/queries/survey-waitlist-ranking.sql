-- Waitlist ranking for the two research surveys. READ-ONLY (SELECT only). NOT a migration: run it by hand in the
-- Supabase SQL editor (or a trusted machine). It shows names and WhatsApp numbers, so do not paste results anywhere.
--
-- How referrals are recorded (no schema change):
--   * the referral code is the LAST 8 hex characters of a participant's submission_id;
--   * users survey:   a referred response has utm_content = 'r_<code>';
--   * offices survey: a referred response has ref         = 'r_<code>'.
-- Only people who left a number with consent are on the waitlist and get a personal link.
--
-- Order of invitations: most counted invites first, then who joined earlier.
-- A referred response counts only if it took at least 45 seconds (obvious bots are dropped), is not from the
-- referrer's own number, and each number counts once (a response without a number counts once per response).
-- The anon key can insert rows, so treat unusual counts as suspect and check them before inviting.

-- 1) Users survey ----------------------------------------------------------------------------------------------------
with members as (
  select contact_whatsapp as phone,
         min(created_at)  as joined_at,
         (array_agg(contact_name order by created_at) filter (where contact_name is not null))[1] as name,
         array_agg(right(replace(submission_id::text, '-', ''), 8)) as codes
  from survey.survey_users_responses
  where contact_consent and contact_whatsapp is not null
  group by contact_whatsapp
),
referred as (
  select substring(utm_content from '^r_([0-9a-f]{8})$') as code,
         contact_whatsapp as phone,
         coalesce(contact_whatsapp, submission_id::text) as person
  from survey.survey_users_responses
  where utm_content ~ '^r_[0-9a-f]{8}$' and coalesce(duration_sec, 0) >= 45
)
select row_number() over (order by count(distinct r.person) desc, m.joined_at) as position,
       m.name, m.phone, count(distinct r.person) as invites, m.joined_at
from members m
left join referred r on r.code = any (m.codes) and r.phone is distinct from m.phone
group by m.phone, m.name, m.joined_at
order by position;

-- 2) Offices survey --------------------------------------------------------------------------------------------------
with members as (
  select contact_whatsapp as phone,
         min(created_at)  as joined_at,
         (array_agg(office_name  order by created_at) filter (where office_name  is not null))[1] as office_name,
         (array_agg(contact_name order by created_at) filter (where contact_name is not null))[1] as name,
         array_agg(right(replace(submission_id::text, '-', ''), 8)) as codes
  from survey.survey_offices_responses
  where contact_consent and contact_whatsapp is not null
  group by contact_whatsapp
),
referred as (
  select substring(ref from '^r_([0-9a-f]{8})$') as code,
         contact_whatsapp as phone,
         coalesce(contact_whatsapp, submission_id::text) as person
  from survey.survey_offices_responses
  where ref ~ '^r_[0-9a-f]{8}$' and coalesce(duration_sec, 0) >= 45
)
select row_number() over (order by count(distinct r.person) desc, m.joined_at) as position,
       m.office_name, m.name, m.phone, count(distinct r.person) as invites, m.joined_at
from members m
left join referred r on r.code = any (m.codes) and r.phone is distinct from m.phone
group by m.phone, m.office_name, m.name, m.joined_at
order by position;
