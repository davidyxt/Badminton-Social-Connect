-- Unlisted venues: a game can name a venue that is not in the venue list.
--
-- Post a Game searches the venue list (search_venues). For anywhere else the
-- organiser types the venue's name and address (and the suburb, which Find
-- Games searches by). These are stored on the game itself; nothing is added
-- to the shared venue list.
--
-- "Open in Maps" for such a game is a Google Maps search for the typed name
-- and address. Game cards, Game Details and the Find Games search treat the
-- typed name and address like a listed venue's.

alter table public.game_post
  add column venue_name text
    constraint game_post_venue_name_check check (length(venue_name) between 1 and 120),
  add column venue_address text
    constraint game_post_venue_address_check check (length(venue_address) between 1 and 200);

comment on column public.game_post.venue_name is
  'Name of an unlisted venue, typed by the organiser. Null when venue_id is set.';
comment on column public.game_post.venue_address is
  'Address of an unlisted venue, typed by the organiser. Null when venue_id is set.';

-- Percent-encodes text for a URL query (RFC 3986 unreserved characters kept).
create or replace function private.url_encode(p_text text)
returns text
language plpgsql
immutable
strict
set search_path = ''
as $$
declare
  v_bytes bytea := convert_to(p_text, 'UTF8');
  v_out text := '';
  v_byte integer;
begin
  for i in 0 .. length(v_bytes) - 1 loop
    v_byte := get_byte(v_bytes, i);
    if (v_byte between 48 and 57) or (v_byte between 65 and 90) or (v_byte between 97 and 122)
       or v_byte in (45, 46, 95, 126)
    then
      v_out := v_out || chr(v_byte);
    else
      v_out := v_out || '%' || upper(lpad(to_hex(v_byte), 2, '0'));
    end if;
  end loop;
  return v_out;
end;
$$;

-- A Google Maps search for a typed venue: "name address". Null without a name.
create or replace function private.maps_search_url(p_name text, p_address text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when nullif(trim(p_name), '') is null then null
    else 'https://www.google.com/maps/search/?api=1&query='
         || private.url_encode(trim(concat_ws(' ', trim(p_name), nullif(trim(p_address), ''))))
  end;
$$;

-- Keep typed venue fields tidy, and clear them when a listed venue is chosen.
CREATE OR REPLACE FUNCTION private.validate_game_post()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_action text := current_setting('bsc.game_post_action', true);
  v_trusted boolean := (select auth.uid()) is null;
begin
  -- The suburb follows the venue, so Find Games shows the right area.
  if new.venue_id is not null
     and (tg_op = 'INSERT' or new.venue_id is distinct from old.venue_id)
  then
    select s.name into new.suburb
    from public.venue v join public.suburb s on s.suburb_id = v.suburb_id
    where v.venue_id = new.venue_id;
  end if;

  -- A listed venue wins: the typed name and address are only for venues
  -- that are not in the list.
  if new.venue_id is not null then
    new.venue_name := null;
    new.venue_address := null;
  else
    new.venue_name := nullif(trim(new.venue_name), '');
    new.venue_address := nullif(trim(new.venue_address), '');
  end if;

  new.suburb := nullif(trim(new.suburb), '');
  if new.suburb is null then
    raise exception 'Choose a venue, or enter the suburb for another venue.'
      using errcode = '23514';
  end if;

  -- Only invite_player makes an invitation, and it stays one.
  if not v_trusted
     and v_action is distinct from 'invite'
     and new.invited_player_id is distinct from (case when tg_op = 'UPDATE' then old.invited_player_id end)
  then
    raise exception 'Invite a player with invite_player.' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.proposed_time <= now() then
      raise exception 'The game must start in the future.' using errcode = '23514';
    end if;
    if not v_trusted and (new.status <> 'open' or new.deleted_at is not null) then
      raise exception 'A new game starts open.' using errcode = '23514';
    end if;
    return new;
  end if;

  -- UPDATE
  if new.proposed_time is distinct from old.proposed_time and new.proposed_time <= now() then
    raise exception 'The game must start in the future.' using errcode = '23514';
  end if;

  if v_trusted then
    return new;
  end if;

  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'A cancelled game cannot be reopened. Post a new one.'
      using errcode = '23514';
  end if;

  if new.status = 'cancelled' and old.status <> 'cancelled'
     and v_action is distinct from 'cancel'
  then
    raise exception 'Cancel a game with cancel_game_post, which checks the 4-hour rule.'
      using errcode = '42501';
  end if;

  if (new.deleted_at, new.deleted_by, new.deletion_reason)
       is distinct from (old.deleted_at, old.deleted_by, old.deletion_reason)
     and v_action is distinct from 'delete'
  then
    raise exception 'Delete a game with delete_game_post.' using errcode = '42501';
  end if;

  return new;
end;
$function$;

-- Game cards: typed venue name and its Maps search.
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

-- Game Details: typed venue name and address.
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
      'canDelete', v_post.deleted_at is null
                   and not private.game_has_happened(p_post_id)
                   and (v_post.status = 'cancelled' or v_post.proposed_time > now() + interval '4 hours')
                   and not private.game_has_other_players(p_post_id),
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

-- Find Games: the search bar also matches typed venue names and addresses.
CREATE OR REPLACE FUNCTION public.search_games(p_query text DEFAULT NULL::text, p_level text DEFAULT NULL::text, p_format text DEFAULT NULL::text, p_suburb text DEFAULT NULL::text, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_query text := nullif(trim(regexp_replace(p_query, '\s+', ' ', 'g')), '');
  v_bands text[] := private.bands_for_level(p_level);
begin
  if not (select private.is_registered()) then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(private.game_card(g.post_id) order by g.proposed_time, g.post_id)
    from (
      select gp.post_id, gp.proposed_time
      from public.game_post gp
      left join public.venue v on v.venue_id = gp.venue_id
      left join public.suburb s on s.suburb_id = v.suburb_id
      where gp.deleted_at is null
        -- Full and invite-only games are listed only for the people in them.
        and gp.status in ('open', 'full')
        and private.can_see_game(gp.post_id)
        and gp.proposed_time > now()
        and gp.proposed_time >= coalesce(p_from, now())
        and (p_to is null or gp.proposed_time <= p_to)
        and (p_suburb is null or lower(gp.suburb) = lower(trim(p_suburb)))
        and (
          p_format is null
          or gp.format = lower(p_format)
          -- The screens offer singles and doubles; mixed doubles is doubles.
          or (lower(p_format) = 'doubles' and gp.format = 'mixed_doubles')
        )
        and (v_bands is null or gp.ability_level = 'any' or gp.ability_level = any (v_bands))
        -- The search bar: a location, a time or a level.
        and (
          v_query is null
          or private.game_matches_search_word(
               v_query, gp.proposed_time, gp.title, gp.suburb,
               coalesce(v.name, gp.venue_name), coalesce(v.address, gp.venue_address), s.postcode,
               gp.ability_level, gp.format, gp.style)
        )
        -- BL-027: no games organised or joined by someone who blocked the caller.
        and not private.game_hidden_from_me(gp.post_id)
      order by gp.proposed_time, gp.post_id
      limit least(greatest(coalesce(p_limit, 20), 1), 50)
      offset greatest(coalesce(p_offset, 0), 0)
    ) g
  ), '[]'::jsonb);
end;
$function$;
