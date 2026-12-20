import { NextResponse } from "next/server";
import { createClient as createSupabaseAdmin } from "@supabase/supabase-js";
import { createClient as createSupabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const userClient = await createSupabaseServer();
  if (!userClient) return NextResponse.json({ error: "Supabase n'est pas configuré." }, { status: 503 });

  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Connexion requise." }, { status: 401 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return NextResponse.json({ error: "Configuration serveur incomplète." }, { status: 503 });

  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }

  const payload = body as { stakeHtg?: unknown; selectionIds?: unknown; idempotencyKey?: unknown };
  const stake = Number(payload.stakeHtg);
  const selectionIds = payload.selectionIds;
  const idempotencyKey = payload.idempotencyKey;

  if (!Number.isFinite(stake) || stake < 25 || stake > 50000 || Math.round(stake * 100) !== stake * 100)
    return NextResponse.json({ error: "La mise doit être comprise entre 25 et 50 000 HTG." }, { status: 400 });
  if (!Array.isArray(selectionIds) || selectionIds.length < 1 || selectionIds.length > 20 || !selectionIds.every((id) => typeof id === "string" && UUID_RE.test(id)))
    return NextResponse.json({ error: "Sélections invalides." }, { status: 400 });
  if (typeof idempotencyKey !== "string" || !UUID_RE.test(idempotencyKey))
    return NextResponse.json({ error: "Identifiant de requête invalide." }, { status: 400 });

  const admin = createSupabaseAdmin(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await admin.rpc("place_demo_bet", {
    p_user_id: user.id, p_selection_ids: selectionIds, p_stake_htg: stake, p_idempotency_key: idempotencyKey,
  });
  if (error) {
    const known = ["SELECTION_UNAVAILABLE_OR_CLOSED", "ONE_SELECTION_PER_MATCH_ONLY", "INVALID_STAKE", "INVALID_SELECTIONS", "DUPLICATE_SELECTION", "IDEMPOTENCY_KEY_REUSED", "INSUFFICIENT_DEMO_BALANCE"];
    const code = known.find((item) => error.message.includes(item));
    return NextResponse.json({ error: code ?? "Le serveur n'a pas pu enregistrer le ticket." }, { status: code === "INSUFFICIENT_DEMO_BALANCE" ? 409 : 422 });
  }
  return NextResponse.json({
    betSlipId: data.bet_slip_id, status: data.status, stakeHtg: data.stake_htg,
    combinedOdds: data.combined_odds, potentialReturnHtg: data.potential_return_htg, balanceHtg: data.balance_htg,
    replayed: data.replayed, demo: true,
  });
}
