-- Invitations on any game, and invite-only games.
--
-- Until now an invitation was its own kind of game: invite_player created a
-- private two-player singles post (game_post.invited_player_id). This adds
-- invitations to ordinary posted games:
--
--   * invite_to_game(post, players, message): the organiser invites one or
--     more players to an open, upcoming game. Each invitation holds a place
--     until it is answered, withdrawn or the game starts.
--   * withdraw_invite(post, player): the organiser takes an invitation back.
--     The row becomes 'withdrawn' (history kept) and the player is told.
--   * accept_invite / decline_invite now work on any game. Accepting joins the
--     game straight away: the organiser does not approve it again.
--   * Capacity counts accepted players and unanswered invitations. The host
--     cannot accept a request while invitations hold the remaining places;
--     pending requests wait. A game still becomes 'full' only when its
--     accepted players fill it (20261205100000_full_games_close_requests).
--   * game_post.visibility: 'public' (Find Games, anyone may request) or
--     'invite_only' (not listed, no requests; only the organisers, invited and
--     accepted players and admins can see it).
--
-- invite_player (Request Game) is unchanged and still works; its posts are
-- marked invite_only below.

alter table public.game_post
  add column visibility text not null default 'public'
    constraint game_post_visibility_check check (visibility in ('public', 'invite_only'));

comment on column public.game_post.visibility is
  'public: listed in Find Games and open to requests. invite_only: not listed, no requests; only the organisers, invited and accepted players and admins can see it.';

update public.game_post set visibility = 'invite_only' where invited_player_id is not null;

-- Who may see a game: anyone for a public game that is not full; otherwise
-- its organisers, its invited and accepted players, and admins.
create or replace function private.can_see_game(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
           select 1 from public.game_post gp
           where gp.post_id = p_post_id and gp.status <> 'full' and gp.visibility = 'public')
      or (select private.is_admin())
      or (select auth.uid()) in (select private.game_hosts(p_post_id))
      or exists (
           select 1 from public.game_participant p
           where p.post_id = p_post_id
             and p.player_id = (select auth.uid())
             and p.status in ('accepted', 'invited', 'no_show'));
$$;

revoke all on function private.can_see_game(uuid) from public;
grant execute on function private.can_see_game(uuid) to authenticated;

-- Find Games.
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
               v_query, gp.proposed_time, gp.title, gp.suburb, v.name, v.address, s.postcode,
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

-- Game Details: visibility and invited players.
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
    'location', coalesce((select v.name from public.venue v where v.venue_id = v_post.venue_id), v_post.suburb),
    'locationDetail', v_post.suburb,
    'address', (select v.address from public.venue v where v.venue_id = v_post.venue_id),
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

-- Game cards: invitedCount and visibility.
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
    'location', coalesce(v.name || ', ' || gp.suburb, gp.suburb),
    -- The venue's name alone (null for an "other venue" game), and the length.
    'venue', v.name,
    'duration', gp.duration_minutes || ' mins',
    'durationMinutes', gp.duration_minutes,
    'suburb', gp.suburb,
    -- Opens the venue in Google Maps. Null for "other venue" games.
    'mapsUrl', v.maps_url,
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

-- Capacity counts invitations.
CREATE OR REPLACE FUNCTION private.enforce_game_capacity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_limit integer;
  v_taken integer;
begin
  -- Accepted players and unanswered invitations both hold a place.
  if new.status not in ('accepted', 'invited') then
    return new;
  end if;

  select gp.player_limit into v_limit
  from public.game_post gp
  where gp.post_id = new.post_id;

  select count(*) into v_taken
  from public.game_participant p
  where p.post_id = new.post_id
    and p.status in ('accepted', 'invited')
    and p.player_id <> new.player_id;

  if v_taken >= v_limit then
    raise exception 'This game has no places left: % of % are taken or held by invitations.',
      v_taken, v_limit
      using errcode = 'check_violation';
  end if;

  return new;
end;
$function$;

-- Answer an invitation on any game.
CREATE OR REPLACE FUNCTION private.answer_invite(p_post_id uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_current text;
begin
  if not (select private.is_registered()) then
    raise exception 'Complete registration first.' using errcode = '42501';
  end if;

  select x.status into v_current
  from public.game_participant x
  join public.game_post gp on gp.post_id = x.post_id
  where x.post_id = p_post_id and x.player_id = (select auth.uid())
  for update of x;

  if v_current is null then
    raise exception 'Invitation not found.' using errcode = '42501';
  elsif v_current <> 'invited' then
    raise exception 'You have already answered this invitation.' using errcode = '23505';
  end if;

  if not (select private.game_is_open_for_requests(p_post_id)) then
    raise exception 'This game has been cancelled or has already started.' using errcode = '23514';
  end if;

  perform set_config('bsc.participant_action', 'invite', true);
  update public.game_participant
  set status = p_status
  where post_id = p_post_id and player_id = (select auth.uid());
  perform set_config('bsc.participant_action', '', true);
end;
$function$;

-- No requests on invite-only games (table guard).
CREATE OR REPLACE FUNCTION private.refuse_requests_when_full()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.status = 'requested'
     and (tg_op = 'INSERT' or old.status is distinct from 'requested')
     and exists (select 1 from public.game_post gp
                 where gp.post_id = new.post_id and gp.status = 'full')
  then
    raise exception 'This game is full.' using errcode = '23514';
  end if;
  if new.status = 'requested'
     and (tg_op = 'INSERT' or old.status is distinct from 'requested')
     and exists (select 1 from public.game_post gp
                 where gp.post_id = new.post_id and gp.visibility = 'invite_only')
  then
    raise exception 'This game is invite-only.' using errcode = '42501';
  end if;
  return new;
end;
$function$;

-- No requests on invite-only games (friendly message).
CREATE OR REPLACE FUNCTION public.request_to_join(p_post_id uuid, p_message text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := (select auth.uid());
  v_existing text;
begin
  if not (select private.is_registered()) then
    raise exception 'Complete registration first.' using errcode = '42501';
  end if;

  if not exists (select 1 from public.game_post where post_id = p_post_id and deleted_at is null) then
    raise exception 'Game not found.' using errcode = '42501';
  end if;

  if exists (select 1 from public.game_post
             where post_id = p_post_id and invited_player_id is not null
               and invited_player_id is distinct from v_me) then
    raise exception 'Game not found.' using errcode = '42501';
  end if;
  if (select private.can_manage_post(p_post_id)) then
    raise exception 'You organise this game.' using errcode = '23514';
  end if;

  -- A full game takes no requests. Say so plainly: players whose request was
  -- closed when it filled would otherwise be told the organiser declined them.
  if exists (select 1 from public.game_post where post_id = p_post_id and status = 'full') then
    raise exception 'This game is full. Find another game or post your own.' using errcode = '23514';
  end if;

  select status into v_existing
  from public.game_participant where post_id = p_post_id and player_id = v_me;

  -- Invite-only: only invited players get in, by answering the invitation.
  if exists (select 1 from public.game_post where post_id = p_post_id and visibility = 'invite_only')
     and v_existing is distinct from 'invited' and v_existing is distinct from 'declined'
  then
    raise exception 'This game is invite-only.' using errcode = '42501';
  end if;

  if v_existing in ('invited', 'declined') then
    raise exception 'You were invited to this game: answer with accept_invite or decline_invite.'
      using errcode = '23514';
  elsif v_existing in ('requested', 'accepted') then
    raise exception 'You have already asked to join this game.' using errcode = '23505';
  elsif v_existing = 'rejected' then
    raise exception 'The organiser has declined your request for this game.' using errcode = '23514';
  elsif v_existing = 'withdrawn' then
    update public.game_participant
    set status = 'requested', requested_at = now(), responded_at = null
    where post_id = p_post_id and player_id = v_me;
  else
    insert into public.game_participant (post_id, player_id, status)
    values (p_post_id, v_me, 'requested');
  end if;

  if nullif(trim(p_message), '') is not null then
    insert into public.game_request_message (post_id, player_id, message)
    values (p_post_id, v_me, trim(p_message))
    on conflict (post_id, player_id) do update set message = excluded.message, created_at = now();
  end if;
end;
$function$;

-- Notify a player whose invitation was withdrawn.
CREATE OR REPLACE FUNCTION private.notify_participant_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_game text := private.describe_game(new.post_id);
  v_name text := (select p.username from public.player p where p.player_id = new.player_id);
  v_host uuid;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  -- The organiser's own roster row is not news.
  if new.player_id in (select private.game_hosts(new.post_id)) then
    return new;
  end if;

  if new.status = 'invited' then
    perform private.dispatch_notification(
      new.player_id, 'match_invite',
      coalesce((select p.username from public.game_post gp
                join public.player p on p.player_id = gp.organiser_id
                where gp.post_id = new.post_id), 'A player')
        || ' invited you to a ' || v_game || '.',
      coalesce((select m.message from public.game_request_message m
                where m.post_id = new.post_id and m.player_id = new.player_id),
               'Tap to accept or decline'),
      new.post_id, null);
  elsif tg_op = 'UPDATE' and old.status = 'invited' and new.status = 'accepted' then
    for v_host in select private.game_hosts(new.post_id) loop
      perform private.dispatch_notification(
        v_host, 'invite_accepted',
        v_name || ' accepted your invitation to the ' || v_game || '.',
        'Tap to view the game', new.post_id, null);
    end loop;
  elsif new.status = 'declined' then
    for v_host in select private.game_hosts(new.post_id) loop
      perform private.dispatch_notification(
        v_host, 'invite_declined',
        v_name || ' declined your invitation to the ' || v_game || '.',
        'Invite someone else, or post the game for anyone to join', new.post_id, null);
    end loop;
  elsif new.status = 'requested' then
    for v_host in select private.game_hosts(new.post_id) loop
      perform private.dispatch_notification(
        v_host, 'join_request',
        v_name || ' asked to join your ' || v_game || '.',
        'Tap to review the request', new.post_id, null);
    end loop;

  elsif new.status = 'accepted' then
    perform private.dispatch_notification(
      new.player_id, 'request_accepted',
      'Your request to join ' || v_game || ' was accepted.',
      'Tap to view the game', new.post_id, null);

  elsif new.status = 'rejected'
        and current_setting('bsc.participant_action', true) = 'game_full' then
    -- Closed automatically by sync_game_fullness when the last place went.
    perform private.dispatch_notification(
      new.player_id, 'request_declined',
      'The ' || v_game || ' you asked to join is now full.',
      'Find another game or post your own', new.post_id, null);

  elsif new.status = 'rejected' then
    perform private.dispatch_notification(
      new.player_id, 'request_declined',
      'Your request to join ' || v_game || ' was declined.',
      'Find another game or post your own', new.post_id, null);

  elsif new.status = 'withdrawn' and old.status = 'invited' then
    -- The host withdrew the invitation (withdraw_invite).
    perform private.dispatch_notification(
      new.player_id, 'game_removed',
      coalesce((select p.username from public.game_post gp
                join public.player p on p.player_id = gp.organiser_id
                where gp.post_id = new.post_id), 'The organiser')
        || ' withdrew your invitation to the ' || v_game || '.',
      'Find another game or post your own', null, null);

  elsif new.status = 'withdrawn' then
    for v_host in select private.game_hosts(new.post_id) loop
      perform private.dispatch_notification(
        v_host, 'request_withdrawn',
        v_name || ' withdrew from your ' || v_game || '.',
        case when old.status = 'accepted' then 'A place has opened up' end,
        new.post_id, null);
    end loop;
  end if;

  return new;
end;
$function$;

-- Invite players to an existing game. Returns how many were invited (players
-- already invited or accepted are skipped).
create or replace function public.invite_to_game(
  p_post_id uuid,
  p_player_ids uuid[],
  p_message text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_post public.game_post;
  v_player uuid;
  v_name text;
  v_existing text;
  v_message text := nullif(trim(p_message), '');
  v_count integer := 0;
begin
  if not (select private.is_registered()) then
    raise exception 'Complete registration first.' using errcode = '42501';
  end if;

  select * into v_post from public.game_post where post_id = p_post_id for update;
  if v_post.post_id is null or v_post.deleted_at is not null then
    raise exception 'Game not found.' using errcode = '42501';
  end if;
  if not (select private.can_manage_post(p_post_id)) then
    raise exception 'Only the game''s organiser can invite players.' using errcode = '42501';
  end if;
  if v_post.invited_player_id is not null then
    raise exception 'This is a private one-to-one invitation game.' using errcode = '23514';
  end if;
  if v_post.status <> 'open' or v_post.proposed_time <= now() then
    raise exception 'Only an open game that has not started can take invitations.'
      using errcode = '23514';
  end if;
  if coalesce(cardinality(p_player_ids), 0) = 0 then
    raise exception 'Choose at least one player to invite.' using errcode = '23514';
  end if;
  if length(v_message) > 300 then
    raise exception 'Keep the message under 300 characters.' using errcode = '23514';
  end if;

  -- Same limit as invite_player: at most 10 unanswered invitations.
  if (select count(*) from public.game_participant x
      join public.game_post gp on gp.post_id = x.post_id
      where gp.organiser_id = v_me and x.status = 'invited'
        and gp.deleted_at is null and gp.status in ('open', 'full')
        and gp.proposed_time > now())
     + cardinality(p_player_ids) > 10
  then
    raise exception 'You can have up to 10 invitations waiting for an answer. Wait for some replies, or withdraw one, before inviting more.'
      using errcode = '23514';
  end if;

  foreach v_player in array p_player_ids loop
    if v_player = v_me or v_player in (select private.game_hosts(p_post_id)) then
      raise exception 'You cannot invite yourself.' using errcode = '23514';
    end if;

    select p.username into v_name
    from public.player p
    join public.player_private pv on pv.player_id = p.player_id
    where p.player_id = v_player and p.deleted_at is null and pv.registered_at is not null;
    if v_name is null
       or private.block_relation(v_player) is not null
       or not (select private.can_see_profile(v_player))
    then
      raise exception 'One of these players is not available.' using errcode = '42501';
    end if;

    select x.status into v_existing
    from public.game_participant x
    where x.post_id = p_post_id and x.player_id = v_player;

    if v_existing in ('accepted', 'invited', 'no_show') then
      continue;
    elsif v_existing = 'requested' then
      raise exception '% has already asked to join: accept their request instead.', v_name
        using errcode = '23514';
    end if;

    -- Writing the invitation row sends the match_invite notification.
    perform set_config('bsc.participant_action', 'invite', true);
    if v_existing is null then
      insert into public.game_participant (post_id, player_id, status)
      values (p_post_id, v_player, 'invited');
    else
      update public.game_participant
      set status = 'invited', requested_at = now(), responded_at = null
      where post_id = p_post_id and player_id = v_player;
    end if;
    perform set_config('bsc.participant_action', '', true);

    if v_message is not null then
      insert into public.game_request_message (post_id, player_id, message)
      values (p_post_id, v_player, v_message)
      on conflict (post_id, player_id) do update set message = excluded.message, created_at = now();
      update public.notification
      set detail = v_message
      where notification_id = (
        select n.notification_id from public.notification n
        where n.post_id = p_post_id and n.player_id = v_player and n.type = 'match_invite'
        order by n.created_at desc limit 1);
    end if;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.invite_to_game(uuid, uuid[], text) from public, anon;
grant execute on function public.invite_to_game(uuid, uuid[], text) to authenticated;

comment on function public.invite_to_game(uuid, uuid[], text) is
  'The organiser invites players to an open, upcoming game: supabase.rpc(''invite_to_game'', { p_post_id, p_player_ids, p_message }). Each invitation holds a place until answered (accept_invite / decline_invite), withdrawn (withdraw_invite) or the game starts. Returns the number invited.';

-- Take an unanswered invitation back. The player is told.
create or replace function public.withdraw_invite(p_post_id uuid, p_player_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current text;
begin
  if not (select private.is_registered())
     or not ((select private.can_manage_post(p_post_id)) or (select private.is_admin()))
  then
    raise exception 'Only the game''s organiser can withdraw an invitation.' using errcode = '42501';
  end if;

  select status into v_current
  from public.game_participant
  where post_id = p_post_id and player_id = p_player_id
  for update;

  if v_current is null then
    raise exception 'Invitation not found.' using errcode = '42501';
  elsif v_current <> 'invited' then
    raise exception 'This invitation has already been answered.' using errcode = '23514';
  end if;

  perform set_config('bsc.participant_action', 'invite', true);
  update public.game_participant
  set status = 'withdrawn'
  where post_id = p_post_id and player_id = p_player_id;
  perform set_config('bsc.participant_action', '', true);
end;
$$;

revoke all on function public.withdraw_invite(uuid, uuid) from public, anon;
grant execute on function public.withdraw_invite(uuid, uuid) to authenticated;

comment on function public.withdraw_invite(uuid, uuid) is
  'The organiser takes back an unanswered invitation: supabase.rpc(''withdraw_invite'', { p_post_id, p_player_id }). The place is freed and the player is notified.';

-- Direct table reads follow the same visibility rule.
drop policy "game_post: full games are private to their players" on public.game_post;

create policy "game_post: full and invite-only games are private"
  on public.game_post
  as restrictive
  for select
  to authenticated
  -- The organiser columns are checked on the row itself: during INSERT ...
  -- RETURNING, can_see_game cannot see the row being inserted yet.
  using (
    (status <> 'full' and visibility = 'public')
    or organiser_id = (select auth.uid())
    or (select private.can_post_for_group(organiser_group_id))
    or private.can_see_game(post_id)
  );

-- Replaced by can_see_game everywhere above.
drop function private.can_see_full_game(uuid);
