"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

type AdminData = {
  competitions: any[]; matches: any[]; players: any[]; tickets: any[]; transactions: any[]; auditLogs: any[];
  stats: { players: number; matches: number; tickets: number }; demo: true;
};
const money = (v: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(Number(v ?? 0));
const date = (v: string) => new Date(v).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const statusLabel: Record<string, string> = { scheduled: "Programmé", live: "En direct", postponed: "Reporté", finished: "Terminé", cancelled: "Annulé", simulated: "En attente", won: "Gagné", lost: "Perdu", void: "Remboursé" };

export default function AdminPage() {
  const [data, setData] = useState<AdminData | null>(null);
  const [tab, setTab] = useState("matches");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [competitionId, setCompetitionId] = useState("");
  const [homeTeam, setHomeTeam] = useState("");
  const [awayTeam, setAwayTeam] = useState("");
  const [kickoffAt, setKickoffAt] = useState("");

  const refresh = useCallback(async () => {
    const res = await fetch("/api/admin", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "Chargement impossible.");
    setData(json);
    if (!competitionId && json.competitions?.[0]) setCompetitionId(json.competitions[0].id);
  }, [competitionId]);
  useEffect(() => { refresh().catch((e: Error) => setError(e.message)); }, [refresh]);

  async function act(payload: Record<string, unknown>, success: string) {
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Opération refusée.");
      setMessage(success); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Une erreur est survenue."); }
    finally { setBusy(false); }
  }

  async function createMatch(e: FormEvent) {
    e.preventDefault();
    if (!kickoffAt) return setError("Choisis la date et l'heure du match.");
    await act({ action: "create_match", competitionId, homeTeam, awayTeam, kickoffAt }, "Match de démonstration créé avec son marché 1/N/2 fermé.");
    setHomeTeam(""); setAwayTeam(""); setKickoffAt("");
  }

  return <>
    <header className="topbar"><div className="shell nav"><Link className="brand" href="/">PARYAJ<span>TRANKIL</span></Link><div className="actions"><span className="wallet-pill">ADMIN · DÉMO</span><Link href="/" className="muted">← Site</Link></div></div></header>
    <main className="shell page admin-page">
      <div className="admin-heading"><div><span className="eyebrow">Centre de contrôle</span><h1>Administration</h1><p className="muted">Gestion des données de démonstration. Aucun pari ni paiement réel.</p></div><button className="btn secondary" disabled={busy} onClick={() => refresh().catch((e: Error) => setError(e.message))}>↻ Actualiser</button></div>
      {error && <div className="admin-alert error" role="alert">{error}</div>}{message && <div className="admin-alert success" role="status">{message}</div>}
      {!data ? <section className="panel">Chargement du centre d'administration…</section> : <>
        <div className="admin-stats">
          <article className="panel"><small>Comptes</small><strong>{data.stats.players}</strong></article>
          <article className="panel"><small>Matchs démo</small><strong>{data.stats.matches}</strong></article>
          <article className="panel"><small>Tickets démo</small><strong>{data.stats.tickets}</strong></article>
        </div>
        <nav className="admin-tabs" aria-label="Sections administratives">
          {[ ["matches", "Matchs & cotes"], ["players", "Joueurs & agents"], ["tickets", "Tickets"], ["audit", "Journal d'activité"] ].map(([id, label]) => <button key={id} className={`chip ${tab === id ? "selected" : ""}`} onClick={() => setTab(id)}>{label}</button>)}
        </nav>
        {tab === "matches" && <>
          <section className="panel admin-create"><div className="section-head"><h2>Ajouter un match</h2><span className="muted">Marché 1/N/2 créé fermé</span></div>
            <form onSubmit={createMatch} className="admin-form">
              <label>Compétition<select className="field" value={competitionId} onChange={(e) => setCompetitionId(e.target.value)} required>{data.competitions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label>Équipe domicile<input className="field" value={homeTeam} onChange={(e) => setHomeTeam(e.target.value)} maxLength={80} required /></label>
              <label>Équipe extérieure<input className="field" value={awayTeam} onChange={(e) => setAwayTeam(e.target.value)} maxLength={80} required /></label>
              <label>Date et heure<input className="field" type="datetime-local" value={kickoffAt} onChange={(e) => setKickoffAt(e.target.value)} required /></label>
              <button className="btn" disabled={busy || !competitionId}>Créer le match</button>
            </form>
          </section>
          <div className="admin-list">{data.matches.map((match) => <MatchCard key={match.id} match={match} busy={busy} act={act} />)}{!data.matches.length && <div className="empty">Aucun match.</div>}</div>
        </>}
        {tab === "players" && <section className="panel"><div className="section-head"><h2>Comptes joueurs et agents</h2><span className="muted">100 derniers</span></div>
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Compte</th><th>Téléphone</th><th>Rôle</th><th>Identité</th><th>Créé le</th><th>Action</th></tr></thead><tbody>{data.players.map((p) => <tr key={p.id}><td><strong>{p.full_name || "Sans nom"}</strong><small>{p.email || p.id.slice(0, 8)}</small></td><td>{p.phone || "—"}</td><td><span className="role-tag">{p.account_role}</span></td><td>{p.identity_verified ? "Vérifiée" : "Non vérifiée"}</td><td>{date(p.created_at)}</td><td>{p.account_role === "admin" ? "—" : <select className="field compact" value={p.account_role} disabled={busy} onChange={(e) => act({ action: "set_user_role", userId: p.id, role: e.target.value }, "Rôle du compte mis à jour.")}><option value="user">Joueur</option><option value="agent">Agent</option></select>}</td></tr>)}</tbody></table></div>
        </section>}
        {tab === "tickets" && <section className="panel"><div className="section-head"><h2>Tickets récents</h2><span className="muted">100 derniers</span></div>
          <div className="admin-list">{data.tickets.map((t) => <article className="admin-ticket" key={t.id}><div><strong>{t.player?.full_name || t.user_id.slice(0, 8)}</strong><small>{date(t.created_at)} · {t.slip_type === "multiple" ? "Combiné" : "Simple"}</small><small>{(t.bet_selections ?? []).map((s: any) => `${s.match_label_snapshot || "Match"}: ${s.selection_label_snapshot} (${statusLabel[s.settlement_status] || s.settlement_status})`).join(" · ")}</small></div><div className="admin-ticket-values"><b>{money(Number(t.stake_htg))} HTG</b><span>{statusLabel[t.status] || t.status}</span><small>Cote {Number(t.combined_odds).toFixed(2)}</small></div></article>)}{!data.tickets.length && <div className="empty">Aucun ticket pour le moment.</div>}</div>
        </section>}
        {tab === "audit" && <section className="panel"><div className="section-head"><h2>Journal d'activité</h2><span className="muted">30 dernières actions</span></div><div className="admin-list">{data.auditLogs.map((log) => <article className="admin-audit" key={log.id}><div><strong>{log.action}</strong><small>{log.entity_type} · {log.entity_id || "—"}</small></div><time>{date(log.created_at)}</time></article>)}{!data.auditLogs.length && <div className="empty">Aucune action enregistrée.</div>}</div></section>}
      </>}
      <div className="notice">Console réservée aux administrateurs. Les comptes agents ne peuvent pas accéder à cette page. Les opérations de règlement et les portefeuilles restent en mode démo.</div>
    </main>
  </>;
}

function MatchCard({ match, busy, act }: { match: any; busy: boolean; act: (payload: Record<string, unknown>, success: string) => Promise<void> }) {
  const [status, setStatus] = useState(match.status);
  const [homeScore, setHomeScore] = useState(String(match.home_score ?? 0));
  const [awayScore, setAwayScore] = useState(String(match.away_score ?? 0));
  const [odds, setOdds] = useState<Record<string, string>>({});
  const finished = match.status === "finished" || match.status === "cancelled";
  return <article className="panel admin-match">
    <div className="admin-match-head"><div><span className="eyebrow">{match.competitions?.name || "Compétition"}</span><h3>{match.home_team} <span>—</span> {match.away_team}</h3><small>{date(match.kickoff_at)} · {statusLabel[match.status] || match.status}</small></div>{match.is_demo && <span className="role-tag">DÉMO</span>}</div>
    <div className="admin-match-controls"><label>Statut<select className="field compact" value={status} disabled={busy || finished} onChange={(e) => setStatus(e.target.value)}><option value="scheduled">Programmé</option><option value="live">En direct</option><option value="postponed">Reporté</option><option value="finished">Terminé</option><option value="cancelled">Annulé</option></select></label>
      {status === "finished" && <><label>Score domicile<input className="field compact score" type="number" min="0" max="99" value={homeScore} onChange={(e) => setHomeScore(e.target.value)} /></label><label>Score extérieur<input className="field compact score" type="number" min="0" max="99" value={awayScore} onChange={(e) => setAwayScore(e.target.value)} /></label></>}
      <button className="btn" disabled={busy || finished} onClick={() => act({ action: "update_match", matchId: match.id, status, homeScore: Number(homeScore), awayScore: Number(awayScore) }, status === "finished" || status === "cancelled" ? "Match réglé et tickets de démonstration traités." : "Statut du match actualisé.")}>{status === "finished" || status === "cancelled" ? "Régler le match" : "Enregistrer"}</button>
    </div>
    {(match.markets ?? []).map((market: any) => <div className="admin-market" key={market.id}><div className="admin-market-head"><strong>{market.label}</strong><button className="chip" disabled={busy || finished} onClick={() => act({ action: "toggle_market", marketId: market.id, isOpen: !market.is_open }, market.is_open ? "Marché fermé." : "Marché ouvert.")}>{market.is_open ? "Fermer le marché" : "Ouvrir le marché"}</button></div><div className="admin-odds">{(market.market_selections ?? []).map((selection: any) => <label key={selection.id}>{selection.selection_label}<input className="field compact" type="number" min="1.01" max="1000" step="0.01" value={odds[selection.id] ?? String(selection.odds)} onChange={(e) => setOdds((old) => ({ ...old, [selection.id]: e.target.value }))} /><button className="btn secondary" disabled={busy || finished} onClick={() => act({ action: "update_odds", selectionId: selection.id, odds: Number(odds[selection.id] ?? selection.odds) }, "Cote mise à jour.")}>OK</button></label>)}</div></div>)}
  </article>;
}
