# Programme bêta (amovible)

Après l'inscription, l'utilisateur saisit un code bêta → offre **Pro gratuite 7 jours**, sans carte.
Le code ne sert qu'une fois par espace ; à la fin des 7 jours l'espace revient à son offre
précédente (sauf abonnement payé) et un **formulaire de retour** s'ouvre dans le tableau de bord.

- Activation : variable d'environnement backend `BETA_CODES=CODE1,CODE2` (vide = désactivé, l'inscription
  va directement à l'onboarding comme avant).
- Lire les retours : `GET /api/v1/beta/feedback` (superadmin) ou la table `beta_access`.

## Supprimer la fonctionnalité

Front (`dashboard/`) :
1. Supprimer ce dossier `src/features/beta/`.
2. `src/App.tsx` : retirer les lignes marquées `programme bêta` (imports, route `/bienvenue`,
   `<BetaGate>` autour de `<Onboarding />`).
3. `src/layouts/DashboardLayout.tsx` : retirer l'import et `<BetaFeedbackModal />`.

Back (`backend/`) :
1. Supprimer `app/api/v1/beta.py`, `app/models/beta.py`, `tests/test_beta.py`.
2. Retirer les lignes marquées `programme bêta` dans `app/main.py` (import `beta` + `include_router`),
   `app/models/__init__.py`, `app/api/deps.py`, `app/config.py`.
3. Ajouter une migration qui fait `op.drop_table("beta_access")` (ne pas supprimer la 052 déjà appliquée).
