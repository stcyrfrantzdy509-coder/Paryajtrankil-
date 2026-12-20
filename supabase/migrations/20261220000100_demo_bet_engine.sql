-- Incremental migration: requires the original PARYAJTRANKIL core tables.
alter table public.bet_slips
  add column if not exists idempotency_key uuid,
  add column if not exists settled_at timestamptz;

create unique index if not exists bet_slips_user_idempotency_uidx
  on public.bet_slips (user_id, idempotency_key)
  where idempotency_key is not null;

alter table public.bet_selections
  add column if not exists match_label_snapshot text,
  add column if not exists market_label_snapshot text,
  add column if not exists selection_label_snapshot text;

drop policy if exists "Users can create their own demo slips" on public.bet_slips;
drop policy if exists "Users can add selections to their own demo slips" on public.bet_selections;

create or replace function public.place_demo_bet(
  p_user_id uuid,
  p_selection_ids uuid[],
  p_stake_htg numeric,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
  v_match_count integer;
  v_combined_odds numeric := 1;
  v_potential_return numeric;
  v_slip_id uuid;
  v_existing public.bet_slips%rowtype;
  v_selection record;
  v_existing_ids uuid[];
begin
  if p_user_id is null or not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'INVALID_USER' using errcode = '22023';
  end if;
  if p_idempotency_key is null then
    raise exception 'IDEMPOTENCY_KEY_REQUIRED' using errcode = '22023';
  end if;
  if p_stake_htg is null or p_stake_htg < 25 or p_stake_htg > 50000
     or p_stake_htg <> round(p_stake_htg, 2) then
    raise exception 'INVALID_STAKE' using errcode = '22023';
  end if;
  if p_selection_ids is null or cardinality(p_selection_ids) < 1
     or cardinality(p_selection_ids) > 20
     or array_position(p_selection_ids, null) is not null then
    raise exception 'INVALID_SELECTIONS' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(p_selection_ids) as x)
     <> cardinality(p_selection_ids) then
    raise exception 'DUPLICATE_SELECTION' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_idempotency_key::text, 0));

  select * into v_existing
  from public.bet_slips
  where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then
    select array_agg(bs.market_selection_id order by bs.market_selection_id)
      into v_existing_ids
    from public.bet_selections bs
    where bs.bet_slip_id = v_existing.id;
    if v_existing.stake_htg <> p_stake_htg
       or v_existing_ids is distinct from
          (select array_agg(x order by x) from unnest(p_selection_ids) as x) then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode = '22023';
    end if;
    return jsonb_build_object(
      'bet_slip_id', v_existing.id, 'status', v_existing.status,
      'stake_htg', v_existing.stake_htg, 'combined_odds', v_existing.combined_odds,
      'potential_return_htg', v_existing.potential_return_htg, 'replayed', true
    );
  end if;

  perform 1
  from public.market_selections ms
  join public.markets mk on mk.id = ms.market_id
  join public.matches mt on mt.id = mk.match_id
  where ms.id = any(p_selection_ids)
    and ms.is_active = true and mk.is_open = true and mk.is_demo = true
    and mt.is_demo = true and mt.status in ('scheduled', 'live')
  order by ms.id
  for share of ms, mk, mt;

  select count(*), count(distinct mk.match_id)
    into v_count, v_match_count
  from public.market_selections ms
  join public.markets mk on mk.id = ms.market_id
  join public.matches mt on mt.id = mk.match_id
  where ms.id = any(p_selection_ids)
    and ms.is_active = true and mk.is_open = true and mk.is_demo = true
    and mt.is_demo = true and mt.status in ('scheduled', 'live');

  if v_count <> cardinality(p_selection_ids) then
    raise exception 'SELECTION_UNAVAILABLE_OR_CLOSED' using errcode = '22023';
  end if;
  if v_match_count <> cardinality(p_selection_ids) then
    raise exception 'ONE_SELECTION_PER_MATCH_ONLY' using errcode = '22023';
  end if;

  for v_selection in
    select ms.odds from public.market_selections ms
    where ms.id = any(p_selection_ids) order by ms.id
  loop
    v_combined_odds := v_combined_odds * v_selection.odds;
  end loop;

  v_potential_return := round(p_stake_htg * v_combined_odds, 2);
  insert into public.bet_slips (
    user_id, slip_type, stake_htg, combined_odds,
    potential_return_htg, status, is_demo, idempotency_key
  ) values (
    p_user_id,
    case when cardinality(p_selection_ids) = 1 then 'single' else 'multiple' end,
    p_stake_htg, v_combined_odds, v_potential_return, 'simulated', true, p_idempotency_key
  ) returning id into v_slip_id;

  insert into public.bet_selections (
    bet_slip_id, market_selection_id, odds_at_placement,
    match_label_snapshot, market_label_snapshot, selection_label_snapshot
  )
  select v_slip_id, ms.id, ms.odds, mt.home_team || ' - ' || mt.away_team,
         mk.label, ms.selection_label
  from public.market_selections ms
  join public.markets mk on mk.id = ms.market_id
  join public.matches mt on mt.id = mk.match_id
  where ms.id = any(p_selection_ids);

  return jsonb_build_object(
    'bet_slip_id', v_slip_id, 'status', 'simulated', 'stake_htg', p_stake_htg,
    'combined_odds', v_combined_odds, 'potential_return_htg', v_potential_return,
    'replayed', false
  );
end;
$$;

revoke all on function public.place_demo_bet(uuid, uuid[], numeric, uuid) from public;
revoke all on function public.place_demo_bet(uuid, uuid[], numeric, uuid) from anon;
revoke all on function public.place_demo_bet(uuid, uuid[], numeric, uuid) from authenticated;
grant execute on function public.place_demo_bet(uuid, uuid[], numeric, uuid) to service_role;
