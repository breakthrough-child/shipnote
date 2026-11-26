-- 0005: correct which variant is marked as published, and let a past post be dismissed.
--
-- Why: the first version of 0004 decided which variant an old post was from the old `selected` field. That field only
-- recorded which tab was highlighted when the draft was last saved, so for some projects the wrong variant was marked
-- published and the one actually posted showed as a draft. Safe to run more than once, and safe to run whether or not the
-- data was already corrected in the app.

-- Lets the person say "none of these" to the question "which version did you publish?" for a past post.
alter table public.projects add column if not exists past_post_dismissed_at timestamptz;
comment on column public.projects.past_post_dismissed_at is 'The person said a past post found for this project is not one of the generated versions; stop asking.';

-- 1. Undo every guess made by the old backfill. Those rows are marked published, were never sent by Shipnote (no attempts,
--    no post id from LinkedIn) and carry a link. Rows Shipnote sent, rows matched by content and rows the person marked
--    with a link all have a post id (post_urn), so they are left alone.
update public.linkedin_posts
   set status = 'draft', post_url = null, post_urn = null, published_at = null, updated_at = now()
 where status = 'published' and attempts = 0 and post_urn is null and post_url is not null;

-- 2. The two projects below were checked against the text of the posts as they appear on LinkedIn (their public pages):
--      shipnote    -> the posted text is the STORY version (identical for its first 1159 characters; LinkedIn added the
--                     hashtags and shortened the link).  It was wrongly shown as "technical".
--      sample-app  -> the posted text is exactly the TECHNICAL version.
--    The publish time is the one LinkedIn embedded in the post id (the id shifted right by 22 bits is milliseconds since
--    1970), not the time the draft was last saved.
--    Only draft rows are changed, so re-running this does nothing.
update public.linkedin_posts
   set status = 'published', post_url = 'https://www.linkedin.com/feed/update/urn:li:ugcPost:7530944586077306881/',
       post_urn = 'urn:li:ugcPost:7530944586077306881', published_at = '2026-11-24T10:45:07.505Z', updated_at = now()
 where project_id = '4c89b6ef-3d12-450e-8a6e-eeb014fd187b' and style = 'story' and status = 'draft';

update public.linkedin_posts
   set status = 'published', post_url = 'https://www.linkedin.com/feed/update/urn:li:ugcPost:7530683626582130688/',
       post_urn = 'urn:li:ugcPost:7530683626582130688', published_at = '2026-11-23T17:28:09.913Z', updated_at = now()
 where project_id = '35c9ea6d-77e9-4e5b-a562-5fbe3d07c96d' and style = 'technical' and status = 'draft';

-- Any other project that was posted by an older version of Shipnote is resolved by the app the next time it is opened:
-- it compares the text of the post with each variant by content, and asks which version it was when it is not sure.
