import { Link } from 'react-router-dom';
import { sb, q } from '../lib/supabase';
import { useSession } from '../lib/contexte';
import { bilanShift, chargerAffectations, chargerEmployesAlgo, chargerShifts } from '../lib/data';
import { ajouterJours, fmtDateCourte, fmtJour, fmtPlage, lundiDe } from '../lib/dates';
import { Carte, Chargement, Message, Taux, useDonnees } from '../components/ui';

interface Poste {
  competence_id: string; nom: string; categorie: string | null; ordre: number;
  nb_concernes: number; nb_maitrise: number; nb_autonome_aide: number; nb_en_formation: number; nb_non_forme: number;
  taux_maitrise_pct: number | null; taux_acquises_pct: number | null;
}
interface Personne {
  employe_id: string; prenom: string; nom: string; taux_maitrise_pct: number | null; taux_acquises_pct: number | null;
}
interface Snapshot {
  le: string; effectif_min: number; effectif_affecte: number; surcharge_pct: number | null; shift_id: string;
  shifts: { debut: string };
}

export default function TableauBord() {
  const { magasin, competences } = useSession();

  const { donnees, erreur } = useDonnees(async () => {
    const lundi = lundiDe(new Date());
    const [postes, personnes, shifts, employes, snapshots] = await Promise.all([
      q<Poste[]>(sb.from('v_besoins_formation').select('*').eq('magasin_id', magasin.id).order('ordre')),
      q<Personne[]>(sb.from('v_autonomie_employe').select('employe_id, prenom, nom, taux_maitrise_pct, taux_acquises_pct')
        .eq('magasin_id', magasin.id).order('taux_acquises_pct', { ascending: true, nullsFirst: true })),
      chargerShifts(magasin.id, lundi, ajouterJours(lundi, 14)),
      chargerEmployesAlgo(magasin.id),
      q<Snapshot[]>(sb.from('snapshots_charge').select('le, effectif_min, effectif_affecte, surcharge_pct, shift_id, shifts!inner(magasin_id, debut)')
        .eq('shifts.magasin_id', magasin.id).gte('le', ajouterJours(lundi, -84).toISOString()).order('le')),
    ]);
    const affs = await chargerAffectations(shifts.map(s => s.id));
    return { postes, personnes, shifts, employes, affs, snapshots, lundi };
  }, [magasin.id]);

  if (erreur) return <Message type="erreur">{erreur}</Message>;
  if (!donnees) return <Chargement />;

  const noms = new Map(competences.map(c => [c.id, c.nom]));
  const empMap = new Map(donnees.employes.map(e => [e.id, e]));
  const somme = (f: (p: Poste) => number) => donnees.postes.reduce((s, p) => s + f(p), 0);
  const concernes = somme(p => p.nb_concernes);
  const tauxMaitrise = concernes ? (100 * somme(p => p.nb_maitrise)) / concernes : null;
  const tauxAcquises = concernes ? (100 * somme(p => p.nb_maitrise + p.nb_autonome_aide)) / concernes : null;

  const bilans = donnees.shifts
    .filter(s => Date.parse(s.fin) > Date.now())
    .map(s => ({ s, b: bilanShift(s, donnees.affs.filter(a => a.shift_id === s.id), empMap, noms) }));
  const enManque = bilans.filter(x => x.b.manque > 0);

  // Historique : dernière photo de chaque shift, regroupée par semaine
  const dernier = new Map<string, Snapshot>();
  for (const s of donnees.snapshots) dernier.set(s.shift_id, s);
  const parSemaine = new Map<string, Snapshot[]>();
  for (const s of dernier.values()) {
    const cle = lundiDe(new Date(s.shifts.debut)).toISOString();
    parSemaine.set(cle, [...(parSemaine.get(cle) ?? []), s]);
  }
  const semaines = [...parSemaine.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-8);
  const personnes = [...donnees.personnes].sort((a, b) => (a.taux_acquises_pct ?? -1) - (b.taux_acquises_pct ?? -1));
  const prioritaires = [...donnees.postes].sort((a, b) => (a.taux_acquises_pct ?? 0) - (b.taux_acquises_pct ?? 0));

  return (
    <div className="pile">
      <h1>Tableau de bord</h1>
      <div className="kpis">
        <div className="kpi"><span>Équipe au planning</span><strong>{donnees.personnes.length}</strong></div>
        <div className="kpi"><span>Maîtrise complète</span><strong><Taux valeur={tauxMaitrise} /></strong></div>
        <div className="kpi"><span>Compétences acquises</span><strong><Taux valeur={tauxAcquises} /></strong></div>
        <div className="kpi"><span>Shifts en sous-effectif (14 j)</span><strong className={enManque.length ? 'rouge' : ''}>{enManque.length}/{bilans.length}</strong></div>
      </div>

      <Carte titre="Besoins de formation par poste">
        <p className="muet petit">Du poste le moins couvert au plus couvert. La barre montre Maîtrisé, Autonome avec aide, En formation et Non formé.</p>
        {prioritaires.map(p => (
          <div key={p.competence_id} className="barre-poste">
            <div className="barre-libelle">
              <span>{p.nom} <span className="muet petit">{p.categorie}</span></span>
              <span><Taux valeur={p.taux_acquises_pct} /></span>
            </div>
            <div className="barre">
              {p.nb_concernes > 0 && (
                <>
                  <i className="n-maitrise" style={{ width: `${(100 * p.nb_maitrise) / p.nb_concernes}%` }} />
                  <i className="n-aide" style={{ width: `${(100 * p.nb_autonome_aide) / p.nb_concernes}%` }} />
                  <i className="n-formation" style={{ width: `${(100 * p.nb_en_formation) / p.nb_concernes}%` }} />
                  <i className="n-non-forme" style={{ width: `${(100 * p.nb_non_forme) / p.nb_concernes}%` }} />
                </>
              )}
            </div>
            <div className="muet petit">
              {p.nb_maitrise} maîtrisé · {p.nb_autonome_aide} avec aide · {p.nb_en_formation} en formation · {p.nb_non_forme} non formé
            </div>
          </div>
        ))}
      </Carte>

      <Carte titre="Personnes à accompagner en priorité">
        <ul className="liste-simple">
          {personnes.slice(0, 8).map(p => (
            <li key={p.employe_id}>
              <Link to={`/equipe/${p.employe_id}`}>{p.prenom} {p.nom}</Link>
              <span>Maîtrise <Taux valeur={p.taux_maitrise_pct} /> · Acquises <Taux valeur={p.taux_acquises_pct} /></span>
            </li>
          ))}
        </ul>
      </Carte>

      <Carte titre="Shifts en sous-effectif">
        {!enManque.length && <p className="muet">Aucun sur les 14 prochains jours.</p>}
        <ul className="liste-simple">
          {enManque.map(({ s, b }) => (
            <li key={s.id}>
              <span>{fmtJour(new Date(s.debut))} · {s.libelle} {fmtPlage(new Date(s.debut), new Date(s.fin))}</span>
              <span className="rouge">{b.effectif}/{s.effectif_min} · {b.surchargePct != null ? `+${b.surchargePct.toLocaleString('fr-FR')} %` : 'vide'}</span>
            </li>
          ))}
        </ul>
      </Carte>

      <Carte titre="Historique de charge (8 dernières semaines)">
        {!semaines.length && <p className="muet">L'historique se remplit à chaque génération d'affectations.</p>}
        <table className="tableau">
          <thead><tr><th>Semaine</th><th>Shifts</th><th>En sous-effectif</th><th>Personnes manquantes</th><th>Surcharge moyenne</th></tr></thead>
          <tbody>
            {semaines.map(([cle, liste]) => {
              const manque = liste.filter(s => s.effectif_affecte < s.effectif_min);
              const manquantes = liste.reduce((t, s) => t + Math.max(0, s.effectif_min - s.effectif_affecte), 0);
              const surcharges = liste.map(s => Number(s.surcharge_pct ?? 0));
              const moyenne = surcharges.reduce((a, b) => a + b, 0) / surcharges.length;
              return (
                <tr key={cle}>
                  <td>{fmtDateCourte(new Date(cle))}</td>
                  <td>{liste.length}</td>
                  <td>{manque.length}</td>
                  <td>{manquantes}</td>
                  <td>{moyenne.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Carte>
    </div>
  );
}
