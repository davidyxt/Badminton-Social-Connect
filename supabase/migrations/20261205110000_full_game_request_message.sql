-- Requesting a full game: say the game is full.
--
-- request_to_join told a player whose request was closed when the game filled
-- (status rejected, see 20261205100000_full_games_close_requests) that "the
-- organiser has declined your request". It now checks for a full game first.
-- refuse_requests_when_full still guards the table itself.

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
