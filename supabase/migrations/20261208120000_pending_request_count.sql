-- Game cards tell the host how many join requests are waiting, so My Games
-- and Game Details can say "Review 3 Requests" instead of a bare
-- "Manage Players". Null for everyone else: other players never see the count.
-- Otherwise the same as 20261205140000_unlisted_venues.sql.

CREATE OR REPLACE FUNCTION private.game_card(p_post_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'id', gp.post_id,
    'title', coalesce(gp.title, 'Badminton game'),
    'format', private.label(gp.format),
    'style', private.label(gp.style),
    'rank', case when gp.ability_level = 'any' then 'Any Rank' else private.label(gp.ability_level) end,
    'startsAt', gp.proposed_time,
    'endsAt', gp.proposed_time + make_interval(mins => gp.duration_minutes),
    'date', to_char(gp.proposed_time at time zone 'Australia/Melbourne', 'Dy, FMDD Mon'),
    'time', to_char(gp.proposed_time at time zone 'Australia/Melbourne', 'FMHH12:MI AM')
            || ' ' || chr(8211) || ' '
            || to_char((gp.proposed_time + make_interval(mins => gp.duration_minutes))
                       at time zone 'Australia/Melbourne', 'FMHH12:MI AM'),
    'location', coalesce(coalesce(v.name, gp.venue_name) || ', ' || gp.suburb, gp.suburb),
    -- The venue's name alone: a listed venue, or the name typed for an
    -- unlisted one (null if neither), and the length.
    'venue', coalesce(v.name, gp.venue_name),
    'duration', gp.duration_minutes || ' mins',
    'durationMinutes', gp.duration_minutes,
    'suburb', gp.suburb,
    -- Opens the venue in Google Maps: the listed venue's pin, or a search for
    -- the typed name and address of an unlisted one.
    'mapsUrl', coalesce(v.maps_url, private.maps_search_url(gp.venue_name, gp.venue_address)),
    'playerCount', (
      select count(*) from public.game_participant x
      where x.post_id = gp.post_id and x.status = 'accepted'
    ),
    'maxPlayers', gp.player_limit,
    -- Invited players who have not answered: each holds a place.
    'invitedCount', (
      select count(*) from public.game_participant x
      where x.post_id = gp.post_id and x.status = 'invited'
    ),
    -- Join requests waiting for an answer: only for whoever runs the game
    -- (the organiser, or an admin of the organising group).
    'pendingRequests', case
      when gp.organiser_id = (select auth.uid())
        or (gp.organiser_group_id is not null
            and (select private.can_post_for_group(gp.organiser_group_id)))
      then (
        select count(*) from public.game_participant x
        where x.post_id = gp.post_id and x.status = 'requested'
      )
    end,
    -- public (in Find Games, anyone can request) or invite_only.
    'visibility', gp.visibility,
    -- An invitation to one player (Request Game).
    'isInvite', gp.invited_player_id is not null,
    'status', gp.status,
    'imageUrl', null,
    -- Who runs the game: a player, or a group. Called host everywhere.
    'host', case
      when gp.organiser_group_id is not null then jsonb_build_object(
        'id', c.group_id, 'name', c.name, 'initials', private.initials(c.name),
        'isGroup', true, 'isActive', c.is_active)
      else jsonb_build_object(
        'id', p.player_id, 'name', p.username, 'initials', private.initials(p.username),
        'profileImageUrl', private.avatar_url(p.player_id),
        'isGroup', false,
        'isDeleted', p.deleted_at is not null,
        -- BL-027: the blocker sees a Blocked badge on someone they blocked.
        'isBlocked', p.player_id = any ((select private.blocked_by_me_ids())::uuid[]))
    end,
    'myStatus', (
      select private.request_status_label(me.status) from public.game_participant me
      where me.post_id = gp.post_id and me.player_id = (select auth.uid())
    )
  )
  from public.game_post gp
  left join public.venue v on v.venue_id = gp.venue_id
  left join public.player p on p.player_id = gp.organiser_id
  left join public.groups c on c.group_id = gp.organiser_group_id
  where gp.post_id = p_post_id;
$function$;
