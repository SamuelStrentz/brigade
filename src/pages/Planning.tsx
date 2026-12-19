import { useMemo, useState, type FormEvent } from 'react';
import { sb, q } from '../lib/supabase';
import { useSession } from '../lib/contexte';
import {
  bilanShift, chargerAffectations, chargerEmployesAlgo, chargerShifts, compterRecalculs,
  genererShiftsSemaine, raisonsIneligibilite, recalculer, traiterRecalculs,
} from '../lib/data';
import { niveauDe, type Employe } from '../lib/allocation';
import type { AffectationRow, ShiftRow } from '../lib/types';
import { JOUR_MS, ajouterJours, combiner, fmtDateCourte, fmtJour, fmtPlage, isoDate, lundiDe } from '../lib/dates';
import { BadgeNiveau, Carte, Champ, Chargement, Message, useAction, useDonnees } from '../components/ui';

export default function Planning() {
  const { magasin, competences } = useSession();
  const [lundi, setLundi] = useState(() => lundiDe(new Date()));
  const [nouveau, setNouveau] = useState(false);
  const action = useAction();

  const { donnees, erreur, recharger } = useDonnees(async () => {
    const dimanche = ajouterJours(lundi, 7);
    const [shifts, connus, employes, nbRecalculs] = await Promise.all([
      chargerShifts(magasin.id, lundi, dimanche),
      chargerShifts(magasin.id, new Date(lundi.getTime() - 7 * JOUR_MS), new Date(dimanche.getTime() + 7 * JOUR_MS)),
      chargerEmployesAlgo(magasin.id),
      compterRecalculs(magasin.id),
    ]);
    const affs = await chargerAffectations(connus.map(s => s.id));
    return { shifts, connus, employes, affs, nbRecalculs };
  }, [lundi.getTime(), magasin.id]);

  const noms = useMemo(() => new Map(competences.map(c => [c.id, c.nom])), [competences]);

  const genererShifts = () => action.lancer(async () => {
    const n = await genererShiftsSemaine(magasin.id, lundi);
    await recharger();
    return n ? `${n} shift(s) créé(s) depuis les modèles.` : 'Aucun shift à créer : ils existent déjà ou aucun modèle actif.';
  });

  const genererAffectations = () => {
    if (!donnees?.shifts.length) return;
    if (!confirm('Recalculer toutes les affectations de la semaine ? Les affectations verrouillées sont conservées.')) return;
    action.lancer(async () => {
      const futurs = donnees.shifts.filter(s => Date.parse(s.fin) > Date.now()).map(s => s.id);
      const r = await recalculer(magasin, futurs, competences);
      await recharger();
      const incomplets = r.filter(x => x.manque > 0).length;
      return `${r.length} shift(s) calculé(s)${incomplets ? `, dont ${incomplets} en sous-effectif` : ', tous complets'}.`;
    });
  };

  const traiterFile = () => action.lancer(async () => {
    const n = await traiterRecalculs(magasin, competences);
    await recharger();
    return `${n} shift(s) recalculé(s) suite aux congés.`;
  });

  if (erreur) return <Message type="erreur">{erreur}</Message>;
  if (!donnees) return <Chargement />;

  const empMap = new Map(donnees.employes.map(e => [e.id, e]));
  const jours = Array.from({ length: 7 }, (_, i) => ajouterJours(lundi, i));

  return (
    <div className="pile">
      <div className="barre-semaine">
        <button onClick={() => setLundi(ajouterJours(lundi, -7))}>‹</button>
        <strong>Semaine du {fmtDateCourte(lundi)} au {fmtDateCourte(ajouterJours(lundi, 6))}</strong>
        <button onClick={() => setLundi(ajouterJours(lundi, 7))}>›</button>
        <button className="lien" onClick={() => setLundi(lundiDe(new Date()))}>Aujourd'hui</button>
      </div>

      <div className="actions-barre">
        <button onClick={genererShifts} disabled={action.enCours}>Créer les shifts depuis les modèles</button>
        <button onClick={() => setNouveau(!nouveau)}>Ajouter un shift</button>
        <button className="principal" onClick={genererAffectations} disabled={action.enCours || !donnees.shifts.length}>
          Générer les affectations
        </button>
      </div>

      {donnees.nbRecalculs > 0 && (
        <Message type="alerte">
          {donnees.nbRecalculs} shift(s) à recalculer suite à un congé.{' '}
          <button className="lien" onClick={traiterFile} disabled={action.enCours}>Recalculer maintenant</button>
        </Message>
      )}
      <Message type="erreur">{action.erreur}</Message>
      <Message type="succes">{action.succes}</Message>
      {action.enCours && <Chargement />}

      {nouveau && <NouveauShift lundi={lundi} onFait={() => { setNouveau(false); recharger(); }} />}

      {!donnees.shifts.length && (
        <Message>Aucun shift cette semaine. Crée des modèles dans Réglages, puis « Créer les shifts depuis les modèles ».</Message>
      )}

      {jours.map(j => {
        const duJour = donnees.shifts.filter(s => isoDate(new Date(s.debut)) === isoDate(j));
        if (!duJour.length) return null;
        return (
          <div key={j.toISOString()} className="jour">
            <h3 className="titre-jour">{fmtJour(j)}</h3>
            <div className="grille-shifts">
              {duJour.map(s => (
                <CarteShift key={s.id} shift={s}
                  affs={donnees.affs.filter(a => a.shift_id === s.id)}
                  tousAffs={donnees.affs} connus={donnees.connus}
                  employes={donnees.employes} empMap={empMap} noms={noms}
                  onChange={recharger} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CarteShift({ shift, affs, tousAffs, connus, employes, empMap, noms, onChange }: {
  shift: ShiftRow; affs: AffectationRow[]; tousAffs: AffectationRow[]; connus: ShiftRow[];
  employes: (Employe & { nom: string })[]; empMap: Map<string, Employe>; noms: Map<string, string>;
  onChange: () => void;
}) {
  const { magasin } = useSession();
  const [ajout, setAjout] = useState('');
  const action = useAction();
  const bilan = bilanShift(shift, affs, empMap, noms);
  const debut = new Date(shift.debut);
  const fin = new Date(shift.fin);
  const passe = fin.getTime() < Date.now();

  const raisons = useMemo(
    () => raisonsIneligibilite(shift, employes, tousAffs, connus, magasin),
    [shift, employes, tousAffs, connus, magasin],
  );
  const pris = new Set(affs.map(a => a.employe_id));
  const proposables = employes.filter(e => !pris.has(e.id))
    .sort((a, b) => Number(raisons.get(a.id) != null) - Number(raisons.get(b.id) != null) || a.prenom.localeCompare(b.prenom));

  const exec = (f: () => PromiseLike<{ data: unknown; error: { message: string } | null }>) =>
    action.lancer(async () => { await q(f()); onChange(); });

  const ajouter = () => {
    if (!ajout) return;
    const e = empMap.get(ajout)!;
    const poste = shift.shift_besoins.map(b => b.competence_id)
      .find(c => niveauDe(e, c) === 'maitrise') ?? shift.shift_besoins[0]?.competence_id ?? null;
    setAjout('');
    exec(() => sb.from('affectations').insert({
      shift_id: shift.id, employe_id: ajout, competence_id: poste, source: 'manuel', verrouille: true,
    }));
  };

  const supprimerShift = () => {
    if (confirm('Supprimer ce shift et ses affectations ?')) exec(() => sb.from('shifts').delete().eq('id', shift.id));
  };

  const etat = bilan.manque > 0 ? 'manque' : bilan.alertes.length ? 'alerte' : 'ok';

  return (
    <article className={`shift ${etat} ${passe ? 'passe' : ''}`}>
      <header>
        <div>
          <strong>{shift.libelle || 'Shift'}</strong>
          <span className="muet"> {fmtPlage(debut, fin)}</span>
        </div>
        <span className={`effectif ${etat}`}>{bilan.effectif}/{shift.effectif_min}</span>
      </header>

      {bilan.manque > 0 && (
        <p className="surcharge">
          Il manque {bilan.manque} personne(s) : {bilan.surchargePct != null ? `+${pourcent(bilan.surchargePct)} de charge par employé` : 'aucune personne affectée'}
        </p>
      )}
      {bilan.alertes.length > 0 && (
        <ul className="alertes">{bilan.alertes.map(a => <li key={a}>{a}</li>)}</ul>
      )}

      <ul className="affectes">
        {affs.map(a => {
          const e = empMap.get(a.employe_id);
          const niveau = e && a.competence_id ? niveauDe(e, a.competence_id) : null;
          return (
            <li key={a.id}>
              <span className="nom">{e ? e.prenom : 'Employé retiré'}{e?.mineur && <em className="mineur">mineur</em>}</span>
              <select value={a.competence_id ?? ''} disabled={passe}
                onChange={ev => exec(() => sb.from('affectations')
                  .update({ competence_id: ev.target.value || null, verrouille: true, source: 'manuel' }).eq('id', a.id))}>
                <option value="">Renfort</option>
                {shift.shift_besoins.map(b => <option key={b.competence_id} value={b.competence_id}>{noms.get(b.competence_id)}</option>)}
              </select>
              {niveau ? <BadgeNiveau niveau={niveau} court /> : <span />}
              <button className={`icone ${a.verrouille ? 'actif' : ''}`}
                title={a.verrouille ? 'Verrouillé : conservé au recalcul (cliquer pour déverrouiller)' : 'Verrouiller pour le conserver au recalcul'}
                onClick={() => exec(() => sb.from('affectations').update({ verrouille: !a.verrouille }).eq('id', a.id))}>
                <IconeCadenas ferme={a.verrouille} />
              </button>
              <button className="icone danger" title="Retirer du shift" onClick={() => exec(() => sb.from('affectations').delete().eq('id', a.id))}>×</button>
            </li>
          );
        })}
      </ul>

      {!passe && (
        <div className="ajout">
          <select value={ajout} onChange={e => setAjout(e.target.value)}>
            <option value="">Ajouter quelqu'un…</option>
            {proposables.map(e => {
              const r = raisons.get(e.id);
              return <option key={e.id} value={e.id}>{e.prenom} {e.nom}{r ? ` (${r})` : ''}</option>;
            })}
          </select>
          <button onClick={ajouter} disabled={!ajout || action.enCours}>Ajouter</button>
        </div>
      )}
      <Message type="erreur">{action.erreur}</Message>
      <footer>
        <span className="muet petit">{shift.shift_besoins.map(b => `${noms.get(b.competence_id)} ×${b.nb_min}`).join(' · ') || 'Aucun poste défini'}</span>
        <button className="lien danger petit" onClick={supprimerShift}>Supprimer</button>
      </footer>
    </article>
  );
}

function NouveauShift({ lundi, onFait }: { lundi: Date; onFait: () => void }) {
  const { magasin, competences } = useSession();
  const [f, setF] = useState({ date: isoDate(lundi), debut: '06:00', fin: '11:00', libelle: '', effectif: 4 });
  const [besoins, setBesoins] = useState<Record<string, { nb: number; maitrise: number }>>({});
  const action = useAction();

  const valider = (e: FormEvent) => {
    e.preventDefault();
    action.lancer(async () => {
      const debut = combiner(f.date, f.debut);
      let fin = combiner(f.date, f.fin);
      if (fin <= debut) fin = ajouterJours(fin, 1);
      const s = await q<{ id: string }>(sb.from('shifts').insert({
        magasin_id: magasin.id, debut: debut.toISOString(), fin: fin.toISOString(),
        libelle: f.libelle || null, effectif_min: f.effectif,
      }).select('id').single());
      const lignes = Object.entries(besoins).map(([c, b]) => ({
        shift_id: s.id, competence_id: c, nb_min: b.nb, nb_maitrise_min: Math.min(b.maitrise, b.nb),
      }));
      if (lignes.length) await q(sb.from('shift_besoins').insert(lignes));
      onFait();
    });
  };

  return (
    <Carte titre="Nouveau shift">
      <form onSubmit={valider} className="pile">
        <div className="ligne">
          <Champ label="Date"><input type="date" required value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></Champ>
          <Champ label="Début"><input type="time" required value={f.debut} onChange={e => setF({ ...f, debut: e.target.value })} /></Champ>
          <Champ label="Fin" aide="Avant le début = le lendemain"><input type="time" required value={f.fin} onChange={e => setF({ ...f, fin: e.target.value })} /></Champ>
        </div>
        <div className="ligne">
          <Champ label="Libellé"><input value={f.libelle} onChange={e => setF({ ...f, libelle: e.target.value })} placeholder="Ouverture" /></Champ>
          <Champ label="Effectif minimum"><input type="number" min={1} required value={f.effectif} onChange={e => setF({ ...f, effectif: Number(e.target.value) })} /></Champ>
        </div>
        <EditeurBesoins competences={competences} besoins={besoins} onChange={setBesoins} />
        <Message type="erreur">{action.erreur}</Message>
        <button className="principal" disabled={action.enCours}>Créer le shift</button>
      </form>
    </Carte>
  );
}

const pourcent = (v: number) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;

function IconeCadenas({ ferme }: { ferme: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d={ferme ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.5-2'} />
    </svg>
  );
}

export function EditeurBesoins({ competences, besoins, onChange }: {
  competences: { id: string; nom: string; categorie: string | null }[];
  besoins: Record<string, { nb: number; maitrise: number }>;
  onChange: (b: Record<string, { nb: number; maitrise: number }>) => void;
}) {
  return (
    <div className="besoins">
      <p className="muet petit">Postes requis : nombre de personnes et minimum de « Maîtrisé ».</p>
      {competences.map(c => {
        const b = besoins[c.id];
        return (
          <div key={c.id} className="besoin">
            <label className="case">
              <input type="checkbox" checked={!!b} onChange={e => {
                const n = { ...besoins };
                if (e.target.checked) n[c.id] = { nb: 1, maitrise: 1 }; else delete n[c.id];
                onChange(n);
              }} />
              {c.nom} {c.categorie && <span className="muet petit">({c.categorie})</span>}
            </label>
            {b && (
              <span className="nombres">
                <input type="number" min={1} value={b.nb} title="Personnes"
                  onChange={e => onChange({ ...besoins, [c.id]: { ...b, nb: Number(e.target.value) } })} />
                <span className="muet petit">dont maîtrisé</span>
                <input type="number" min={0} max={b.nb} value={b.maitrise} title="Dont maîtrisé"
                  onChange={e => onChange({ ...besoins, [c.id]: { ...b, maitrise: Number(e.target.value) } })} />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
