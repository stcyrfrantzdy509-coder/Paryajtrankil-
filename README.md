# PARYAJTRANKIL

Prototype mobile-first de plateforme football en mode **démonstration**.

## Stack
- Next.js App Router + TypeScript
- React
- Supabase (`@supabase/ssr`, `@supabase/supabase-js`)

## Inclus
- Accueil responsive, compétitions et matchs fictifs
- Sélection des cotes 1 / N / 2 et coupon interactif
- Calcul local de cote totale et gain potentiel fictif
- RPC PostgreSQL atomique pour créer un ticket démo, avec validation serveur des cotes, des matchs et des limites
- Route serveur qui authentifie le joueur et appelle le moteur avec une clé privilégiée gardée côté serveur
- Protection contre les doubles soumissions avec une clé d’idempotence
- Portefeuille virtuel en HTG
- Connexion temporaire par e-mail et mot de passe (SMS non configuré)
- Clients Supabase navigateur et serveur

## Démarrer
1. Installer Node.js 20.9 ou supérieur.
2. Copier `.env.example` vers `.env.local`.
3. Renseigner `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
4. Ajouter `SUPABASE_SERVICE_ROLE_KEY` dans `.env.local` (côté serveur uniquement).
5. Exécuter `npm install`, puis `npm run dev`.
6. Ouvrir http://localhost:3000.

## Sécurité
- Ne jamais placer une clé `service_role`, une clé secrète Supabase ou une clé fournisseur dans une variable `NEXT_PUBLIC_*`.
- `API_FOOTBALL_KEY` doit rester côté serveur.
- Les matchs et cotes sont fictifs et le portefeuille est virtuel.
- Aucun dépôt, retrait ou pari en argent réel n'est implémenté.
- L'authentification SMS exige un fournisseur SMS configuré dans Supabase.
- Les rôles agent et administrateur doivent être attribués uniquement côté serveur.
- La clé `SUPABASE_SERVICE_ROLE_KEY` ne doit jamais être publiée, commitée ou utilisée dans le navigateur.
- Le moteur actuel enregistre uniquement des tickets de démonstration ; il ne débite aucun portefeuille et ne permet aucun pari réel.
- Les migrations incluses sont incrémentales et supposent que le schéma de base PARYAJTRANKIL existe déjà dans le projet Supabase.

## État
Le frontend initial est enrichi avec un moteur de création de tickets de démonstration raccordé à Supabase. Le règlement automatisé, les données API-Football, le portefeuille de démonstration persistant, les tests automatisés et le déploiement restent à effectuer.

## Règlement des tickets (simulation uniquement)

La migration `20261220000300_demo_bet_settlement.sql` ajoute le statut de règlement de chaque sélection, le montant de retour simulé et la fonction serveur `settle_demo_match`.

- Match terminé : résultat 1/N/2 calculé depuis le score final.
- Match annulé : les sélections concernées sont marquées `void`.
- Ticket combiné : une sélection perdante fait perdre le ticket ; une sélection annulée est retirée du calcul des cotes restantes ; si toutes les sélections sont annulées, la mise est retournée dans le champ de simulation.
- Les matchs reportés ne sont pas réglés automatiquement.
- La fonction est réservée au rôle serveur `service_role` ; ne jamais exposer la clé `service_role` dans le navigateur.

Ce mécanisme ne crédite aucun portefeuille et ne déclenche aucun paiement réel. Il ne couvre pour le moment que les marchés 1/N/2. Les autres marchés nécessiteront leurs propres règles de règlement.

## Portefeuille de démonstration (v4)

- Le solde HTG est calculé depuis `wallet_transactions` : crédits fictifs + gains/remboursements fictifs - débits fictifs.
- `/api/wallet` expose la lecture de l'historique et deux opérations simulées : crédit de démonstration et retrait fictif.
- Le placement d'un ticket débite maintenant la mise dans la même transaction PostgreSQL que la création du ticket. Un solde insuffisant bloque le pari.
- Le règlement crédite une seule fois les tickets gagnants et rembourse les tickets entièrement annulés. Les tickets perdants ne reçoivent aucun crédit.
- Les fonctions sensibles sont exécutables uniquement avec `service_role`, jamais depuis le navigateur. La clé `SUPABASE_SERVICE_ROLE_KEY` doit rester côté serveur.
- Les crédits et retraits de démonstration ne communiquent avec aucun prestataire de paiement et ne représentent pas de l'argent réel.
- Le portefeuille commence à 0 HTG : utiliser « Ajouter un crédit fictif » pour effectuer des essais.

La migration `20261220000400_demo_wallet.sql` correspond au moteur de portefeuille déployé sur le projet Supabase. Pour un environnement neuf, appliquer les migrations dans l'ordre.


## Tableau de bord joueur (v5)
- L'accueil récupère désormais le solde virtuel réel du compte connecté via `/api/wallet`.
- Affiche les cinq derniers tickets du joueur et leur statut.
- Après l'enregistrement d'un ticket, le tableau de bord recharge le solde et l'historique des tickets.
- Un visiteur non connecté voit une invitation à se connecter au lieu d'un solde fictif codé en dur.
- Le portefeuille et les tickets restent strictement en démonstration ; aucun paiement réel n'est activé.


## Connexion e-mail temporaire (v7)
- `/login` utilise maintenant `signInWithPassword` avec l'adresse e-mail et le mot de passe Supabase.
- Après connexion, l'application ouvre `/admin`; le serveur vérifie toujours le rôle dans `profiles.account_role`.
- Si la confirmation e-mail est activée, le compte doit être confirmé dans Supabase Authentication avant la première connexion.
- Le parcours SMS n'est pas actif tant qu'un fournisseur SMS n'est pas configuré.

## Console d'administration (v6)
- Accès par `/admin`, réservé aux comptes dont `profiles.account_role` vaut `admin`. Le rôle est vérifié côté serveur à partir de la session Supabase et de la ligne de profil ; aucune valeur envoyée par le navigateur n'est utilisée pour autoriser l'accès.
- Gestion des matchs de démonstration : création, statut, score final et règlement des tickets.
- Gestion des marchés 1/N/2 : ouverture/fermeture et modification des cotes. Les nouveaux marchés sont créés fermés.
- Consultation des joueurs, attribution du rôle joueur/agent, suivi des tickets et journal des actions administratives.
- Toutes les opérations privilégiées passent par des routes serveur. La clé `SUPABASE_SERVICE_ROLE_KEY` n'est jamais envoyée au navigateur.
- La migration `20261220000500_admin_console.sql` crée le journal d'audit et corrige le traitement des sélections restantes d'un ticket combiné déjà perdant.
- Aucun compte administrateur n'est créé automatiquement. Après inscription du compte qui doit administrer le site, son rôle doit être attribué une fois depuis l'éditeur SQL Supabase par le propriétaire du projet.

### Activer le premier administrateur
1. Dans Supabase → Authentication → Users, créer un utilisateur avec e-mail et mot de passe (et confirmer son adresse si la confirmation e-mail est activée).
2. Dans Supabase → SQL Editor, attribuer le rôle administrateur au profil de cet utilisateur en utilisant son UUID Auth :

```sql
update public.profiles
set account_role = 'admin'
where id = 'UUID-DU-COMPTE-AUTH';
```

3. Se connecter sur `/login` avec cet e-mail et ce mot de passe, puis ouvrir `/admin`. Ne jamais donner ce rôle à un compte non fiable. Le fournisseur SMS pourra être ajouté ultérieurement.
