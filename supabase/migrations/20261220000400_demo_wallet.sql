-- PARYAJTRANKIL: portefeuille HTG de démonstration, sans flux d'argent réel.
alter table public.wallet_transactions
  add column if not exists idempotency_key uuid,
  add column if not exists reference_type text,
  add column if not exists reference_id uuid;
alter table public.wallet_transactions
  add constraint wallet_transactions_reference_pair_check
  check ((reference_type is null and reference_id is null) or (reference_type is not null and reference_id is not null));
alter table public.wallet_transactions
  add constraint wallet_transactions_reference_type_check
  check (reference_type is null or reference_type in ('demo_topup','demo_withdrawal','bet_slip'));
create unique index if not exists wallet_transactions_user_idempotency_uidx
  on public.wallet_transactions(user_id,idempotency_key) where idempotency_key is not null;
create unique index if not exists wallet_transactions_reference_uidx
  on public.wallet_transactions(user_id,reference_type,reference_id,transaction_type) where reference_id is not null;

create or replace function public.demo_wallet_balance(p_user_id uuid)
returns numeric language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce(sum(case when transaction_type in ('demo_credit','demo_prize','adjustment') then amount_htg
   when transaction_type='demo_debit' then -amount_htg else 0 end),0)::numeric(14,2)
 from public.wallet_transactions where user_id=p_user_id and is_demo=true;
$$;
revoke all on function public.demo_wallet_balance(uuid) from public,anon,authenticated;
grant execute on function public.demo_wallet_balance(uuid) to service_role;

create or replace function public.demo_wallet_topup(p_user_id uuid,p_amount_htg numeric,p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_balance numeric(14,2); v_tx uuid;
begin
 if p_user_id is null or not exists(select 1 from auth.users where id=p_user_id) then raise exception 'INVALID_USER' using errcode='22023'; end if;
 if p_idempotency_key is null then raise exception 'IDEMPOTENCY_KEY_REQUIRED' using errcode='22023'; end if;
 if p_amount_htg is null or p_amount_htg<=0 or p_amount_htg>50000 or p_amount_htg<>round(p_amount_htg,2) then raise exception 'INVALID_AMOUNT' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':wallet',0));
 select id into v_tx from public.wallet_transactions where user_id=p_user_id and idempotency_key=p_idempotency_key;
 if found then
  if not exists(select 1 from public.wallet_transactions where id=v_tx and transaction_type='demo_credit' and amount_htg=p_amount_htg and reference_type='demo_topup') then raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='22023'; end if;
  return jsonb_build_object('transaction_id',v_tx,'balance_htg',public.demo_wallet_balance(p_user_id),'replayed',true,'demo_only',true);
 end if;
 insert into public.wallet_transactions(user_id,transaction_type,amount_htg,note,is_demo,idempotency_key,reference_type,reference_id)
 values(p_user_id,'demo_credit',p_amount_htg,'Recharge fictive de démonstration',true,p_idempotency_key,'demo_topup',p_idempotency_key) returning id into v_tx;
 v_balance:=public.demo_wallet_balance(p_user_id);
 return jsonb_build_object('transaction_id',v_tx,'balance_htg',v_balance,'replayed',false,'demo_only',true);
end; $$;
revoke all on function public.demo_wallet_topup(uuid,numeric,uuid) from public,anon,authenticated;
grant execute on function public.demo_wallet_topup(uuid,numeric,uuid) to service_role;

create or replace function public.demo_wallet_withdraw(p_user_id uuid,p_amount_htg numeric,p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_balance numeric(14,2); v_tx uuid;
begin
 if p_user_id is null or not exists(select 1 from auth.users where id=p_user_id) then raise exception 'INVALID_USER' using errcode='22023'; end if;
 if p_idempotency_key is null then raise exception 'IDEMPOTENCY_KEY_REQUIRED' using errcode='22023'; end if;
 if p_amount_htg is null or p_amount_htg<=0 or p_amount_htg>50000 or p_amount_htg<>round(p_amount_htg,2) then raise exception 'INVALID_AMOUNT' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':wallet',0));
 select id into v_tx from public.wallet_transactions where user_id=p_user_id and idempotency_key=p_idempotency_key;
 if found then
  if not exists(select 1 from public.wallet_transactions where id=v_tx and transaction_type='demo_debit' and amount_htg=p_amount_htg and reference_type='demo_withdrawal') then raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='22023'; end if;
  return jsonb_build_object('transaction_id',v_tx,'balance_htg',public.demo_wallet_balance(p_user_id),'replayed',true,'demo_only',true);
 end if;
 v_balance:=public.demo_wallet_balance(p_user_id);
 if v_balance<p_amount_htg then raise exception 'INSUFFICIENT_DEMO_BALANCE' using errcode='22023'; end if;
 insert into public.wallet_transactions(user_id,transaction_type,amount_htg,note,is_demo,idempotency_key,reference_type,reference_id)
 values(p_user_id,'demo_debit',p_amount_htg,'Retrait fictif de démonstration',true,p_idempotency_key,'demo_withdrawal',p_idempotency_key) returning id into v_tx;
 v_balance:=public.demo_wallet_balance(p_user_id);
 return jsonb_build_object('transaction_id',v_tx,'balance_htg',v_balance,'replayed',false,'demo_only',true);
end; $$;
revoke all on function public.demo_wallet_withdraw(uuid,numeric,uuid) from public,anon,authenticated;
grant execute on function public.demo_wallet_withdraw(uuid,numeric,uuid) to service_role;

-- Remplace le moteur de placement pour débiter le solde dans la même transaction que le ticket.
create or replace function public.place_demo_bet(p_user_id uuid,p_selection_ids uuid[],p_stake_htg numeric,p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_count integer; v_match_count integer; v_odds numeric:=1; v_return numeric; v_slip uuid;
 v_existing public.bet_slips%rowtype; v_ids uuid[]; v_sel record; v_balance numeric(14,2);
begin
 if p_user_id is null or not exists(select 1 from auth.users where id=p_user_id) then raise exception 'INVALID_USER' using errcode='22023'; end if;
 if p_idempotency_key is null then raise exception 'IDEMPOTENCY_KEY_REQUIRED' using errcode='22023'; end if;
 if p_stake_htg is null or p_stake_htg<25 or p_stake_htg>50000 or p_stake_htg<>round(p_stake_htg,2) then raise exception 'INVALID_STAKE' using errcode='22023'; end if;
 if p_selection_ids is null or cardinality(p_selection_ids)<1 or cardinality(p_selection_ids)>20 or array_position(p_selection_ids,null) is not null then raise exception 'INVALID_SELECTIONS' using errcode='22023'; end if;
 if (select count(distinct x) from unnest(p_selection_ids) x)<>cardinality(p_selection_ids) then raise exception 'DUPLICATE_SELECTION' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':wallet',0));
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_idempotency_key::text,0));
 select * into v_existing from public.bet_slips where user_id=p_user_id and idempotency_key=p_idempotency_key;
 if found then
  select array_agg(market_selection_id order by market_selection_id) into v_ids from public.bet_selections where bet_slip_id=v_existing.id;
  if v_existing.stake_htg<>p_stake_htg or v_ids is distinct from (select array_agg(x order by x) from unnest(p_selection_ids) x) then raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='22023'; end if;
  return jsonb_build_object('bet_slip_id',v_existing.id,'status',v_existing.status,'stake_htg',v_existing.stake_htg,'combined_odds',v_existing.combined_odds,'potential_return_htg',v_existing.potential_return_htg,'replayed',true);
 end if;
 v_balance:=public.demo_wallet_balance(p_user_id);
 if v_balance<p_stake_htg then raise exception 'INSUFFICIENT_DEMO_BALANCE' using errcode='22023'; end if;
 perform 1 from public.market_selections ms join public.markets mk on mk.id=ms.market_id join public.matches mt on mt.id=mk.match_id
  where ms.id=any(p_selection_ids) and ms.is_active=true and mk.is_open=true and mk.is_demo=true and mt.is_demo=true and mt.status in ('scheduled','live')
  order by ms.id for share of ms,mk,mt;
 select count(*),count(distinct mk.match_id) into v_count,v_match_count from public.market_selections ms join public.markets mk on mk.id=ms.market_id join public.matches mt on mt.id=mk.match_id
  where ms.id=any(p_selection_ids) and ms.is_active=true and mk.is_open=true and mk.is_demo=true and mt.is_demo=true and mt.status in ('scheduled','live');
 if v_count<>cardinality(p_selection_ids) then raise exception 'SELECTION_UNAVAILABLE_OR_CLOSED' using errcode='22023'; end if;
 if v_match_count<>cardinality(p_selection_ids) then raise exception 'ONE_SELECTION_PER_MATCH_ONLY' using errcode='22023'; end if;
 for v_sel in select odds from public.market_selections where id=any(p_selection_ids) order by id loop v_odds:=v_odds*v_sel.odds; end loop;
 v_return:=round(p_stake_htg*v_odds,2);
 insert into public.bet_slips(user_id,slip_type,stake_htg,combined_odds,potential_return_htg,status,is_demo,idempotency_key)
 values(p_user_id,case when cardinality(p_selection_ids)=1 then 'single' else 'multiple' end,p_stake_htg,v_odds,v_return,'simulated',true,p_idempotency_key) returning id into v_slip;
 insert into public.wallet_transactions(user_id,transaction_type,amount_htg,note,is_demo,idempotency_key,reference_type,reference_id)
 values(p_user_id,'demo_debit',p_stake_htg,'Mise fictive du ticket '||v_slip::text,true,p_idempotency_key,'bet_slip',v_slip);
 insert into public.bet_selections(bet_slip_id,market_selection_id,odds_at_placement,match_label_snapshot,market_label_snapshot,selection_label_snapshot)
 select v_slip,ms.id,ms.odds,mt.home_team||' - '||mt.away_team,mk.label,ms.selection_label from public.market_selections ms join public.markets mk on mk.id=ms.market_id join public.matches mt on mt.id=mk.match_id where ms.id=any(p_selection_ids);
 return jsonb_build_object('bet_slip_id',v_slip,'status','simulated','stake_htg',p_stake_htg,'combined_odds',v_odds,'potential_return_htg',v_return,'balance_htg',public.demo_wallet_balance(p_user_id),'replayed',false,'demo_only',true);
end; $$;
revoke all on function public.place_demo_bet(uuid,uuid[],numeric,uuid) from public,anon,authenticated;
grant execute on function public.place_demo_bet(uuid,uuid[],numeric,uuid) to service_role;

-- Le règlement crédite une seule fois les tickets gagnants ou annulés (remboursement).
create or replace function public.settle_demo_match(p_match_id uuid,p_final_status text,p_home_score integer default null,p_away_score integer default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_match public.matches%rowtype; v_result text; v_sel_count integer:=0; v_slip_count integer:=0; v_credits integer:=0;
begin
 if p_final_status not in ('finished','cancelled') then raise exception 'INVALID_FINAL_STATUS' using errcode='22023'; end if;
 if p_final_status='finished' and (p_home_score is null or p_away_score is null or p_home_score<0 or p_away_score<0) then raise exception 'VALID_FINAL_SCORE_REQUIRED' using errcode='22023'; end if;
 if p_final_status='cancelled' and (p_home_score is not null or p_away_score is not null) then raise exception 'CANCELLED_MATCH_MUST_NOT_HAVE_SCORE' using errcode='22023'; end if;
 select * into v_match from public.matches where id=p_match_id and is_demo=true for update;
 if not found then raise exception 'DEMO_MATCH_NOT_FOUND' using errcode='22023'; end if;
 if v_match.status in ('finished','cancelled') then raise exception 'MATCH_ALREADY_SETTLED' using errcode='22023'; end if;
 update public.matches set status=p_final_status,home_score=p_home_score,away_score=p_away_score where id=p_match_id;
 if p_final_status='cancelled' then
  v_result:='void';
  update public.bet_selections bs set settlement_status='void',settled_at=now() from public.market_selections ms join public.markets mk on mk.id=ms.market_id where bs.market_selection_id=ms.id and mk.match_id=p_match_id and bs.settlement_status='pending';
 else
  v_result:=case when p_home_score>p_away_score then '1' when p_home_score=p_away_score then 'N' else '2' end;
  if exists(select 1 from public.bet_selections bs join public.market_selections ms on ms.id=bs.market_selection_id join public.markets mk on mk.id=ms.market_id where mk.match_id=p_match_id and bs.settlement_status='pending' and ms.selection_label not in ('1','N','2')) then raise exception 'UNSUPPORTED_MARKET_REQUIRES_MANUAL_SETTLEMENT' using errcode='22023'; end if;
  update public.bet_selections bs set settlement_status=case when ms.selection_label=v_result then 'won' else 'lost' end,settled_at=now() from public.market_selections ms join public.markets mk on mk.id=ms.market_id where bs.market_selection_id=ms.id and mk.match_id=p_match_id and bs.settlement_status='pending';
 end if;
 get diagnostics v_sel_count=row_count;
 with affected as (select distinct bs.bet_slip_id from public.bet_selections bs join public.market_selections ms on ms.id=bs.market_selection_id join public.markets mk on mk.id=ms.market_id where mk.match_id=p_match_id),
 outcomes as (select s.id,bool_or(bs.settlement_status='lost') has_lost,bool_and(bs.settlement_status<>'pending') all_settled,bool_and(bs.settlement_status='void') all_void,coalesce(exp(sum(ln(bs.odds_at_placement)) filter(where bs.settlement_status<>'void')),1) active_odds from affected a join public.bet_slips s on s.id=a.bet_slip_id join public.bet_selections bs on bs.bet_slip_id=s.id group by s.id)
 update public.bet_slips s set status=case when o.has_lost then 'lost' when o.all_settled and o.all_void then 'void' when o.all_settled then 'won' else 'simulated' end,
 combined_odds=case when o.all_settled and not o.has_lost then o.active_odds else s.combined_odds end,
 potential_return_htg=case when o.all_settled and not o.has_lost then round(s.stake_htg*o.active_odds,2) else s.potential_return_htg end,
 actual_return_htg=case when o.has_lost then 0 when o.all_settled and o.all_void then s.stake_htg when o.all_settled then round(s.stake_htg*o.active_odds,2) else 0 end,
 settled_at=case when o.has_lost or o.all_settled then now() else null end
 from outcomes o where s.id=o.id and s.is_demo=true and s.status='simulated';
 get diagnostics v_slip_count=row_count;
 insert into public.wallet_transactions(user_id,transaction_type,amount_htg,note,is_demo,reference_type,reference_id)
 select s.user_id,'demo_prize',s.actual_return_htg,case when s.status='void' then 'Remboursement fictif ticket ' else 'Gain fictif ticket ' end||s.id::text,true,'bet_slip',s.id
 from public.bet_slips s join public.bet_selections bs on bs.bet_slip_id=s.id join public.market_selections ms on ms.id=bs.market_selection_id join public.markets mk on mk.id=ms.market_id
 where mk.match_id=p_match_id and s.is_demo=true and s.status in ('won','void') and s.actual_return_htg>0
 and not exists(select 1 from public.wallet_transactions wt where wt.user_id=s.user_id and wt.reference_type='bet_slip' and wt.reference_id=s.id and wt.transaction_type='demo_prize');
 get diagnostics v_credits=row_count;
 return jsonb_build_object('match_id',p_match_id,'match_status',p_final_status,'result_1x2',v_result,'updated_selections',v_sel_count,'updated_slips',v_slip_count,'wallet_credits',v_credits,'demo_only',true);
end; $$;
revoke all on function public.settle_demo_match(uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function public.settle_demo_match(uuid,text,integer,integer) to service_role;
