"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = createClient();
    if (!supabase) {
      setMessage("Configure les variables Supabase pour activer la connexion.");
      return;
    }
    if (!email.trim() || !password) {
      setMessage("Entre ton adresse e-mail et ton mot de passe.");
      return;
    }

    setLoading(true);
    setMessage("");
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setLoading(false);

    if (error) {
      setMessage(error.message === "Invalid login credentials"
        ? "Adresse e-mail ou mot de passe incorrect. Vérifie aussi que l'adresse e-mail est confirmée dans Supabase."
        : error.message);
      return;
    }

    router.replace("/admin");
    router.refresh();
  }

  return <>
    <header className="topbar">
      <div className="shell nav">
        <Link className="brand" href="/">PARYAJ<span>TRANKIL</span></Link>
        <Link href="/" className="muted">← Retour</Link>
      </div>
    </header>
    <main className="shell page">
      <section className="panel form-wrap">
        <span className="eyebrow">Espace administrateur</span>
        <h1>Connexion</h1>
        <p className="muted">Connecte-toi avec l’adresse e-mail et le mot de passe du compte créé dans Supabase.</p>
        <form onSubmit={signIn}>
          <label htmlFor="email">Adresse e-mail</label>
          <input
            id="email"
            className="field"
            type="email"
            autoComplete="username"
            placeholder="nom@exemple.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
          <label htmlFor="password">Mot de passe</label>
          <input
            id="password"
            className="field"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <button className="btn" type="submit" style={{ width: "100%" }} disabled={loading}>
            {loading ? "Connexion…" : "Se connecter"}
          </button>
        </form>
        {message && <p role="alert" className="muted">{message}</p>}
        <div className="notice">Mode de test par e-mail et mot de passe. Les SMS ne sont pas encore configurés. Les paris et le portefeuille restent entièrement fictifs.</div>
      </section>
    </main>
  </>;
}
