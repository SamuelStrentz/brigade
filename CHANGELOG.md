# Changelog

## À venir

- Piste : notifications push à la publication du planning
- Piste : déplacer le calcul des affectations dans une Edge Function Supabase
- Piste : prêt d'équipiers entre magasins d'une même organisation
- Piste : export du planning et de la matrice

## 0.0.2 — 2026-12-19 — Jeu de test

### Nouveautés

- Bouton admin dans Équipe pour générer 20 employés fictifs aux profils aléatoires : ouverture, fermeture, polyvalent ou débutant, environ 25 % de mineurs, contrats de 15 à 35 h, 5 à 7 jours de disponibilité
- Bouton admin pour supprimer ce jeu de test

## 0.0.1 — 2026-12-19 — Première ébauche à tester

### Nouveautés

- Connexion par email et mot de passe, déploiement d'une organisation et d'un magasin par l'administrateur
- Création des fiches employés et invitation par code à 6 caractères
- Référentiel de compétences de la matrice de formation (4 postes d'ouverture, 5 postes de fermeture) créé automatiquement
- Matrice de formation éditable avec les niveaux Maîtrisé, Autonome avec aide, En formation, Non formé et Non concerné
- Taux de maîtrise complète et de compétences acquises par employé, par poste et pour le magasin
- Disponibilités hebdomadaires par employé
- Congés : demande par l'équipier, validation par le responsable, déclaration d'absence imprévue
- Modèles de shift récurrents et création des shifts de la semaine
- Génération automatique des affectations selon les compétences, disponibilités, congés, repos et contrats
- Règles spécifiques aux mineurs : plage horaire, 8 h par jour, 35 h par semaine, 12 h de repos
- Recalcul automatique des shifts touchés par un congé validé, affectations verrouillées conservées
- Ajout, retrait, changement de poste et verrouillage manuels des affectations
- Calcul du sous-effectif et de la surcharge par employé
- Tableau de bord : besoins de formation par poste, personnes à accompagner, shifts en sous-effectif, historique de charge
- Vues équipier : mon planning, mes congés, mes compétences et disponibilités
- Installation sur téléphone (PWA)
