"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Transaction = { id: string; transaction_type: string; amount_htg: number; note: string | null; created_at: string };
type WalletData = { balanceHtg: number; transactions: Transaction[]; demo: true };
const money = (value: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(value);
const labels: Record<string, string> = {
  demo_credit: "Crédit fictif", demo_debit: "Débit fictif", demo_prize: "Gain / remboursement fictif", adjustment: "Ajustement",
};

export default function WalletPage() {
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [amount, setAmount] = useState("500");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const response = await fetch("/api/wallet", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Chargement impossible.");
    setWallet(data);
  }, []);

  useEffect(() => { refresh().catch((e: Error) => setError(e.message)); }, [refresh]);

  async function transact(action: "topup" | "withdraw") {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/wallet", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, amountHtg: Number(amount), idempotencyKey: crypto.randomUUID() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Opération refusée.");
      setMessage(action === "topup" ? "Crédit fictif ajouté au portefeuille." : "Retrait fictif enregistré.");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Une erreur est survenue."); }
    finally { setBusy(false); }
  }

  return <>
    <header className="topbar"><div className="shell nav"><Link className="brand" href="/">PARYAJ<span>TRANKIL</span></Link><Link href="/" className="muted">← Accueil</Link></div></header>
    <main className="shell page"><section className="panel">
      <span className="eyebrow">Portefeuille de démonstration</span>
      <h1>Mon portefeuille</h1>
      <div className="balance">{wallet ? `${money(wallet.balanceHtg)} HTG` : "Chargement…"}</div>
      <p className="muted">Solde calculé à partir du registre des transactions. Aucune valeur monétaire réelle.</p>
      <div className="notice">Les crédits et retraits ci-dessous sont entièrement fictifs. MonCash, NatCash, les cartes et les virements ne sont pas connectés.</div>
      <h2>Simuler une opération</h2>
      <label htmlFor="wallet-amount" className="muted">Montant en HTG (maximum 50 000)</label>
      <input id="wallet-amount" className="field" type="number" min="0.01" max="50000" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <div className="actions" style={{ flexWrap: "wrap" }}>
        <button className="btn" disabled={busy} onClick={() => transact("topup")}>{busy ? "Traitement…" : "Ajouter un crédit fictif"}</button>
        <button className="btn secondary" disabled={busy} onClick={() => transact("withdraw")}>Simuler un retrait</button>
      </div>
      {message && <p className="muted" role="status">{message}</p>}
      {error && <p style={{ color: "#f16c72" }} role="alert">{error}</p>}
      <div className="section-head"><h2>Historique des transactions</h2><span className="muted">50 dernières</span></div>
      {!wallet?.transactions.length ? <div className="empty">Aucune transaction pour le moment. Ajoute un crédit fictif pour commencer les essais.</div> :
        <div style={{ display: "grid", gap: 10 }}>{wallet.transactions.map((tx) => <article key={tx.id} className="match-card" style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
          <div><strong>{labels[tx.transaction_type] ?? tx.transaction_type}</strong><div className="muted" style={{ fontSize: 12, marginTop: 5 }}>{tx.note ?? "Transaction de démonstration"} · {new Date(tx.created_at).toLocaleString("fr-FR")}</div></div>
          <strong style={{ color: tx.transaction_type === "demo_debit" ? "#f16c72" : "#35c78a", whiteSpace: "nowrap" }}>{tx.transaction_type === "demo_debit" ? "−" : "+"}{money(Number(tx.amount_htg))} HTG</strong>
        </article>)}</div>}
    </section></main>
  </>;
}
