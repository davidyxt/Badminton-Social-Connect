-- Deleting a game nobody else has joined: no time limit.
--
-- delete_game_post refused within 4 hours of the start and once the start had
-- passed. Those limits protect other players, but a game with nobody else in
-- it (no request, invitation or accepted player) affects no one, so its host
-- may now delete it at any time. Games with other players are still cancelled
-- instead (cancel_game_post keeps its 4-hour rule), and a game with a
-- recorded result still needs an admin. get_game_details' hostActions.canDelete
-- follows the same rule.

CREATE OR REPLACE FUNCTION public.delete_game_post(p_post_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_post public.game_post;
begin
  if not (select private.is_registered()) then
    raise exception 'Complete registration first.' using errcode = '42501';
  end if;

  select * into v_post from public.game_post where post_id = p_post_id for update;

  if v_post.post_id is null or v_post.deleted_at is not null
     or not (select private.can_manage_post(p_post_id))
  then
    raise exception 'Game not found, or you do not organise it.' using errcode = '42501';
  end if;

  -- Once anyone has asked to join, been invited or been accepted, the game
  -- is theirs too: the host cancels it instead (they are told).
  if (select private.game_has_other_players(p_post_id)) then
    raise exception 'Players have asked to join this game, so it can''t be deleted. Cancel it instead.'
      using errcode = '23514';
  end if;

  -- Nobody else is in it, so there is no time limit. Only a recorded result
  -- (kept for rankings) stops a delete; without other players there can be
  -- none, so this is a safety net.
  if exists (
    select 1 from public.match m
    join public.match_result r on r.match_id = m.match_id
    where m.post_id = p_post_id
  ) then
    raise exception 'This game has a recorded result, so only an admin can delete it.'
      using errcode = '42501';
  end if;

  perform set_config('bsc.game_post_action', 'delete', true);
  update public.game_post
  set deleted_at = now(), deleted_by = (select auth.uid())
  where post_id = p_post_id;
  perform set_config('bsc.game_post_action', '', true);

  if v_post.status <> 'cancelled' then
    perform private.notify_game_players(
      p_post_id, 'game_removed',
      private.describe_game(p_post_id) || ' was removed by the organiser.'
    );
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
    -- What the host can do on this page right now, with the times the rules
    -- change. Null for everyone else.
    'hostActions', case when (select private.can_manage_post(p_post_id)) then jsonb_build_object(
      'canCancel', v_post.deleted_at is null and v_post.status in ('open', 'full')
                   and v_post.proposed_time > now() + interval '4 hours',
      'cancelClosesAt', v_post.proposed_time - interval '4 hours',
      'cancelIsLateFrom', v_post.proposed_time - interval '24 hours',
      -- Any time while nobody else is in the game (and it has no result).
      'canDelete', v_post.deleted_at is null
                   and not private.game_has_other_players(p_post_id)
                   and not exists (select 1 from public.match m
                                   join public.match_result r on r.match_id = m.match_id
                                   where m.post_id = p_post_id),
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
  );
end;
$function$;
