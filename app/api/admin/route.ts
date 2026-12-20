import { NextResponse } from "next/server";
import { createClient as createSupabaseAdmin } from "@supabase/supabase-js";
import { createClient as createSupabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const jsonError = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

async function getAdminContext() {
  const userClient = await createSupabaseServer();
  if (!userClient) return { error: jsonError("Supabase n'est pas configuré.", 503) };
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return { error: jsonError("Connexion requise.", 401) };
  // Role read from the protected profile row, never from request data or user metadata.
  const { data: profile, error: profileError } = await userClient.from("profiles")
    .select("account_role").eq("id", user.id).maybeSingle();
  if (profileError) return { error: jsonError("Vérification des droits impossible.", 503) };
  if (profile?.account_role !== "admin") return { error: jsonError("Accès administrateur refusé.", 403) };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return { error: jsonError("Configuration serveur incomplète.", 503) };
  const admin = createSupabaseAdmin(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  return { admin, user };
}

async function audit(admin: any, actorId: string, action: string, entityType: string, entityId: string | null, details: Record<string, unknown> = {}) {
  await admin.from("admin_audit_logs").insert({ actor_id: actorId, action, entity_type: entityType, entity_id: entityId, details });
}

export async function GET() {
  const ctx = await getAdminContext();
  if ("error" in ctx) return ctx.error;
  const { admin } = ctx;
  const [competitions, matches, profiles, slips, transactions, auditLogs, usersCount, matchesCount, slipsCount] = await Promise.all([
    admin.from("competitions").select("id,name,country,is_active").order("name"),
    admin.from("matches").select("id,competition_id,home_team,away_team,kickoff_at,status,home_score,away_score,is_demo,competitions(name),markets(id,label,market_type,is_open,market_selections(id,selection_label,odds,is_active))").eq("is_demo", true).order("kickoff_at", { ascending: false }).limit(100),
    admin.from("profiles").select("id,full_name,phone,email,account_role,identity_verified,created_at").order("created_at", { ascending: false }).limit(100),
    admin.from("bet_slips").select("id,user_id,slip_type,stake_htg,combined_odds,potential_return_htg,actual_return_htg,status,created_at,bet_selections(match_label_snapshot,selection_label_snapshot,settlement_status)").eq("is_demo", true).order("created_at", { ascending: false }).limit(100),
    admin.from("wallet_transactions").select("id,user_id,transaction_type,amount_htg,note,created_at").eq("is_demo", true).order("created_at", { ascending: false }).limit(50),
    admin.from("admin_audit_logs").select("id,actor_id,action,entity_type,entity_id,details,created_at").order("created_at", { ascending: false }).limit(30),
    admin.from("profiles").select("id", { count: "exact", head: true }),
    admin.from("matches").select("id", { count: "exact", head: true }).eq("is_demo", true),
    admin.from("bet_slips").select("id", { count: "exact", head: true }).eq("is_demo", true),
  ]);
  const failed = [competitions, matches, profiles, slips, transactions, auditLogs].find((r) => r.error);
  if (failed?.error) return jsonError("Impossible de charger les données administratives.", 500);
  const profileMap = new Map((profiles.data ?? []).map((p: any) => [p.id, p]));
  const tickets = (slips.data ?? []).map((s: any) => ({ ...s, player: profileMap.get(s.user_id) ?? null }));
  return NextResponse.json({
    competitions: competitions.data ?? [], matches: matches.data ?? [], players: profiles.data ?? [], tickets,
    transactions: (transactions.data ?? []).map((t: any) => ({ ...t, player: profileMap.get(t.user_id) ?? null })),
    auditLogs: auditLogs.data ?? [],
    stats: { players: usersCount.count ?? 0, matches: matchesCount.count ?? 0, tickets: slipsCount.count ?? 0 },
    demo: true,
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const ctx = await getAdminContext();
  if ("error" in ctx) return ctx.error;
  const { admin, user } = ctx;
  let body: any;
  try { body = await request.json(); } catch { return jsonError("Corps JSON invalide."); }
  if (!body || typeof body !== "object" || typeof body.action !== "string") return jsonError("Action invalide.");

  if (body.action === "create_match") {
    const { competitionId, homeTeam, awayTeam, kickoffAt } = body;
    if (!UUID_RE.test(String(competitionId)) || typeof homeTeam !== "string" || typeof awayTeam !== "string" || !homeTeam.trim() || !awayTeam.trim() || homeTeam.length > 80 || awayTeam.length > 80 || !Number.isFinite(Date.parse(kickoffAt))) return jsonError("Informations du match invalides.");
    const { data: match, error } = await admin.from("matches").insert({ competition_id: competitionId, home_team: homeTeam.trim(), away_team: awayTeam.trim(), kickoff_at: new Date(kickoffAt).toISOString(), status: "scheduled", is_demo: true }).select("id").single();
    if (error || !match) return jsonError("Création du match impossible.", 422);
    const { data: market, error: marketError } = await admin.from("markets").insert({ match_id: match.id, market_type: "1x2", label: "Résultat du match", is_open: false, is_demo: true }).select("id").single();
    if (marketError || !market) return jsonError("Match créé, mais le marché initial n'a pas pu être créé.", 500);
    const { error: selectionError } = await admin.from("market_selections").insert([
      { market_id: market.id, selection_label: "1", odds: 2.5, is_active: true },
      { market_id: market.id, selection_label: "N", odds: 3.0, is_active: true },
      { market_id: market.id, selection_label: "2", odds: 2.5, is_active: true },
    ]);
    if (selectionError) return jsonError("Match créé, mais les sélections initiales sont incomplètes.", 500);
    await audit(admin, user.id, "create_match", "match", match.id, { homeTeam, awayTeam, demo: true });
    return NextResponse.json({ ok: true, matchId: match.id, demo: true });
  }

  if (body.action === "update_match") {
    const { matchId, status, homeScore, awayScore } = body;
    if (!UUID_RE.test(String(matchId)) || !["scheduled", "live", "postponed", "finished", "cancelled"].includes(status)) return jsonError("Données de match invalides.");
    let result: unknown;
    if (status === "finished" || status === "cancelled") {
      const home: number | null = status === "finished" ? Number(homeScore) : null;
      const away: number | null = status === "finished" ? Number(awayScore) : null;
      if (status === "finished" && (home === null || away === null || !Number.isInteger(home) || !Number.isInteger(away) || home < 0 || away < 0 || home > 99 || away > 99)) return jsonError("Score final invalide.");
      const { data, error } = await admin.rpc("settle_demo_match", { p_match_id: matchId, p_final_status: status, p_home_score: home, p_away_score: away });
      if (error) return jsonError(error.message.includes("MATCH_ALREADY_SETTLED") ? "Ce match est déjà réglé." : "Le règlement du match a échoué.", 422);
      result = data;
    } else {
      const { data: currentMatch, error: currentError } = await admin.from("matches").select("id,status").eq("id", matchId).eq("is_demo", true).maybeSingle();
      if (currentError || !currentMatch) return jsonError("Match de démonstration introuvable.", 404);
      if (["finished", "cancelled"].includes(currentMatch.status)) return jsonError("Un match déjà réglé ne peut pas être rouvert.", 409);
      const { data, error } = await admin.from("matches").update({ status }).eq("id", matchId).eq("is_demo", true).select("id,status").maybeSingle();
      if (error || !data) return jsonError("Mise à jour du match impossible.", 422);
      result = data;
    }
    await audit(admin, user.id, status === "finished" || status === "cancelled" ? "settle_match" : "update_match", "match", matchId, { status, homeScore: homeScore ?? null, awayScore: awayScore ?? null, demo: true });
    return NextResponse.json({ ok: true, result, demo: true });
  }

  if (body.action === "update_odds") {
    const { selectionId, odds } = body;
    const value = Number(odds);
    if (!UUID_RE.test(String(selectionId)) || !Number.isFinite(value) || value <= 1 || value > 1000 || Math.round(value * 100) !== value * 100) return jsonError("Cote invalide. Elle doit être supérieure à 1,00 et inférieure ou égale à 1 000,00.");
    const { data: selected, error: selectedError } = await admin.from("market_selections").select("id,market_id").eq("id", selectionId).maybeSingle();
    if (selectedError || !selected) return jsonError("Sélection introuvable.", 404);
    const { data: market, error: marketError } = await admin.from("markets").select("id,is_demo,match_id").eq("id", selected.market_id).maybeSingle();
    if (marketError || !market || market.is_demo !== true) return jsonError("Cette cote ne fait pas partie d'un marché de démonstration.", 403);
    const { data: parentMatch } = await admin.from("matches").select("id,is_demo,status").eq("id", market.match_id).maybeSingle();
    if (!parentMatch || parentMatch.is_demo !== true) return jsonError("Ce match n'est pas un match de démonstration.", 403);
    if (["finished", "cancelled"].includes(parentMatch.status)) return jsonError("Les cotes d'un match déjà réglé ne peuvent plus être modifiées.", 409);
    const { data, error } = await admin.from("market_selections").update({ odds: value }).eq("id", selectionId).select("id,odds,market_id").maybeSingle();
    if (error || !data) return jsonError("Modification de la cote impossible.", 422);
    await audit(admin, user.id, "update_odds", "market_selection", selectionId, { odds: value, demo: true });
    return NextResponse.json({ ok: true, odds: data.odds, demo: true });
  }

  if (body.action === "toggle_market") {
    const { marketId, isOpen } = body;
    if (!UUID_RE.test(String(marketId)) || typeof isOpen !== "boolean") return jsonError("Paramètres du marché invalides.");
    const { data: currentMarket } = await admin.from("markets").select("id,match_id").eq("id", marketId).eq("is_demo", true).maybeSingle();
    if (!currentMarket) return jsonError("Marché de démonstration introuvable.", 404);
    const { data: parentMatch } = await admin.from("matches").select("id,status").eq("id", currentMarket.match_id).eq("is_demo", true).maybeSingle();
    if (!parentMatch || ["finished", "cancelled"].includes(parentMatch.status)) return jsonError("Le marché d'un match réglé ne peut plus être modifié.", 409);
    const { data, error } = await admin.from("markets").update({ is_open: isOpen }).eq("id", marketId).eq("is_demo", true).select("id,is_open").maybeSingle();
    if (error || !data) return jsonError("Modification du marché impossible.", 422);
    await audit(admin, user.id, "toggle_market", "market", marketId, { isOpen, demo: true });
    return NextResponse.json({ ok: true, isOpen: data.is_open, demo: true });
  }

  if (body.action === "set_user_role") {
    const { userId, role } = body;
    if (!UUID_RE.test(String(userId)) || !["user", "agent"].includes(role)) return jsonError("Rôle invalide.");
    const { data: targetProfile, error: targetError } = await admin.from("profiles").select("id,account_role").eq("id", userId).maybeSingle();
    if (targetError || !targetProfile) return jsonError("Compte introuvable.", 404);
    if (targetProfile.account_role === "admin") return jsonError("Le rôle d'un administrateur ne peut pas être modifié depuis cette interface.", 403);
    const { data, error } = await admin.from("profiles").update({ account_role: role }).eq("id", userId).select("id,account_role").maybeSingle();
    if (error || !data) return jsonError("Modification du rôle impossible.", 422);
    await audit(admin, user.id, "set_user_role", "profile", userId, { role });
    return NextResponse.json({ ok: true, role: data.account_role, demo: true });
  }

  return jsonError("Action administrative inconnue.");
}
