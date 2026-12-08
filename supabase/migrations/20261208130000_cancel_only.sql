-- Cancel only, and cancelled games stay in history.
--
-- Deleting a game removes its history, and whether that should touch
-- rankings is not decided yet, so the app only cancels for now:
--   * cancel_game_post works on a game nobody else is in at any time (even
--     after its start), as long as it has no result. With other players the
--     old rules stay: until 4 hours before the start.
--   * cancellation_record.had_players records whether anyone else held a
--     place or an invitation. A late cancellation only counts against the
--     host's reliability when someone did.
--   * get_game_details.hostActions: canCancel follows the rules above,
--     hasPlayers is new, canDelete is always false.
--   * get_my_game_history lists cancelled games too (from when they were
--     cancelled), with cancelledAt, and canRecordResult needs another
--     accepted player and a game that went ahead.
--   * get_game_details.canRecordResult also needs another accepted player.
-- delete_game_post itself is left in place (unused by the app).

alter table public.cancellation_record add column had_players boolean;

comment on column public.cancellation_record.had_players is
  'Whether anyone besides the organiser held a place or an invitation when the game was cancelled. '
  'False: an empty game, which does not count as a late cancellation. Null for older rows (counted).';

-- Someone besides the organiser has a place or an invitation.
create or replace function private.game_has_committed_players(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.game_participant x
    join public.game_post gp on gp.post_id = x.post_id
    where x.post_id = p_post_id
      and x.player_id is distinct from gp.organiser_id
      and x.status in ('accepted', 'invited', 'no_show')
  );
$$;

revoke all on function private.game_has_committed_players(uuid) from public;

CREATE OR REPLACE FUNCTION public.cancel_game_post(p_post_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_post public.game_post;
  v_admin boolean := (select private.is_admin());
  v_players boolean;
begin
  if not (select private.is_registered()) then
    raise exception 'Complete registration first.' using errcode = '42501';
  end if;

  select * into v_post from public.game_post where post_id = p_post_id for update;

  if v_post.post_id is null or v_post.deleted_at is not null
     or not (v_admin or (select private.can_manage_post(p_post_id)))
  then
    raise exception 'Game not found, or you do not organise it.' using errcode = '42501';
  end if;

  if v_post.status = 'cancelled' then
    raise exception 'This game is already cancelled.' using errcode = '23505';
  end if;

  if exists (select 1 from public.match m
             join public.match_result r on r.match_id = m.match_id
             where m.post_id = p_post_id) then
    raise exception 'This game has a result, so it cannot be cancelled.' using errcode = '23514';
  end if;

  v_players := private.game_has_committed_players(p_post_id);

  -- Nobody else in the game: cancel any time. Otherwise the old rules.
  if v_players then
    if v_post.status = 'completed' or v_post.proposed_time <= now() then
      raise exception 'This game has already started or finished, so it cannot be cancelled. Mark no-shows instead.'
        using errcode = '23514';
    end if;

    if not v_admin and v_post.proposed_time < now() + interval '4 hours' then
      raise exception 'Games cannot be cancelled within 4 hours of the start time. Mark no-shows afterwards instead.'
        using errcode = '23514';
    end if;
  end if;

  perform set_config('bsc.game_post_action', 'cancel', true);
  update public.game_post set status = 'cancelled' where post_id = p_post_id;
  perform set_config('bsc.game_post_action', '', true);

  insert into public.cancellation_record (post_id, reason, had_players)
  values (p_post_id, nullif(trim(p_reason), ''), v_players)
  on conflict (post_id) do update
    set reason = excluded.reason, had_players = excluded.had_players, cancelled_at = now();

  perform private.notify_game_players(
    p_post_id, 'game_cancelled',
    private.describe_game(p_post_id) || ' was cancelled by the organiser.'
  );

  -- The organiser's reason, if any, goes on the notices just sent.
  if nullif(trim(p_reason), '') is not null then
    update public.notification
    set detail = left('Reason: ' || trim(p_reason), 300)
    where post_id = p_post_id
      and type = 'game_cancelled'
      and created_at >= now() - interval '1 minute';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_game_details(p_post_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_post public.game_post;
  v_host jsonb;
begin
  select * into v_post from public.game_post where post_id = p_post_id;

  if v_post.post_id is null
     or not (select private.is_registered())
     or (v_post.deleted_at is not null and not (select private.is_admin()))
     -- BL-027: a game organised or joined by someone who blocked the caller
     -- does not exist for them.
     or private.game_hidden_from_me(p_post_id)
     -- Full and invite-only games are private to the people in them.
     or not private.can_see_game(p_post_id)
  then
    return null;
  end if;

  if v_post.organiser_id is not null then
    select jsonb_build_object(
             'id', p.player_id, 'name', p.username,
             'initials', private.initials(p.username), 'isGroup', false,
             'profileImageUrl', private.avatar_url(p.player_id),
             'isDeleted', p.deleted_at is not null,
             'isBlocked', p.player_id = any ((select private.blocked_by_me_ids())::uuid[])
           ) || (
             select jsonb_build_object(
               'rating', s -> 'rating', 'verifiedMatches', s -> 'matches',
               'reliability', s -> 'reliability')
             from (select private.player_stats(p.player_id) as s) x
           )
      into v_host
    from public.player p where p.player_id = v_post.organiser_id;
  else
    select jsonb_build_object(
             'id', c.group_id, 'name', c.name, 'initials', private.initials(c.name),
             'isGroup', true, 'isActive', c.is_active, 'isVerified', c.is_verified)
      into v_host
    from public.groups c where c.group_id = v_post.organiser_group_id;
  end if;

  return private.game_card(p_post_id) || jsonb_build_object(
    'duration', v_post.duration_minutes || ' mins',
    'durationMinutes', v_post.duration_minutes,
    'location', coalesce((select v.name from public.venue v where v.venue_id = v_post.venue_id),
                         v_post.venue_name, v_post.suburb),
    'locationDetail', v_post.suburb,
    'address', coalesce((select v.address from public.venue v where v.venue_id = v_post.venue_id),
                        v_post.venue_address),
    -- True when the venue was typed in rather than chosen from the list.
    'isUnlistedVenue', v_post.venue_id is null and v_post.venue_name is not null,
    'venueId', v_post.venue_id,
    'notes', v_post.notes,
    'abilityLevel', v_post.ability_level,
    'host', v_host,
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.player_id, 'name', p.username,
               'initials', private.initials(p.username),
               'profileImageUrl', private.avatar_url(p.player_id),
               'host', p.player_id is not distinct from v_post.organiser_id,
               'isDeleted', p.deleted_at is not null,
               'isBlocked', p.player_id = any ((select private.blocked_by_me_ids())::uuid[]),
               -- Marked absent by the host (BL-054). Only the host sees these players.
               'noShow', x.status = 'no_show',
               -- Invited and not answered yet: holds a place.
               'invited', x.status = 'invited')
             order by (p.player_id is not distinct from v_post.organiser_id) desc,
                      (x.status = 'invited'), x.responded_at, x.requested_at)
      from public.game_participant x
      join public.player p on p.player_id = x.player_id
      where x.post_id = p_post_id
        and (x.status in ('accepted', 'invited')
             or (x.status = 'no_show' and (select private.can_manage_post(p_post_id))))
        -- BL-027: someone who blocked the caller is left off the list.
        and not x.player_id = any ((select private.blocked_me_ids())::uuid[])
    ), '[]'::jsonb),
    'canManage', (select private.can_manage_post(p_post_id)),
    -- For a cancelled game: when, and the organiser's reason (if given).
    'cancellation', (
      select jsonb_build_object('cancelledAt', cr.cancelled_at, 'reason', cr.reason)
      from public.cancellation_record cr
      where cr.post_id = p_post_id and v_post.status = 'cancelled'
    ),
    -- What the host can do on this page right now, with the times the rules
    -- change. Null for everyone else.
    'hostActions', case when (select private.can_manage_post(p_post_id)) then jsonb_build_object(
      -- Cancel is the only way to take a game down (it stays in history).
      -- With other players: until 4 hours before the start. Without: any
      -- time, as long as it has no result.
      'canCancel', v_post.deleted_at is null and v_post.status <> 'cancelled'
                   and not exists (select 1 from public.match m
                                   join public.match_result r on r.match_id = m.match_id
                                   where m.post_id = p_post_id)
                   and (case when private.game_has_committed_players(p_post_id)
                             then v_post.status in ('open', 'full')
                                  and v_post.proposed_time > now() + interval '4 hours'
                             else true end),
      -- Someone else has a place or an invitation: they are told, and a
      -- cancellation inside 24 hours counts against the host.
      'hasPlayers', private.game_has_committed_players(p_post_id),
      'cancelClosesAt', case when private.game_has_committed_players(p_post_id)
                             then v_post.proposed_time - interval '4 hours' end,
      'cancelIsLateFrom', case when private.game_has_committed_players(p_post_id)
                               then v_post.proposed_time - interval '24 hours' end,
      -- Deleting is off for now: a game's history (and anything ranked from
      -- it) stays. Kept in the payload so older screens do not break.
      'canDelete', false,
      'canMarkNoShows', v_post.deleted_at is null and v_post.status <> 'cancelled'
                        and now() >= v_post.proposed_time
                        and now() <= v_post.proposed_time + make_interval(mins => v_post.duration_minutes)
                                     + interval '48 hours',
      'noShowsOpenAt', v_post.proposed_time,
      'noShowsCloseAt', v_post.proposed_time + make_interval(mins => v_post.duration_minutes)
                        + interval '48 hours'
    ) end,
    -- For an invitation: who was invited, their answer and the organiser's
    -- message. Null for ordinary games.
    'invite', (
      select jsonb_build_object(
        'playerId', ip.player_id,
        'name', ip.username,
        'initials', private.initials(ip.username),
        'status', x.status,
        'message', msg.message)
      from public.player ip
      left join public.game_participant x
        on x.post_id = p_post_id and x.player_id = ip.player_id
      left join public.game_request_message msg
        on msg.post_id = p_post_id and msg.player_id = ip.player_id
      where ip.player_id = v_post.invited_player_id
    ),
    -- The matches of this game that the caller played in, with their results.
    'matches', private.game_matches(p_post_id),
    -- True for an accepted player once the game has started: they can record
    -- a result against another accepted player.
    'canRecordResult', v_post.deleted_at is null and v_post.status <> 'cancelled'
                       and v_post.proposed_time <= now()
                       and exists (select 1 from public.game_participant x
                                   where x.post_id = p_post_id and x.status = 'accepted'
                                     and x.player_id = (select auth.uid()))
                       -- and someone to have played against
                       and exists (select 1 from public.game_participant x
                                   where x.post_id = p_post_id and x.status = 'accepted'
                                     and x.player_id <> (select auth.uid()))
  );
end;
$function$;

-- New argument (p_include_cancelled), so the old signature goes.
drop function public.get_my_game_history(timestamptz, timestamptz, text, integer, integer);

create or replace function public.get_my_game_history(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_format text default null,
  p_limit integer default 100,
  p_offset integer default 0,
  p_include_cancelled boolean default true
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_from timestamptz := coalesce(p_from, now() - interval '30 days');
  v_to timestamptz := least(coalesce(p_to, now()), now());
  v_format text := nullif(lower(trim(p_format)), '');
begin
  if not (select private.is_registered()) then
    return '[]'::jsonb;
  end if;
  if v_format is not null and v_format not in ('singles', 'doubles') then
    raise exception 'format is singles or doubles.' using errcode = '22023';
  end if;

  return coalesce((
    select jsonb_agg(
             private.game_card(g.post_id)
             || jsonb_build_object(
                  'myRole', g.role,
                  -- The caller's matches in this game, with any result.
                  'matches', private.game_matches(g.post_id),
                  -- An accepted player can record a result once it started,
                  -- if the game went ahead and someone else played.
                  'canRecordResult', g.accepted and g.status <> 'cancelled'
                                     and g.others,
                  'cancelledAt', g.cancelled_at)
             order by g.listed_at desc, g.post_id)
    from (
      -- A cancelled game sits in history from when it was cancelled (it may
      -- have been due later); any other game from its start.
      select gp.post_id, gp.status, cr.cancelled_at,
             case when gp.status = 'cancelled'
                  then least(gp.proposed_time, coalesce(cr.cancelled_at, gp.proposed_time))
                  else gp.proposed_time end as listed_at,
             case when gp.organiser_id = v_me
                    or exists (select 1 from public.group_member gm
                               where gm.group_id = gp.organiser_group_id and gm.player_id = v_me
                                 and gm.role = 'admin' and gm.status = 'approved')
                  then 'host' else 'player' end as role,
             exists (select 1 from public.game_participant x
                     where x.post_id = gp.post_id and x.player_id = v_me
                       and x.status = 'accepted') as accepted,
             exists (select 1 from public.game_participant x
                     where x.post_id = gp.post_id and x.player_id <> v_me
                       and x.status = 'accepted') as others
      from public.game_post gp
      left join public.cancellation_record cr on cr.post_id = gp.post_id
      where gp.deleted_at is null
        and (coalesce(p_include_cancelled, true) or gp.status <> 'cancelled')
        and (case when gp.status = 'cancelled'
                  then least(gp.proposed_time, coalesce(cr.cancelled_at, gp.proposed_time))
                  else gp.proposed_time end) between v_from and v_to
        and (
          v_format is null
          or gp.format = v_format
          -- The screens offer singles and doubles; mixed doubles is doubles.
          or (v_format = 'doubles' and gp.format = 'mixed_doubles')
        )
        and (
          gp.organiser_id = v_me
          or exists (select 1 from public.group_member gm
                     where gm.group_id = gp.organiser_group_id and gm.player_id = v_me
                       and gm.role = 'admin' and gm.status = 'approved')
          or exists (select 1 from public.game_participant x
                     where x.post_id = gp.post_id and x.player_id = v_me
                       and x.status in ('accepted', 'no_show'))
        )
      order by listed_at desc, gp.post_id
      limit least(greatest(coalesce(p_limit, 100), 1), 200)
      offset greatest(coalesce(p_offset, 0), 0)
    ) g
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.get_my_game_history(timestamptz, timestamptz, text, integer, integer, boolean) from public, anon;
grant execute on function public.get_my_game_history(timestamptz, timestamptz, text, integer, integer, boolean) to authenticated;

comment on function public.get_my_game_history(timestamptz, timestamptz, text, integer, integer, boolean) is
  'Game history: supabase.rpc(''get_my_game_history'', { p_from, p_to, p_format, p_limit, p_offset, p_include_cancelled }). Games the caller hosted or played in, latest first, between p_from (default 30 days ago) and p_to (default now): played games by their start, cancelled games by when they were cancelled (deleted games left out). p_format: singles | doubles (doubles includes mixed). Each is a game card plus myRole, matches (the caller''s matches with their results, as in get_game_details), canRecordResult and cancelledAt. p_include_cancelled false leaves cancelled games out (the Home Last game). Up to 200 a page.';

create or replace function private.reliability(p_player_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with counts as (
    select
      (select count(*) from public.game_participant x
       join public.game_post gp on gp.post_id = x.post_id
       where x.player_id = p_player_id and x.status = 'accepted'
         and gp.deleted_at is null and gp.status <> 'cancelled'
         and gp.proposed_time + make_interval(mins => gp.duration_minutes) < now()
      ) as attended,
      (select count(*) from public.game_participant x
       where x.player_id = p_player_id and x.status = 'no_show'
      ) as no_shows,
      (select count(*) from public.game_participant x
       where x.player_id = p_player_id and x.late_withdrawal
      ) as late_withdrawals,
      (select count(*) from public.cancellation_record cr
       join public.game_post gp on gp.post_id = cr.post_id
       where gp.organiser_id = p_player_id
         and cr.updated_by = p_player_id
         and cr.cancelled_at > gp.proposed_time - interval '24 hours'
         -- Cancelling a game nobody else had joined lets nobody down.
         and coalesce(cr.had_players, true)
      ) as late_cancellations
  )
  select jsonb_build_object(
    'score', round(100.0 * (attended + 2)
                   / (attended + 2 + no_shows + 0.5 * (late_withdrawals + late_cancellations)))::int,
    'attended', attended,
    'noShows', no_shows,
    'lateWithdrawals', late_withdrawals,
    'lateCancellations', late_cancellations
  )
  from counts;
$$;
