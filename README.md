# Brigade

Suivi des compétences et planning d'équipe pour la restauration rapide.
PWA React + Vite + TypeScript, backend Supabase (Postgres, authentification, RLS), hébergée sur GitHub Pages.

## Installation

### 1. Supabase

1. Créer un projet sur supabase.com (plan gratuit), région **Europe (Frankfurt)**.
2. **SQL Editor** > New query : coller tout `supabase/schema.sql`, puis **Run**. Le script s'exécute une seule fois sur un projet vide.
3. **Authentication** > **Sign In / Providers** > **Email** : laisser activé. Pour les tests, désactiver **Confirm email**.
4. **Authentication** > **URL Configuration** : Site URL = l'adresse GitHub Pages (étape 2.5).
5. **Project Settings** > **API Keys** : relever la **Project URL** et la clé publique **anon** (ou *publishable*). Ne jamais utiliser la clé *service_role* ou *secret* dans l'appli.

### 2. GitHub

1. Créer un dépôt **public** (GitHub Pages gratuit ne fonctionne qu'avec un dépôt public). La clé anon peut être publique : la sécurité repose sur la RLS.
2. Pousser le contenu de ce dossier sur la branche `main`.
3. **Settings** > **Secrets and variables** > **Actions** > **New repository secret** :
   - `VITE_SUPABASE_URL` = Project URL
   - `VITE_SUPABASE_ANON_KEY` = clé anon
4. **Settings** > **Pages** > **Build and deployment** > Source : **GitHub Actions**.
5. **Actions** > « Déploiement GitHub Pages » > **Run workflow** (ou pousser un commit). L'appli est servie sur `https://<compte>.github.io/<depot>/`.

### En local (facultatif)

```
cp .env.example .env.local   # renseigner l'URL et la clé
npm install
npm run dev
```

## Structure

- `supabase/schema.sql` : tables, vues, fonctions, règles de sécurité (RLS)
- `src/lib/allocation.ts` : algorithme d'affectation des shifts
- `src/lib/data.ts` : accès aux données, recalculs, génération des shifts
- `src/pages/` : écrans

## Version

La version affichée dans l'appli vient de `package.json` et suit le `CHANGELOG.md`.
