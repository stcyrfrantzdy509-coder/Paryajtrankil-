-- PARYAJTRANKIL: audit trail and settlement correction for combined demo slips.
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (char_length(action) between 1 and 80),
  entity_type text not null check (char_length(entity_type) between 1 and 40),
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.admin_audit_logs enable row level security;
revoke all on public.admin_audit_logs from anon, authenticated;
grant select, insert on public.admin_audit_logs to service_role;
create index if not exists admin_audit_logs_created_at_idx on public.admin_audit_logs(created_at desc);

-- A losing leg settles the ticket immediately, but remaining legs must still settle later.
-- Include already-lost tickets in recalculation so their pending selections are not stranded.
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
 from outcomes o where s.id=o.id and s.is_demo=true and s.status in ('simulated','lost');
 get diagnostics v_slip_count=row_count;
 insert into public.wallet_transactions(user_id,transaction_type,amount_htg,note,is_demo,reference_type,reference_id)
 select s.user_id,'demo_prize',s.actual_return_htg,case when s.status='void' then 'Remboursement fictif ticket ' else 'Gain fictif ticket ' end||s.id::text,true,'bet_slip',s.id
 from public.bet_slips s join public.bet_selections bs on bs.bet_slip_id=s.id join public.market_selections ms on ms.id=bs.market_selection_id join public.markets mk on mk.id=ms.market_id
 where mk.match_id=p_match_id and s.is_demo=true and s.status in ('won','void') and s.actual_return_htg>0
 and not exists(select 1 from public.wallet_transactions wt where wt.user_id=s.user_id and wt.reference_type='bet_slip' and wt.reference_id=s.id and wt.transaction_type='demo_prize');
 get diagnostics v_credits=row_count;
 return jsonb_build_object('match_id',p_match_id,'match_status',p_final_status,'result_1x2',v_result,'updated_selections',v_sel_count,'updated_slips',v_slip_count,'wallet_credits',v_credits,'demo_only',true);
end; $$;
revoke all on function public.settle_demo_match(uuid,text,integer,integer) from public, anon, authenticated;
grant execute on function public.settle_demo_match(uuid,text,integer,integer) to service_role;
