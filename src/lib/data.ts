import { sb, q } from './supabase';
import {
  allouer, eligibilites, niveauDe,
  type Affectation, type Employe, type Niveau, type Parametres, type ResultatShift, type Shift,
} from './allocation';
import type { AffectationRow, Competence, Magasin, ModeleRow, ShiftRow } from './types';
import { JOUR_MS, ajouterJours, combiner, hhmm } from './dates';

export const SELECT_SHIFT =
  'id, magasin_id, modele_id, debut, fin, libelle, effectif_min, shift_besoins(competence_id, nb_min, nb_maitrise_min)';

export const versShift = (s: ShiftRow): Shift => ({
  id: s.id,
  debut: new Date(s.debut),
  fin: new Date(s.fin),
  effectifMin: s.effectif_min,
  besoins: s.shift_besoins.map(b => ({ competenceId: b.competence_id, nbMin: b.nb_min, nbMaitriseMin: b.nb_maitrise_min })),
});

export const versAffectation = (a: AffectationRow): Affectation => ({
  shiftId: a.shift_id, employeId: a.employe_id, competenceId: a.competence_id, source: a.source, verrouille: a.verrouille,
});

export const parametresMagasin = (m: Magasin): Partial<Parametres> => ({
  mineursDebut: hhmm(m.mineurs_debut),
  mineursFin: hhmm(m.mineurs_fin),
});

interface EmployeBrut {
  id: string; prenom: string; nom: string; actif: boolean; mineur: boolean; heures_contrat: number | null;
  employe_competences: { competence_id: string; niveau: Niveau }[];
  disponibilites: { jour_semaine: number; heure_debut: string; heure_fin: string }[];
  conges: { debut: string; fin: string; statut: string }[];
}

// Employés planifiables du magasin, au format de l'algorithme
export async function chargerEmployesAlgo(magasinId: string): Promise<(Employe & { nom: string })[]> {
  const rows = await q<EmployeBrut[]>(
    sb.from('employes')
      .select('id, prenom, nom, actif, mineur, heures_contrat, '
        + 'employe_competences!employe_competences_employe_id_fkey(competence_id, niveau), '
        + 'disponibilites(jour_semaine, heure_debut, heure_fin), conges(debut, fin, statut)')
      .eq('magasin_id', magasinId).eq('actif', true).eq('planifiable', true)
      .order('prenom'),
  );
  return rows.map(e => ({
    id: e.id,
    prenom: e.prenom,
    nom: e.nom,
    actif: e.actif,
    mineur: e.mineur,
    heuresContrat: e.heures_contrat,
    competences: Object.fromEntries(e.employe_competences.map(c => [c.competence_id, c.niveau])),
    dispos: e.disponibilites.map(d => ({ jour: d.jour_semaine, debut: hhmm(d.heure_debut), fin: hhmm(d.heure_fin) })),
    conges: e.conges.filter(c => c.statut === 'valide').map(c => ({ debut: new Date(c.debut), fin: new Date(c.fin) })),
  }));
}

export async function chargerCompetences(magasinId: string): Promise<Competence[]> {
  const rows = await q<{ competences: Competence }[]>(
    sb.from('magasin_competences').select('competences(*)').eq('magasin_id', magasinId),
  );
  return rows.map(r => r.competences).filter(c => c && c.actif).sort((a, b) => a.ordre - b.ordre || a.nom.localeCompare(b.nom));
}

export async function chargerShifts(magasinId: string, debut: Date, fin: Date): Promise<ShiftRow[]> {
  return q<ShiftRow[]>(
    sb.from('shifts').select(SELECT_SHIFT)
      .eq('magasin_id', magasinId).gte('debut', debut.toISOString()).lt('debut', fin.toISOString())
      .order('debut'),
  );
}

export async function chargerAffectations(shiftIds: string[]): Promise<AffectationRow[]> {
  if (!shiftIds.length) return [];
  return q<AffectationRow[]>(sb.from('affectations').select('*').in('shift_id', shiftIds));
}

// ---------------------------------------------------------------------
// Recalcul des affectations
// ---------------------------------------------------------------------
export async function recalculer(magasin: Magasin, shiftIds: string[], competences: Competence[]): Promise<ResultatShift[]> {
  if (!shiftIds.length) return [];
  const cibles = await q<ShiftRow[]>(sb.from('shifts').select(SELECT_SHIFT).in('id', shiftIds));
  if (!cibles.length) return [];

  const debut = new Date(Math.min(...cibles.map(s => Date.parse(s.debut))) - 7 * JOUR_MS);
  const fin = new Date(Math.max(...cibles.map(s => Date.parse(s.fin))) + 7 * JOUR_MS);
  const connus = await chargerShifts(magasin.id, debut, fin);
  const affs = await chargerAffectations(connus.map(s => s.id));
  const employes = await chargerEmployesAlgo(magasin.id);
  const noms = new Map(competences.map(c => [c.id, c.nom]));

  const resultats = allouer(
    cibles.map(versShift), employes, affs.map(versAffectation), connus.map(versShift),
    parametresMagasin(magasin), id => noms.get(id) ?? 'Poste',
  );

  const ids = cibles.map(s => s.id);
  await q(sb.from('affectations').delete().in('shift_id', ids).eq('verrouille', false));
  const nouvelles = resultats.flatMap(r => r.affectations.filter(a => !a.verrouille)).map(a => ({
    shift_id: a.shiftId, employe_id: a.employeId, competence_id: a.competenceId, source: 'auto', verrouille: false,
  }));
  if (nouvelles.length) await q(sb.from('affectations').insert(nouvelles));

  const parId = new Map(cibles.map(s => [s.id, s]));
  await q(sb.from('snapshots_charge').insert(resultats.map(r => ({
    shift_id: r.shiftId,
    effectif_min: parId.get(r.shiftId)!.effectif_min,
    effectif_affecte: r.effectifAffecte,
    surcharge_pct: r.surchargePct,
  }))));
  return resultats;
}

// Traite la file alimentée par les congés validés
export async function traiterRecalculs(magasin: Magasin, competences: Competence[]): Promise<number> {
  const file = await q<{ id: number; shift_id: string }[]>(
    sb.from('recalculs').select('id, shift_id, shifts!inner(magasin_id)')
      .is('traite_le', null).eq('shifts.magasin_id', magasin.id),
  );
  if (!file.length) return 0;
  const ids = [...new Set(file.map(f => f.shift_id))];
  await recalculer(magasin, ids, competences);
  await q(sb.from('recalculs').update({ traite_le: new Date().toISOString() }).in('id', file.map(f => f.id)));
  return ids.length;
}

export async function compterRecalculs(magasinId: string): Promise<number> {
  const { count } = await sb.from('recalculs').select('id, shifts!inner(magasin_id)', { count: 'exact', head: true })
    .is('traite_le', null).eq('shifts.magasin_id', magasinId);
  return count ?? 0;
}

// ---------------------------------------------------------------------
// Génération des shifts d'une semaine à partir des modèles
// ---------------------------------------------------------------------
export async function genererShiftsSemaine(magasinId: string, lundi: Date): Promise<number> {
  const modeles = await q<ModeleRow[]>(
    sb.from('modeles_shift').select('*, modele_besoins(competence_id, nb_min, nb_maitrise_min)')
      .eq('magasin_id', magasinId).eq('actif', true),
  );
  const existants = await chargerShifts(magasinId, lundi, ajouterJours(lundi, 7));
  const deja = new Set(existants.filter(s => s.modele_id).map(s => `${s.modele_id}|${new Date(s.debut).getTime()}`));

  const aCreer: { m: ModeleRow; debut: Date; fin: Date }[] = [];
  for (const m of modeles) {
    for (const j of m.jours) {
      const date = ajouterJours(lundi, j - 1);
      const jour = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const debut = combiner(jour, hhmm(m.heure_debut));
      let fin = combiner(jour, hhmm(m.heure_fin));
      if (fin <= debut) fin = ajouterJours(fin, 1);
      if (!deja.has(`${m.id}|${debut.getTime()}`)) aCreer.push({ m, debut, fin });
    }
  }
  if (!aCreer.length) return 0;

  const crees = await q<{ id: string; modele_id: string }[]>(
    sb.from('shifts').insert(aCreer.map(x => ({
      magasin_id: magasinId, modele_id: x.m.id, debut: x.debut.toISOString(), fin: x.fin.toISOString(),
      libelle: x.m.libelle, effectif_min: x.m.effectif_min,
    }))).select('id, modele_id'),
  );
  const parModele = new Map(modeles.map(m => [m.id, m]));
  const besoins = crees.flatMap(s => parModele.get(s.modele_id)!.modele_besoins.map(b => ({
    shift_id: s.id, competence_id: b.competence_id, nb_min: b.nb_min, nb_maitrise_min: b.nb_maitrise_min,
  })));
  if (besoins.length) await q(sb.from('shift_besoins').insert(besoins));
  return crees.length;
}

// ---------------------------------------------------------------------
// Bilan d'un shift à partir des affectations actuelles (affichage)
// ---------------------------------------------------------------------
export interface Bilan {
  effectif: number;
  manque: number;
  surchargePct: number | null;
  alertes: string[];
}

export function bilanShift(s: ShiftRow, affs: AffectationRow[], employes: Map<string, Employe>, noms: Map<string, string>): Bilan {
  const alertes: string[] = [];
  for (const b of s.shift_besoins) {
    const sur = affs.filter(a => a.competence_id === b.competence_id);
    const maitrises = sur.filter(a => {
      const e = employes.get(a.employe_id);
      return e && niveauDe(e, b.competence_id) === 'maitrise';
    }).length;
    const nom = noms.get(b.competence_id) ?? 'Poste';
    if (sur.length < b.nb_min) alertes.push(`${nom} : ${sur.length}/${b.nb_min} personne(s)`);
    else if (maitrises < b.nb_maitrise_min) alertes.push(`${nom} : ${maitrises}/${b.nb_maitrise_min} maîtrisé, à encadrer`);
  }
  const effectif = affs.length;
  const manque = Math.max(0, s.effectif_min - effectif);
  return {
    effectif,
    manque,
    surchargePct: effectif === 0 ? null : Math.round((1000 * manque) / effectif) / 10,
    alertes,
  };
}

export function raisonsIneligibilite(
  s: ShiftRow, employes: Employe[], affs: AffectationRow[], connus: ShiftRow[], magasin: Magasin,
) {
  return eligibilites(versShift(s), employes, affs.map(versAffectation), connus.map(versShift), parametresMagasin(magasin));
}

// Code d'invitation lisible (sans 0/O, 1/I)
export function genererCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const v = crypto.getRandomValues(new Uint32Array(6));
  return Array.from(v, x => alphabet[x % alphabet.length]).join('');
}
