// =====================================================================
// Algorithme d'allocation des shifts (cœur pur, sans dépendance)
// =====================================================================

export type Niveau = 'non_forme' | 'en_formation' | 'autonome_aide' | 'maitrise' | 'non_concerne';

export interface Dispo {
  jour: number;   // 1 = lundi … 7 = dimanche
  debut: string;  // "HH:MM"
  fin: string;    // "HH:MM" ("24:00" autorisé)
}

export interface Periode {
  debut: Date;
  fin: Date;
}

export interface Employe {
  id: string;
  prenom: string;
  actif: boolean;
  mineur: boolean;
  heuresContrat: number | null;
  competences: Record<string, Niveau>;
  dispos: Dispo[];
  conges: Periode[];
}

export interface Besoin {
  competenceId: string;
  nbMin: number;
  nbMaitriseMin: number;
}

export interface Shift {
  id: string;
  debut: Date;
  fin: Date;
  effectifMin: number;
  besoins: Besoin[];
}

export interface Affectation {
  shiftId: string;
  employeId: string;
  competenceId: string | null;
  source: 'auto' | 'manuel';
  verrouille: boolean;
}

export interface Parametres {
  fuseau: string;
  reposMinHeures: number;      // repos entre deux journées (majeurs)
  margeHeuresPct: number;      // dépassement toléré du contrat hebdo
  mineursDebut: string;        // plage horaire autorisée pour les mineurs
  mineursFin: string;
  mineursMaxJour: number;      // heures max par jour
  mineursMaxSemaine: number;   // heures max par semaine
  mineursRepos: number;        // repos entre deux journées
}

export interface ResultatShift {
  shiftId: string;
  affectations: Affectation[];
  effectifAffecte: number;
  manque: number;
  surchargePct: number | null;
  alertes: string[];
}

export const PARAMETRES_DEFAUT: Parametres = {
  fuseau: 'Europe/Paris',
  reposMinHeures: 11,
  margeHeuresPct: 0.1,
  mineursDebut: '06:00',
  mineursFin: '22:00',
  mineursMaxJour: 8,
  mineursMaxSemaine: 35,
  mineursRepos: 12,
};

export const POIDS: Record<Niveau, number | null> = {
  non_forme: 0, en_formation: 0.25, autonome_aide: 0.5, maitrise: 1, non_concerne: null,
};

// ---------------------------------------------------------------------
// Outils date / heure locale
// ---------------------------------------------------------------------
const JOURS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
const formatteurs = new Map<string, Intl.DateTimeFormat>();

interface Local { date: string; jour: number; minute: number }

export function local(d: Date, fuseau: string): Local {
  let f = formatteurs.get(fuseau);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
    });
    formatteurs.set(fuseau, f);
  }
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(d)) p[x.type] = x.value;
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    jour: JOURS[p.weekday],
    minute: Number(p.hour) * 60 + Number(p.minute),
  };
}

export const enMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

const heures = (p: Periode) => (p.fin.getTime() - p.debut.getTime()) / 3_600_000;
const chevauche = (a: Periode, b: Periode) => a.debut < b.fin && b.debut < a.fin;

function semaine(d: Date, fuseau: string): string {
  const l = local(d, fuseau);
  const u = new Date(`${l.date}T00:00:00Z`);
  u.setUTCDate(u.getUTCDate() - (l.jour - 1));
  return u.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------
// Éligibilité
// ---------------------------------------------------------------------
function couvreDispo(e: Employe, s: Shift, fuseau: string): boolean {
  const a = local(s.debut, fuseau);
  const b = local(s.fin, fuseau);
  const couvre = (jour: number, de: number, a_: number) =>
    e.dispos.some(d => d.jour === jour && enMinutes(d.debut) <= de && enMinutes(d.fin) >= a_);

  if (a.date === b.date) return couvre(a.jour, a.minute, b.minute);
  const lendemain = (a.jour % 7) + 1;
  return couvre(a.jour, a.minute, 1440) && (b.minute === 0 || couvre(lendemain, 0, b.minute));
}

function dansPlageMineurs(s: Shift, p: Parametres): boolean {
  const a = local(s.debut, p.fuseau);
  const b = local(s.fin, p.fuseau);
  if (a.date !== b.date && b.minute !== 0) return false; // passe minuit
  const fin = a.date === b.date ? b.minute : 1440;
  return a.minute >= enMinutes(p.mineursDebut) && fin <= enMinutes(p.mineursFin);
}

class Etat {
  occupes = new Map<string, Periode[]>();
  heuresSemaine = new Map<string, number>();
  heuresJour = new Map<string, number>();
  private fuseau: string;

  constructor(fuseau: string) { this.fuseau = fuseau; }

  ajouter(employeId: string, p: Periode) {
    const l = this.occupes.get(employeId) ?? [];
    l.push(p);
    this.occupes.set(employeId, l);
    const cs = `${employeId}|${semaine(p.debut, this.fuseau)}`;
    this.heuresSemaine.set(cs, (this.heuresSemaine.get(cs) ?? 0) + heures(p));
    const cj = `${employeId}|${local(p.debut, this.fuseau).date}`;
    this.heuresJour.set(cj, (this.heuresJour.get(cj) ?? 0) + heures(p));
  }

  semaine(employeId: string, d: Date) {
    return this.heuresSemaine.get(`${employeId}|${semaine(d, this.fuseau)}`) ?? 0;
  }

  jour(employeId: string, d: Date) {
    return this.heuresJour.get(`${employeId}|${local(d, this.fuseau).date}`) ?? 0;
  }
}

export const niveauDe = (e: Employe, c: string): Niveau => e.competences[c] ?? 'non_forme';

export function motifIneligibilite(e: Employe, s: Shift, etat: Etat, p: Parametres): string | null {
  if (!e.actif) return 'inactif';
  if (s.besoins.length && s.besoins.every(b => niveauDe(e, b.competenceId) === 'non_concerne')) {
    return 'non concerné par ce shift';
  }
  if (e.mineur && !dansPlageMineurs(s, p)) return 'mineur : hors plage horaire';
  if (!couvreDispo(e, s, p.fuseau)) return 'indisponible';
  if (e.conges.some(c => chevauche(c, s))) return 'en congé';

  const repos = e.mineur ? p.mineursRepos : p.reposMinHeures;
  const jourShift = local(s.debut, p.fuseau).date;
  for (const o of etat.occupes.get(e.id) ?? []) {
    if (chevauche(o, s)) return 'déjà sur un autre shift';
    if (local(o.debut, p.fuseau).date !== jourShift) {
      const ecart = o.fin <= s.debut
        ? (s.debut.getTime() - o.fin.getTime()) / 3_600_000
        : (o.debut.getTime() - s.fin.getTime()) / 3_600_000;
      if (ecart < repos) return 'repos insuffisant';
    }
  }

  const duree = heures(s);
  if (e.mineur) {
    if (etat.jour(e.id, s.debut) + duree > p.mineursMaxJour + 1e-9) return 'mineur : 8 h par jour atteintes';
    if (etat.semaine(e.id, s.debut) + duree > p.mineursMaxSemaine + 1e-9) return 'mineur : plafond hebdo atteint';
  }
  if (e.heuresContrat != null) {
    const plafond = e.heuresContrat * (1 + p.margeHeuresPct);
    if (etat.semaine(e.id, s.debut) + duree > plafond + 1e-9) return 'contrat hebdo atteint';
  }
  return null;
}

// Plus petit = prioritaire : équité d'abord, polyvalents gardés en réserve
function score(e: Employe, s: Shift, etat: Etat): number {
  const ratio = e.heuresContrat ? etat.semaine(e.id, s.debut) / e.heuresContrat : 0.5;
  const polyvalence = Object.values(e.competences).filter(n => n === 'maitrise').length;
  return ratio * 10 + polyvalence * 0.3;
}

// ---------------------------------------------------------------------
// Allocation d'un shift
// ---------------------------------------------------------------------
function allouerShift(
  s: Shift, employes: Employe[], verrouillees: Affectation[], etat: Etat, p: Parametres, nomPoste: (id: string) => string,
): ResultatShift {
  const alertes: string[] = [];
  const retenues: Affectation[] = [...verrouillees];
  const pris = new Set(retenues.map(a => a.employeId));
  const parId = new Map(employes.map(e => [e.id, e]));

  const candidats = employes.filter(e => !pris.has(e.id) && motifIneligibilite(e, s, etat, p) === null);

  const affecter = (e: Employe, competenceId: string | null) => {
    retenues.push({ shiftId: s.id, employeId: e.id, competenceId, source: 'auto', verrouille: false });
    pris.add(e.id);
  };
  const libres = () => candidats.filter(e => !pris.has(e.id));
  const surPoste = (c: string) => retenues.filter(a => a.competenceId === c);
  const maitrisesSurPoste = (c: string) =>
    surPoste(c).filter(a => parId.has(a.employeId) && niveauDe(parId.get(a.employeId)!, c) === 'maitrise').length;
  const tri = (x: Employe, y: Employe) => score(x, s, etat) - score(y, s, etat);

  // Postes les plus rares d'abord
  const besoins = [...s.besoins].sort((x, y) => {
    const marge = (b: Besoin) => libres().filter(e => niveauDe(e, b.competenceId) === 'maitrise').length - b.nbMaitriseMin;
    return marge(x) - marge(y);
  });

  // Phase 1 : minimum de "Maîtrisé" par poste
  for (const b of besoins) {
    while (maitrisesSurPoste(b.competenceId) < b.nbMaitriseMin) {
      const choix = libres().filter(e => niveauDe(e, b.competenceId) === 'maitrise').sort(tri)[0];
      if (!choix) break;
      affecter(choix, b.competenceId);
    }
  }

  // Phase 2 : compléter les postes, en priorité avec des apprenants encadrés
  for (const b of besoins) {
    while (surPoste(b.competenceId).length < b.nbMin) {
      const encadre = maitrisesSurPoste(b.competenceId) > 0;
      const rang = (e: Employe) => {
        const n = niveauDe(e, b.competenceId);
        if (encadre && n === 'autonome_aide') return 0;
        if (encadre && n === 'en_formation') return 1;
        if (n === 'maitrise') return 2;
        return 99;
      };
      const choix = libres().filter(e => rang(e) < 99).sort((x, y) => rang(x) - rang(y) || tri(x, y))[0];
      if (!choix) break;
      affecter(choix, b.competenceId);
    }
    const n = surPoste(b.competenceId).length;
    const m = maitrisesSurPoste(b.competenceId);
    if (n < b.nbMin) alertes.push(`${nomPoste(b.competenceId)} : ${n}/${b.nbMin} personne(s)`);
    else if (m < b.nbMaitriseMin) alertes.push(`${nomPoste(b.competenceId)} : ${m}/${b.nbMaitriseMin} maîtrisé, à encadrer`);
  }

  // Phase 3 : atteindre l'effectif minimum
  while (retenues.length < s.effectifMin) {
    const choix = libres().sort(tri)[0];
    if (!choix) break;
    const poste = s.besoins
      .map(b => b.competenceId)
      .filter(c => {
        const n = niveauDe(choix, c);
        return n === 'maitrise' || ((n === 'autonome_aide' || n === 'en_formation') && maitrisesSurPoste(c) > 0);
      })
      .sort((x, y) => (POIDS[niveauDe(choix, y)] ?? 0) - (POIDS[niveauDe(choix, x)] ?? 0))[0] ?? null;
    affecter(choix, poste);
  }

  for (const a of retenues) if (!a.verrouille) etat.ajouter(a.employeId, s);

  const effectif = retenues.length;
  const manque = Math.max(0, s.effectifMin - effectif);
  if (manque > 0) alertes.push(`Effectif : ${effectif}/${s.effectifMin}`);

  return {
    shiftId: s.id,
    affectations: retenues,
    effectifAffecte: effectif,
    manque,
    surchargePct: effectif === 0 ? null : Math.round((1000 * manque) / effectif) / 10,
    alertes,
  };
}

// ---------------------------------------------------------------------
// Point d'entrée
//  cibles       : shifts à (re)calculer
//  contexte     : affectations existantes sur la période (cibles comprises)
//  shiftsConnus : tous les shifts de la période
// ---------------------------------------------------------------------
export function allouer(
  cibles: Shift[],
  employes: Employe[],
  contexte: Affectation[],
  shiftsConnus: Shift[],
  parametres: Partial<Parametres> = {},
  nomPoste: (id: string) => string = id => id,
): ResultatShift[] {
  const p = { ...PARAMETRES_DEFAUT, ...parametres };
  const etat = new Etat(p.fuseau);
  const idsCibles = new Set(cibles.map(s => s.id));
  const horaires = new Map([...shiftsConnus, ...cibles].map(s => [s.id, s]));

  for (const a of contexte) {
    if (idsCibles.has(a.shiftId) && !a.verrouille) continue;
    const s = horaires.get(a.shiftId);
    if (s) etat.ajouter(a.employeId, s);
  }

  const tension = (s: Shift) =>
    employes.filter(e => motifIneligibilite(e, s, etat, p) === null).length / s.effectifMin;
  const ordre = [...cibles].sort((x, y) => tension(x) - tension(y) || x.debut.getTime() - y.debut.getTime());

  const resultats = new Map<string, ResultatShift>();
  for (const s of ordre) {
    const verrouillees = contexte.filter(a => a.shiftId === s.id && a.verrouille);
    resultats.set(s.id, allouerShift(s, employes, verrouillees, etat, p, nomPoste));
  }
  return cibles.map(s => resultats.get(s.id)!);
}

// Pour l'ajout manuel : pourquoi quelqu'un n'est pas proposé
export function eligibilites(
  s: Shift, employes: Employe[], contexte: Affectation[], shiftsConnus: Shift[], parametres: Partial<Parametres> = {},
): Map<string, string | null> {
  const p = { ...PARAMETRES_DEFAUT, ...parametres };
  const etat = new Etat(p.fuseau);
  const horaires = new Map(shiftsConnus.map(x => [x.id, x]));
  for (const a of contexte) {
    if (a.shiftId === s.id) continue;
    const x = horaires.get(a.shiftId);
    if (x) etat.ajouter(a.employeId, x);
  }
  return new Map(employes.map(e => [e.id, motifIneligibilite(e, s, etat, p)]));
}
