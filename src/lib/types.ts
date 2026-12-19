import type { Niveau } from './allocation';

export type Role = 'equipier' | 'responsable' | 'admin';
export type TypeConge = 'conges_payes' | 'maladie' | 'absence_imprevue' | 'autre';
export type StatutConge = 'demande' | 'valide' | 'refuse';

export interface Magasin {
  id: string;
  organisation_id: string;
  nom: string;
  ville: string | null;
  mineurs_debut: string;
  mineurs_fin: string;
}

export interface EmployeRow {
  id: string;
  magasin_id: string;
  user_id: string | null;
  prenom: string;
  nom: string;
  role: Role;
  mineur: boolean;
  planifiable: boolean;
  heures_contrat: number | null;
  date_entree: string | null;
  actif: boolean;
}

export interface Competence {
  id: string;
  organisation_id: string;
  nom: string;
  categorie: string | null;
  ordre: number;
  actif: boolean;
}

export interface DispoRow {
  id: string;
  employe_id: string;
  jour_semaine: number;
  heure_debut: string;
  heure_fin: string;
}

export interface CongeRow {
  id: string;
  employe_id: string;
  debut: string;
  fin: string;
  type: TypeConge;
  statut: StatutConge;
  commentaire: string | null;
}

export interface BesoinRow {
  competence_id: string;
  nb_min: number;
  nb_maitrise_min: number;
}

export interface ShiftRow {
  id: string;
  magasin_id: string;
  modele_id: string | null;
  debut: string;
  fin: string;
  libelle: string | null;
  effectif_min: number;
  shift_besoins: BesoinRow[];
}

export interface AffectationRow {
  id: string;
  shift_id: string;
  employe_id: string;
  competence_id: string | null;
  source: 'auto' | 'manuel';
  verrouille: boolean;
}

export interface ModeleRow {
  id: string;
  magasin_id: string;
  libelle: string;
  jours: number[];
  heure_debut: string;
  heure_fin: string;
  effectif_min: number;
  actif: boolean;
  modele_besoins: BesoinRow[];
}

export const NIVEAUX: { val: Niveau; label: string; classe: string }[] = [
  { val: 'maitrise', label: 'Maîtrisé', classe: 'n-maitrise' },
  { val: 'autonome_aide', label: 'Autonome avec aide', classe: 'n-aide' },
  { val: 'en_formation', label: 'En formation', classe: 'n-formation' },
  { val: 'non_forme', label: 'Non formé', classe: 'n-non-forme' },
  { val: 'non_concerne', label: 'Non concerné', classe: 'n-non-concerne' },
];

export const infoNiveau = (n: Niveau) => NIVEAUX.find(x => x.val === n)!;

export const LIB_ROLE: Record<Role, string> = {
  equipier: 'Équipier',
  responsable: 'Responsable',
  admin: 'Admin',
};

export const LIB_TYPE_CONGE: Record<TypeConge, string> = {
  conges_payes: 'Congés payés',
  maladie: 'Maladie',
  absence_imprevue: 'Absence imprévue',
  autre: 'Autre',
};

export const LIB_STATUT: Record<StatutConge, string> = {
  demande: 'En attente',
  valide: 'Validé',
  refuse: 'Refusé',
};

export const JOURS_COURTS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
