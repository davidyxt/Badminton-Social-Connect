-- Game history: the caller's past games in a date range, with their results.
--
-- get_my_games(p_when => 'past') lists past games but has no date range and
-- no results, and get_player_history only has confirmed matches. The Home
-- "Last game" block and the Game History screen need both: every game the
-- caller hosted or played in, between two dates, with the caller's matches
-- (and their results) and whether they can still record one.

create or replace function public.get_my_game_history(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_format text default null,
  p_limit integer default 100,
  p_offset integer default 0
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
                  -- An accepted player can record a result once it started.
                  'canRecordResult', g.accepted)
             order by g.proposed_time desc, g.post_id)
    from (
      select gp.post_id, gp.proposed_time,
             case when gp.organiser_id = v_me
                    or exists (select 1 from public.group_member gm
                               where gm.group_id = gp.organiser_group_id and gm.player_id = v_me
                                 and gm.role = 'admin' and gm.status = 'approved')
                  then 'host' else 'player' end as role,
             exists (select 1 from public.game_participant x
                     where x.post_id = gp.post_id and x.player_id = v_me
                       and x.status = 'accepted') as accepted
      from public.game_post gp
      where gp.deleted_at is null
        and gp.status <> 'cancelled'
        and gp.proposed_time <= v_to
        and gp.proposed_time >= v_from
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
      order by gp.proposed_time desc, gp.post_id
      limit least(greatest(coalesce(p_limit, 100), 1), 200)
      offset greatest(coalesce(p_offset, 0), 0)
    ) g
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.get_my_game_history(timestamptz, timestamptz, text, integer, integer) from public, anon;
grant execute on function public.get_my_game_history(timestamptz, timestamptz, text, integer, integer) to authenticated;

comment on function public.get_my_game_history(timestamptz, timestamptz, text, integer, integer) is
  'Game history: supabase.rpc(''get_my_game_history'', { p_from, p_to, p_format, p_limit, p_offset }). Past games the caller hosted or played in (cancelled and deleted games left out), latest first, between p_from (default 30 days ago) and p_to (default now). p_format: singles | doubles (doubles includes mixed). Each is a game card plus myRole, matches (the caller''s matches with their results, as in get_game_details) and canRecordResult. Up to 200 a page.';
