-- Demo-only settlement engine. Execute through Supabase migrations.
ALTER TABLE public.bet_selections
  ADD COLUMN IF NOT EXISTS settlement_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.bet_selections
  ADD COLUMN IF NOT EXISTS settled_at timestamptz;
DO $$ BEGIN
  ALTER TABLE public.bet_selections
    ADD CONSTRAINT bet_selections_settlement_status_check
    CHECK (settlement_status IN ('pending','won','lost','void'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.bet_slips
  ADD COLUMN IF NOT EXISTS actual_return_htg numeric NOT NULL DEFAULT 0;
DO $$ BEGIN
  ALTER TABLE public.bet_slips
    ADD CONSTRAINT bet_slips_actual_return_nonnegative_check CHECK (actual_return_htg >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE FUNCTION public.settle_demo_match(
  p_match_id uuid,
  p_final_status text,
  p_home_score integer DEFAULT NULL,
  p_away_score integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_match public.matches%ROWTYPE;
  v_result text;
  v_updated_selections integer := 0;
  v_updated_slips integer := 0;
BEGIN
  IF p_final_status NOT IN ('finished','cancelled') THEN
    RAISE EXCEPTION 'INVALID_FINAL_STATUS' USING ERRCODE = '22023';
  END IF;
  IF p_final_status = 'finished' AND
     (p_home_score IS NULL OR p_away_score IS NULL OR p_home_score < 0 OR p_away_score < 0) THEN
    RAISE EXCEPTION 'VALID_FINAL_SCORE_REQUIRED' USING ERRCODE = '22023';
  END IF;
  IF p_final_status = 'cancelled' AND (p_home_score IS NOT NULL OR p_away_score IS NOT NULL) THEN
    RAISE EXCEPTION 'CANCELLED_MATCH_MUST_NOT_HAVE_SCORE' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_match FROM public.matches WHERE id = p_match_id AND is_demo = true FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'DEMO_MATCH_NOT_FOUND' USING ERRCODE = '22023'; END IF;
  IF v_match.status IN ('finished','cancelled') THEN
    RAISE EXCEPTION 'MATCH_ALREADY_SETTLED' USING ERRCODE = '22023';
  END IF;

  UPDATE public.matches SET status = p_final_status, home_score = p_home_score, away_score = p_away_score
  WHERE id = p_match_id;

  IF p_final_status = 'cancelled' THEN
    v_result := 'void';
    UPDATE public.bet_selections bs SET settlement_status = 'void', settled_at = now()
    FROM public.market_selections ms JOIN public.markets mk ON mk.id = ms.market_id
    WHERE bs.market_selection_id = ms.id AND mk.match_id = p_match_id AND bs.settlement_status = 'pending';
  ELSE
    v_result := CASE WHEN p_home_score > p_away_score THEN '1'
                     WHEN p_home_score = p_away_score THEN 'N' ELSE '2' END;
    IF EXISTS (
      SELECT 1 FROM public.bet_selections bs
      JOIN public.market_selections ms ON ms.id = bs.market_selection_id
      JOIN public.markets mk ON mk.id = ms.market_id
      WHERE mk.match_id = p_match_id AND bs.settlement_status = 'pending'
        AND ms.selection_label NOT IN ('1','N','2')
    ) THEN
      RAISE EXCEPTION 'UNSUPPORTED_MARKET_REQUIRES_MANUAL_SETTLEMENT' USING ERRCODE = '22023';
    END IF;
    UPDATE public.bet_selections bs
    SET settlement_status = CASE WHEN ms.selection_label = v_result THEN 'won' ELSE 'lost' END,
        settled_at = now()
    FROM public.market_selections ms JOIN public.markets mk ON mk.id = ms.market_id
    WHERE bs.market_selection_id = ms.id AND mk.match_id = p_match_id AND bs.settlement_status = 'pending';
  END IF;
  GET DIAGNOSTICS v_updated_selections = ROW_COUNT;

  WITH affected AS (
    SELECT DISTINCT bs.bet_slip_id FROM public.bet_selections bs
    JOIN public.market_selections ms ON ms.id = bs.market_selection_id
    JOIN public.markets mk ON mk.id = ms.market_id WHERE mk.match_id = p_match_id
  ), outcomes AS (
    SELECT s.id,
      bool_or(bs.settlement_status = 'lost') AS has_lost,
      bool_and(bs.settlement_status <> 'pending') AS all_settled,
      bool_and(bs.settlement_status = 'void') AS all_void,
      coalesce(exp(sum(ln(bs.odds_at_placement)) FILTER (WHERE bs.settlement_status <> 'void')),1) AS active_odds
    FROM affected a JOIN public.bet_slips s ON s.id = a.bet_slip_id
    JOIN public.bet_selections bs ON bs.bet_slip_id = s.id GROUP BY s.id
  )
  UPDATE public.bet_slips s SET
    status = CASE WHEN o.has_lost THEN 'lost' WHEN o.all_settled AND o.all_void THEN 'void'
                  WHEN o.all_settled THEN 'won' ELSE 'simulated' END,
    combined_odds = CASE WHEN o.all_settled AND NOT o.has_lost THEN o.active_odds ELSE s.combined_odds END,
    potential_return_htg = CASE WHEN o.all_settled AND NOT o.has_lost
                                THEN round(s.stake_htg * o.active_odds,2) ELSE s.potential_return_htg END,
    actual_return_htg = CASE WHEN o.has_lost THEN 0
                             WHEN o.all_settled AND o.all_void THEN s.stake_htg
                             WHEN o.all_settled THEN round(s.stake_htg * o.active_odds,2) ELSE 0 END,
    settled_at = CASE WHEN o.has_lost OR o.all_settled THEN now() ELSE NULL END
  FROM outcomes o WHERE s.id = o.id AND s.is_demo = true AND s.status = 'simulated';
  GET DIAGNOSTICS v_updated_slips = ROW_COUNT;

  RETURN jsonb_build_object('match_id',p_match_id,'match_status',p_final_status,
    'result_1x2',v_result,'updated_selections',v_updated_selections,
    'updated_slips',v_updated_slips,'demo_only',true);
END;
$$;

REVOKE ALL ON FUNCTION public.settle_demo_match(uuid,text,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_demo_match(uuid,text,integer,integer) TO service_role;
