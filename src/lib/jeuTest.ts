// Jeu de test : employés fictifs aux profils aléatoires (réservé à l'admin)
import { sb, q } from './supabase';
import type { Niveau } from './allocation';
import type { Competence } from './types';

export const NOM_TEST = 'Test';

const PRENOMS = [
  'Alice', 'Bastien', 'Camille', 'Dylan', 'Elsa', 'Fabien', 'Gaëlle', 'Hichem', 'Iris', 'Jules',
  'Kenza', 'Lucas', 'Margaux', 'Nathan', 'Océane', 'Paul', 'Quentin', 'Rose', 'Sacha', 'Théo',
  'Ulysse', 'Victor', 'Wendy', 'Yanis', 'Zélie', 'Adam', 'Bérénice', 'Clément', 'Diane', 'Enzo',
  'Flora', 'Gabin', 'Hana', 'Ilan', 'Jeanne', 'Kylian', 'Léna', 'Maël', 'Nina', 'Robin',
];

type Profil = 'ouverture' | 'fermeture' | 'polyvalent' | 'debutant';

const hasard = <T,>(liste: T[]) => liste[Math.floor(Math.random() * liste.length)];

function tirage<T extends string>(poids: Record<T, number>): T {
  const total = Object.values<number>(poids).reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (const [cle, p] of Object.entries<number>(poids)) {
    r -= p;
    if (r <= 0) return cle as T;
  }
  return Object.keys(poids)[0] as T;
}

const NIVEAUX_PAR_PROFIL: Record<Profil, Record<'maitrise' | 'autonome_aide' | 'en_formation' | 'non_forme', number>> = {
  polyvalent: { maitrise: 60, autonome_aide: 20, en_formation: 10, non_forme: 10 },
  ouverture: { maitrise: 55, autonome_aide: 20, en_formation: 15, non_forme: 10 },
  fermeture: { maitrise: 55, autonome_aide: 20, en_formation: 15, non_forme: 10 },
  debutant: { maitrise: 10, autonome_aide: 15, en_formation: 35, non_forme: 40 },
};

function niveauPour(profil: Profil, mineur: boolean, categorie: string | null): Niveau {
  const cat = (categorie ?? '').toLowerCase();
  if (mineur && cat === 'fermeture') return 'non_concerne';
  if (profil === 'ouverture' && cat === 'fermeture') return 'non_concerne';
  if (profil === 'fermeture' && cat === 'ouverture') return 'non_concerne';
  return tirage(NIVEAUX_PAR_PROFIL[profil]);
}

export async function genererJeuTest(magasinId: string, competences: Competence[], evaluateurId: string, nombre = 20) {
  const prenoms = [...PRENOMS].sort(() => Math.random() - 0.5).slice(0, nombre);

  const fiches = prenoms.map(prenom => {
    const mineur = Math.random() < 0.25;
    const profil: Profil = mineur
      ? tirage({ ouverture: 60, debutant: 40 } as Record<'ouverture' | 'debutant', number>)
      : tirage({ ouverture: 30, fermeture: 30, polyvalent: 25, debutant: 15 } as Record<Profil, number>);
    return {
      prenom, mineur, profil,
      heures: hasard(mineur ? [15, 20, 24] : [15, 20, 24, 30, 35]),
      role: profil === 'polyvalent' && Math.random() < 0.2 ? 'responsable' : 'equipier',
    };
  });

  const crees = await q<{ id: string; prenom: string }[]>(
    sb.from('employes').insert(fiches.map(f => ({
      magasin_id: magasinId, prenom: f.prenom, nom: NOM_TEST, role: f.role, mineur: f.mineur, heures_contrat: f.heures,
    }))).select('id, prenom'),
  );
  const parPrenom = new Map(fiches.map(f => [f.prenom, f]));

  // Disponibilités : 5 à 7 jours sur 7, journées entières
  const dispos = crees.flatMap(e => {
    const repos = new Set([1, 2, 3, 4, 5, 6, 7].sort(() => Math.random() - 0.5).slice(0, Math.floor(Math.random() * 3)));
    return [1, 2, 3, 4, 5, 6, 7].filter(j => !repos.has(j)).map(j => ({
      employe_id: e.id, jour_semaine: j, heure_debut: '00:00', heure_fin: '24:00',
    }));
  });
  await q(sb.from('disponibilites').insert(dispos));

  const niveaux = crees.flatMap(e => {
    const f = parPrenom.get(e.prenom)!;
    return competences.map(c => ({
      employe_id: e.id, competence_id: c.id, niveau: niveauPour(f.profil, f.mineur, c.categorie), evalue_par: evaluateurId,
    }));
  });
  await q(sb.from('employe_competences').insert(niveaux));

  return crees.length;
}

// Supprime les fiches de test (sans compte lié) et tout ce qui en dépend
export async function supprimerJeuTest(magasinId: string) {
  const supprimes = await q<{ id: string }[]>(
    sb.from('employes').delete().eq('magasin_id', magasinId).eq('nom', NOM_TEST).is('user_id', null).select('id'),
  );
  return supprimes.length;
}
