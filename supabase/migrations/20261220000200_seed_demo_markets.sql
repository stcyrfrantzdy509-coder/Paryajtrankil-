-- Fictitious fixtures and odds for local/demo testing only.
insert into public.competitions (id, name, country, is_active) values
('10000000-0000-4000-8000-000000000001','Premier League','Angleterre',true),
('10000000-0000-4000-8000-000000000002','La Liga','Espagne',true),
('10000000-0000-4000-8000-000000000003','Ligue des champions','Europe',true),
('10000000-0000-4000-8000-000000000004','Ligue haïtienne','Haïti',true)
on conflict (id) do update set name=excluded.name,country=excluded.country,is_active=true;

insert into public.matches (id,competition_id,home_team,away_team,kickoff_at,status,home_score,away_score,is_demo) values
('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Manchester City','Arsenal',now()-interval '67 minutes','live',1,0,true),
('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','Real Madrid','Barcelona',now()+interval '1 day','scheduled',null,null,true),
('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003','PSG','Bayern Munich',now()+interval '2 days','scheduled',null,null,true),
('20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000004','Violette AC','Cavaly AS',now()+interval '3 days','scheduled',null,null,true)
on conflict (id) do update set competition_id=excluded.competition_id,home_team=excluded.home_team,away_team=excluded.away_team,kickoff_at=excluded.kickoff_at,status=excluded.status,home_score=excluded.home_score,away_score=excluded.away_score,is_demo=true;

insert into public.markets (id,match_id,market_type,label,is_open,is_demo) values
('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','1x2','Résultat du match',true,true),
('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','1x2','Résultat du match',true,true),
('30000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000003','1x2','Résultat du match',true,true),
('30000000-0000-4000-8000-000000000004','20000000-0000-4000-8000-000000000004','1x2','Résultat du match',true,true)
on conflict (id) do update set match_id=excluded.match_id,market_type=excluded.market_type,label=excluded.label,is_open=true,is_demo=true;

insert into public.market_selections (id,market_id,selection_label,odds,is_active) values
('40000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','1',2.05,true),
('40000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001','N',3.20,true),
('40000000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000001','2',3.45,true),
('40000000-0000-4000-8000-000000000004','30000000-0000-4000-8000-000000000002','1',2.10,true),
('40000000-0000-4000-8000-000000000005','30000000-0000-4000-8000-000000000002','N',3.55,true),
('40000000-0000-4000-8000-000000000006','30000000-0000-4000-8000-000000000002','2',2.90,true),
('40000000-0000-4000-8000-000000000007','30000000-0000-4000-8000-000000000003','1',2.65,true),
('40000000-0000-4000-8000-000000000008','30000000-0000-4000-8000-000000000003','N',3.40,true),
('40000000-0000-4000-8000-000000000009','30000000-0000-4000-8000-000000000003','2',2.35,true),
('40000000-0000-4000-8000-000000000010','30000000-0000-4000-8000-000000000004','1',1.95,true),
('40000000-0000-4000-8000-000000000011','30000000-0000-4000-8000-000000000004','N',3.00,true),
('40000000-0000-4000-8000-000000000012','30000000-0000-4000-8000-000000000004','2',3.80,true)
on conflict (id) do update set market_id=excluded.market_id,selection_label=excluded.selection_label,odds=excluded.odds,is_active=true;
