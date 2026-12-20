import { NextResponse } from "next/server";
import { createClient as createSupabaseAdmin } from "@supabase/supabase-js";
import { createClient as createSupabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function getClients() {
  const userClient = await createSupabaseServer();
  if (!userClient) return { error: NextResponse.json({ error: "Supabase n'est pas configuré." }, { status: 503 }) };
  const { data: { user }, error } = await userClient.auth.getUser();
  if (error || !user) return { error: NextResponse.json({ error: "Connexion requise." }, { status: 401 }) };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return { error: NextResponse.json({ error: "Configuration serveur incomplète." }, { status: 503 }) };
  const admin = createSupabaseAdmin(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  return { user, admin };
}

export async function GET() {
  const ctx = await getClients();
  if ("error" in ctx) return ctx.error;
  const [{ data: balance, error: balanceError }, { data: transactions, error: historyError }, { data: tickets, error: ticketsError }] = await Promise.all([
    ctx.admin.rpc("demo_wallet_balance", { p_user_id: ctx.user.id }),
    ctx.admin.from("wallet_transactions").select("id,transaction_type,amount_htg,note,created_at")
      .eq("user_id", ctx.user.id).eq("is_demo", true).order("created_at", { ascending: false }).limit(50),
    ctx.admin.from("bet_slips").select("id,stake_htg,combined_odds,potential_return_htg,actual_return_htg,status,created_at,bet_selections(match_label_snapshot,selection_label_snapshot,odds_at_placement)")
      .eq("user_id", ctx.user.id).eq("is_demo", true).order("created_at", { ascending: false }).limit(5),
  ]);
  if (balanceError || historyError || ticketsError) return NextResponse.json({ error: "Impossible de charger le tableau de bord." }, { status: 500 });
  return NextResponse.json({ balanceHtg: Number(balance ?? 0), transactions: transactions ?? [], tickets: tickets ?? [], demo: true });
}

export async function POST(request: Request) {
  const ctx = await getClients();
  if ("error" in ctx) return ctx.error;
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }
  const payload = body as { action?: unknown; amountHtg?: unknown; idempotencyKey?: unknown };
  const amount = Number(payload.amountHtg);
  if (payload.action !== "topup" && payload.action !== "withdraw")
    return NextResponse.json({ error: "Opération inconnue." }, { status: 400 });
  if (!Number.isFinite(amount) || amount <= 0 || amount > 50000 || Math.round(amount * 100) !== amount * 100)
    return NextResponse.json({ error: "Le montant doit être compris entre 0,01 et 50 000 HTG." }, { status: 400 });
  if (typeof payload.idempotencyKey !== "string" || !UUID_RE.test(payload.idempotencyKey))
    return NextResponse.json({ error: "Identifiant de requête invalide." }, { status: 400 });

  const functionName = payload.action === "topup" ? "demo_wallet_topup" : "demo_wallet_withdraw";
  const { data, error } = await ctx.admin.rpc(functionName, {
    p_user_id: ctx.user.id, p_amount_htg: amount, p_idempotency_key: payload.idempotencyKey,
  });
  if (error) {
    const known = ["INSUFFICIENT_DEMO_BALANCE", "INVALID_AMOUNT", "IDEMPOTENCY_KEY_REUSED"];
    const code = known.find((item) => error.message.includes(item));
    const status = code === "INSUFFICIENT_DEMO_BALANCE" ? 409 : 422;
    return NextResponse.json({ error: code ?? "L'opération n'a pas pu être enregistrée." }, { status });
  }
  return NextResponse.json({ transactionId: data.transaction_id, balanceHtg: Number(data.balance_htg), replayed: data.replayed, demo: true });
}
