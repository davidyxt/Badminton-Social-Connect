-- Full games: close the game when its last place is taken.
--
-- Until now nothing set game_post.status to 'full': the capacity trigger only
-- refused an acceptance beyond player_limit, so a game with every place taken
-- stayed 'open', kept its pending requests and stayed in Find Games.
--
-- After this migration:
--   * Accepting the last place sets the game to 'full' and declines every
--     pending request (status 'rejected'), telling each player the game is
--     full. Invitations are left alone: accepting one past the limit is still
--     refused by enforce_game_capacity.
--   * A full game takes no new requests.
--   * If an accepted player leaves before the start (withdrawn, removed), the
--     game goes back to 'open'. Declined requests are not revived.
--   * A full game is visible only to its organisers, its accepted players and
--     admins: in Find Games, in Game Details and in direct table reads.
--
-- Every other function already treats 'open' and 'full' alike (results,
-- no-shows, cancelling, blocking), so they need no change.

-- Who may see a full game. True for any game that is not full.
create or replace function private.can_see_full_game(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
           select 1 from public.game_post gp
           where gp.post_id = p_post_id and gp.status = 'full')
      or (select private.is_admin())
      or (select auth.uid()) in (select private.game_hosts(p_post_id))
      or exists (
           select 1 from public.game_participant p
           where p.post_id = p_post_id
             and p.player_id = (select auth.uid())
             and p.status in ('accepted', 'no_show'));
$$;

revoke all on function private.can_see_full_game(uuid) from public;
grant execute on function private.can_see_full_game(uuid) to authenticated;

create policy "game_post: full games are private to their players"
  on public.game_post
  as restrictive
  for select
  to authenticated
  using (status <> 'full' or private.can_see_full_game(post_id));

-- A full game takes no new requests.
create or replace function private.refuse_requests_when_full()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'requested'
     and (tg_op = 'INSERT' or old.status is distinct from 'requested')
     and exists (select 1 from public.game_post gp
                 where gp.post_id = new.post_id and gp.status = 'full')
  then
    raise exception 'This game is full.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger game_participant_refuse_when_full
  before insert or update of status on public.game_participant
  for each row execute function private.refuse_requests_when_full();

-- Keeps game_post.status in step with the number of accepted players.
create or replace function private.sync_game_fullness()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_post public.game_post;
  v_taken integer;
  v_previous text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return null;
  end if;
  -- Only gaining or losing an accepted place changes fullness.
  if not (new.status = 'accepted' or (tg_op = 'UPDATE' and old.status = 'accepted')) then
    return null;
  end if;

  select * into v_post from public.game_post where post_id = new.post_id for update;
  if v_post.post_id is null
     or v_post.deleted_at is not null
     or v_post.status not in ('open', 'full')
     or v_post.proposed_time <= now()
  then
    return null;
  end if;

  select count(*) into v_taken
  from public.game_participant p
  where p.post_id = new.post_id and p.status = 'accepted';

  if v_post.status = 'open' and v_taken >= v_post.player_limit then
    update public.game_post set status = 'full' where post_id = new.post_id;

    -- notify_participant_change words these as "now full", not "declined".
    v_previous := current_setting('bsc.participant_action', true);
    perform set_config('bsc.participant_action', 'game_full', true);
    update public.game_participant
    set status = 'rejected'
    where post_id = new.post_id and status = 'requested';
    perform set_config('bsc.participant_action', coalesce(v_previous, ''), true);

  elsif v_post.status = 'full' and v_taken < v_post.player_limit then
    update public.game_post set status = 'open' where post_id = new.post_id;
  end if;

  return null;
end;
$$;

-- AFTER triggers run in name order: this one follows game_participant_notify,
-- so "your request was accepted" goes out before the "now full" notices.
create trigger game_participant_sync_full
  after insert or update of status on public.game_participant
  for each row execute function private.sync_game_fullness();

-- Find Games: full games only for the people in them.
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
        -- A full game is listed only for its organisers and accepted players.
        and (gp.status = 'open'
             or (gp.status = 'full' and private.can_see_full_game(gp.post_id)))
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

-- Game Details: same rule.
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
     -- A full game is private to its organisers and accepted players.
     or not private.can_see_full_game(p_post_id)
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
               'noShow', x.status = 'no_show')
             order by (p.player_id is not distinct from v_post.organiser_id) desc, x.responded_at)
      from public.game_participant x
      join public.player p on p.player_id = x.player_id
      where x.post_id = p_post_id
        and (x.status = 'accepted'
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

-- Wording for requests closed because the game filled.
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


-- Games that are already full: close them now. This runs the same steps as
-- the trigger (pending players are told the game is full).
do $$
declare
  v_game record;
begin
  for v_game in
    select gp.post_id
    from public.game_post gp
    where gp.status = 'open'
      and gp.deleted_at is null
      and gp.proposed_time > now()
      and (select count(*) from public.game_participant p
           where p.post_id = gp.post_id and p.status = 'accepted') >= gp.player_limit
  loop
    update public.game_post set status = 'full' where post_id = v_game.post_id;
    perform set_config('bsc.participant_action', 'game_full', true);
    update public.game_participant
    set status = 'rejected'
    where post_id = v_game.post_id and status = 'requested';
    perform set_config('bsc.participant_action', '', true);
  end loop;
end;
$$;
