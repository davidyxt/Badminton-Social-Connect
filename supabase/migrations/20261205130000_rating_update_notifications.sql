-- Tell players when the nightly run changes their singles rating.
--
-- Ratings only change in the overnight batch (run_rating_batch), so until now
-- a player only saw a new rating by opening the app. The batch now takes a
-- snapshot of every rounded rating before it starts and, once it has
-- finished, sends one 'rating_update' notification to each player whose
-- rounded rating changed:
--
--   "Your singles rating went up 12 points to 1705."
--   "Your singles rating went down 13 points to 1680."
--   "You have your first singles rating: 1236."
--
-- The detail line says how many newly rated matches it came from, or that
-- ratings were recalculated (when a removed result forced a full replay).
-- One notification per player per run, however many matches were rated.
-- Players who opted out of email still get the in-app notification only
-- (email_notification checks player_profile.email_notifications).

alter table public.notification drop constraint notification_type_check;
alter table public.notification add constraint notification_type_check
  check (type = any (array[
    'match_reminder', 'match_invite', 'result_submitted', 'dispute_update',
    'league_update', 'system', 'game_cancelled', 'game_removed',
    'join_request', 'request_accepted', 'request_declined', 'request_withdrawn',
    'no_show', 'invite_accepted', 'invite_declined', 'result_confirmed',
    'result_expired', 'rating_update']));

-- p_before: { player_id: rounded rating } before the run.
-- p_rated:  result ids that already had rating history before the run.
create or replace function private.notify_rating_changes(p_before jsonb, p_rated uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_sent integer := 0;
  v_message text;
  v_detail text;
begin
  for r in
    select rk.player_id,
           (p_before ->> rk.player_id::text)::integer as before,
           round(rk.ranking_points)::integer as after,
           (select count(distinct h.result_id)
            from public.rating_history h
            where h.player_id = rk.player_id
              and not (h.result_id = any (coalesce(p_rated, '{}'::uuid[])))) as new_matches
    from public.ranking rk
    join public.player p on p.player_id = rk.player_id and p.deleted_at is null
    where rk.format = 'singles'
      and (p_before ->> rk.player_id::text) is distinct from round(rk.ranking_points)::integer::text
  loop
    if r.before is null then
      v_message := 'You have your first singles rating: ' || r.after || '.';
    elsif r.after > r.before then
      v_message := 'Your singles rating went up ' || (r.after - r.before) || ' points to ' || r.after || '.';
    else
      v_message := 'Your singles rating went down ' || (r.before - r.after) || ' points to ' || r.after || '.';
    end if;

    v_detail := case
      when r.new_matches = 1 then 'From 1 newly confirmed match. Tap to see your rankings.'
      when r.new_matches > 1 then 'From ' || r.new_matches || ' newly confirmed matches. Tap to see your rankings.'
      else 'Ratings were recalculated after a result was removed.'
    end;

    perform private.dispatch_notification(r.player_id, 'rating_update', v_message, v_detail, null, null);
    v_sent := v_sent + 1;
  end loop;

  return v_sent;
end;
$$;

revoke all on function private.notify_rating_changes(jsonb, uuid[]) from public;

comment on function private.notify_rating_changes(jsonb, uuid[]) is
  'Called by run_rating_batch after rating: one rating_update notification per player whose rounded singles rating changed since the snapshot.';

-- The nightly batch, as before, with the snapshot and the notifications.
create or replace procedure private.run_rating_batch(in p_chunk integer default 100)
language plpgsql
as $procedure$
declare
  v_rated integer;
  v_before jsonb;
  v_rated_ids uuid[];
begin
  -- One run at a time.
  if not pg_try_advisory_lock(hashtextextended('rating_batch', 0)) then
    raise notice 'A rating run is already in progress.';
    return;
  end if;

  -- What players see before this run, to tell them what changed after it.
  select coalesce(jsonb_object_agg(rk.player_id, round(rk.ranking_points)::integer), '{}'::jsonb)
    into v_before
  from public.ranking rk
  where rk.format = 'singles';
  select coalesce(array_agg(distinct h.result_id), '{}'::uuid[])
    into v_rated_ids
  from public.rating_history h;

  if (select b.needs_rebuild from private.rating_batch b) then
    perform private.reset_ratings();
    commit;
  end if;

  loop
    v_rated := private.rate_new_results(p_chunk);
    commit;
    exit when v_rated < p_chunk;
  end loop;

  perform private.notify_rating_changes(v_before, v_rated_ids);
  commit;

  perform pg_advisory_unlock(hashtextextended('rating_batch', 0));
end;
$procedure$;
