"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { competitions, demoMatches, type Match } from "@/lib/demo-data";

type DashboardTicket = { id: string; stake_htg: number; combined_odds: number; potential_return_htg: number; actual_return_htg: number | null; status: string; created_at: string; bet_selections: { match_label_snapshot: string; selection_label_snapshot: string; odds_at_placement: number }[] };
type DashboardData = { balanceHtg: number; tickets: DashboardTicket[] };
const money = (value: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(value);

type Pick = {
  key: string;
  match: Match;
  label: string;
  odd: string;
  selectionId: string;
};

export default function HomePage() {
  const [league, setLeague] = useState("Tous");
  const [picks, setPicks] = useState<Pick[]>([]);
  const [stake, setStake] = useState("100");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [dashboardMessage, setDashboardMessage] = useState("Connecte-toi pour consulter ton solde et tes tickets.");

  const refreshDashboard = useCallback(async () => {
    try {
      const response = await fetch("/api/wallet", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) { setDashboard(null); setDashboardMessage(response.status === 401 ? "Connecte-toi pour consulter ton portefeuille et tes tickets." : data.error || "Tableau de bord indisponible."); return; }
      setDashboard({ balanceHtg: Number(data.balanceHtg ?? 0), tickets: data.tickets ?? [] });
      setDashboardMessage("");
    } catch { setDashboardMessage("Impossible de joindre le tableau de bord."); }
  }, []);

  useEffect(() => { void refreshDashboard(); }, [refreshDashboard]);

  const matches = useMemo(
    () => league === "Tous" ? demoMatches : demoMatches.filter((match) => match.league === league),
    [league],
  );
  const totalOdds = picks.reduce((total, pick) => total * Number(pick.odd), 1);
  const possibleWin = Number(stake || 0) * totalOdds;

  function toggle(match: Match, label: string, odd: string, index: number) {
    const key = match.id + label;
    setPicks((current) => current.some((pick) => pick.key === key)
      ? current.filter((pick) => pick.key !== key)
      : [...current.filter((pick) => pick.match.id !== match.id), {
          key, match, label, odd, selectionId: match.selectionIds[index],
        }]);
    setNotice("");
  }

  async function submitDemoBet() {
    const amount = Number(stake);
    if (!picks.length) {
      setNotice("Ajoute au moins une sélection à ton coupon.");
      return;
    }
    if (!Number.isFinite(amount) || amount < 25 || amount > 50000) {
      setNotice("La mise doit être comprise entre 25 et 50 000 HTG.");
      return;
    }

    setSubmitting(true);
    setNotice("Enregistrement du ticket de démonstration…");
    try {
      const response = await fetch("/api/bets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stakeHtg: amount,
          selectionIds: picks.map((pick) => pick.selectionId),
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 401) setNotice("Connecte-toi pour enregistrer ton ticket de démonstration.");
        else if (response.status === 503) setNotice("Configuration Supabase incomplète : le ticket n'a pas été enregistré.");
        else setNotice(result.error || "Impossible d'enregistrer ce ticket. Vérifie les sélections.");
        return;
      }
      setNotice(`Ticket de démonstration enregistré : ${result.betSlipId}. Aucun argent réel n'est engagé.`);
      setPicks([]);
      await refreshDashboard();
    } catch {
      setNotice("Connexion impossible. Le ticket n'a pas été enregistré.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <header className="topbar">
        <div className="shell nav">
          <Link className="brand" href="/">PARYAJ<span>TRANKIL</span></Link>
          <nav className="navlinks">
            <Link className="active" href="/">Accueil</Link>
            <a href="#matchs">Sports</a>
            <a href="#coupon">Mes tickets</a>
            <Link href="/wallet">Portefeuille</Link>
            <Link href="/login">Profil</Link>
          </nav>
          <div className="actions">
            <span className="wallet-pill">{dashboard ? `Démo · ${money(dashboard.balanceHtg)} HTG` : "Portefeuille démo"}</span>
            <Link className="btn secondary" href="/login">Connexion</Link>
          </div>
        </div>
      </header>

      <main className="shell">
        <section className="hero">
          <div className="hero-main">
            <span className="eyebrow">La passion du football</span>
            <h1>Le jeu commence<br />ici.</h1>
            <p>Retrouve tes compétitions préférées, compose ton coupon et découvre PARYAJTRANKIL en mode démonstration.</p>
            <a className="btn" href="#matchs" style={{ width: "fit-content" }}>Voir les matchs</a>
          </div>
          <div className="hero-side">
            <div>
              <span className="eyebrow">Portefeuille virtuel</span>
              <div className="balance">{dashboard ? `${money(dashboard.balanceHtg)} HTG` : "— HTG"}</div>
              <span className="muted" style={{ fontSize: 12 }}>Solde de démonstration uniquement</span>
            </div>
            <Link href="/wallet" className="muted" style={{ fontSize: 13 }}>Consulter le portefeuille →</Link>
          </div>
        </section>

        <div className="notice">DÉMO UNIQUEMENT : matchs et cotes fictifs, solde virtuel. Aucun dépôt, retrait ou pari en argent réel n'est disponible.</div>

        <section className="dashboard-panel" aria-label="Tableau de bord joueur">
          <div className="section-head"><h2>Mon espace joueur</h2><Link className="muted" href="/wallet">Gérer le portefeuille →</Link></div>
          {dashboard ? <div className="dashboard-grid">
            <article className="dashboard-card"><span className="eyebrow">Solde disponible · démo</span><div className="balance">{money(dashboard.balanceHtg)} HTG</div><Link className="btn" href="/wallet">Ajouter un crédit fictif</Link></article>
            <article className="dashboard-card"><div className="section-head" style={{ marginTop: 0 }}><strong>Mes derniers tickets</strong><Link className="muted" href="/wallet">Portefeuille →</Link></div>
              {!dashboard.tickets.length ? <p className="muted">Aucun ticket pour le moment. Sélectionne un match pour commencer.</p> : <div className="dashboard-tickets">{dashboard.tickets.map((ticket) => <div className="dashboard-ticket" key={ticket.id}><div><strong>{ticket.status === "simulated" ? "En attente" : ticket.status === "won" ? "Gagné" : ticket.status === "lost" ? "Perdu" : ticket.status === "void" ? "Annulé" : ticket.status}</strong><small>{ticket.bet_selections.length} sélection(s) · cote {Number(ticket.combined_odds).toFixed(2)}</small></div><div className="ticket-amount"><strong>{money(Number(ticket.stake_htg))} HTG</strong><small>Mise</small></div></div>)}</div>}
            </article>
          </div> : <div className="dashboard-guest"><p className="muted">{dashboardMessage}</p><Link className="btn secondary" href="/login">Se connecter</Link></div>}
        </section>

        <section id="matchs">
          <div className="section-head">
            <h2>Compétitions</h2>
            <span className="muted" style={{ fontSize: 12 }}>Football</span>
          </div>
          <div className="league-row">
            {competitions.map((competition) => (
              <button key={competition} className={`chip ${league === competition ? "selected" : ""}`} onClick={() => setLeague(competition)}>
                {competition}
              </button>
            ))}
          </div>

          <div className="section-head">
            <h2>Matchs à suivre</h2>
            <span className="muted" style={{ fontSize: 12 }}>Données fictives</span>
          </div>
          <div className="content-grid">
            <div className="match-list">
              {matches.length ? matches.map((match) => (
                <article className="match-card" key={match.id}>
                  <div className="match-meta">
                    <span>{match.league}</span>
                    <span className={match.status === "LIVE" ? "live" : ""}>
                      {match.status === "LIVE" ? `● EN DIRECT · ${match.minute}` : match.kickoff}
                    </span>
                  </div>
                  <div className="teams">
                    <span className="team">{match.home}</span>
                    <span className="versus">VS</span>
                    <span className="team">{match.away}</span>
                  </div>
                  <div className="odds">
                    {["1", "N", "2"].map((label, index) => {
                      const chosen = picks.some((pick) => pick.key === match.id + label);
                      const labelText = label === "1" ? "Domicile" : label === "N" ? "Nul" : "Extérieur";
                      return (
                        <button key={label} className={`odd ${chosen ? "chosen" : ""}`} onClick={() => toggle(match, label, match.odds[index], index)}>
                          <small>{labelText}</small>
                          <strong>{match.odds[index]}</strong>
                        </button>
                      );
                    })}
                  </div>
                </article>
              )) : <div className="empty">Aucun match fictif dans cette compétition pour le moment.</div>}
            </div>

            <aside className="slip" id="coupon">
              <h3>Mon coupon <span className="muted">({picks.length})</span></h3>
              {!picks.length ? <div className="slip-empty">Sélectionne une cote dans un match pour commencer ton coupon.</div> : picks.map((pick) => (
                <div className="slip-item" key={pick.key}>
                  <button aria-label="Retirer" onClick={() => setPicks((current) => current.filter((item) => item.key !== pick.key))}>×</button>
                  <strong>{pick.match.home} – {pick.match.away}</strong>
                  <span className="muted">{pick.label === "1" ? "Domicile" : pick.label === "N" ? "Match nul" : "Extérieur"} · cote {pick.odd}</span>
                </div>
              ))}
              <label className="muted" style={{ fontSize: 12 }} htmlFor="stake">Mise virtuelle (HTG)</label>
              <input id="stake" className="field" type="number" min="25" max="50000" value={stake} onChange={(event) => setStake(event.target.value)} />
              <div className="slip-total"><span>Cote totale</span><strong>{picks.length ? totalOdds.toFixed(2) : "—"}</strong></div>
              <div className="slip-total">
                <span>Gain potentiel fictif</span>
                <strong style={{ color: "var(--gold)" }}>{picks.length ? possibleWin.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " HTG" : "—"}</strong>
              </div>
              <button className="btn" style={{ width: "100%" }} onClick={submitDemoBet} disabled={submitting}>
                {submitting ? "Enregistrement…" : "Enregistrer le ticket démo"}
              </button>
              {notice && <p className="muted" role="status" style={{ fontSize: 12, lineHeight: 1.5 }}>{notice}</p>}
            </aside>
          </div>
        </section>
      </main>

      <footer className="shell footer">
        PARYAJTRANKIL · Prototype en développement. Rencontres, scores, cotes et soldes fictifs. Les fonctions d'argent réel restent désactivées.<br />© 2026 PARYAJTRANKIL
      </footer>
      <nav className="mobile-nav">
        <a className="active" href="/">⌂ Accueil</a>
        <a href="#matchs">⚽ Sports</a>
        <a href="#coupon">▤ Coupon</a>
        <Link href="/wallet">◈ Portefeuille</Link>
        <Link href="/login">◎ Profil</Link>
      </nav>
    </>
  );
}
