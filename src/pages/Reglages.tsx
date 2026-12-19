import { useState, type FormEvent } from 'react';
import { sb, q } from '../lib/supabase';
import { useSession } from '../lib/contexte';
import type { Competence, ModeleRow } from '../lib/types';
import { JOURS_COURTS } from '../lib/types';
import { hhmm } from '../lib/dates';
import { EditeurBesoins } from './Planning';
import { Carte, Champ, Chargement, Message, useAction, useDonnees } from '../components/ui';

type Besoins = Record<string, { nb: number; maitrise: number }>;

export default function Reglages() {
  const { moi } = useSession();
  return (
    <div className="pile">
      <h1>Réglages</h1>
      <Modeles />
      <ReglagesMagasin />
      {moi.role === 'admin' && <Referentiel />}
    </div>
  );
}

function ReglagesMagasin() {
  const { magasin, recharger } = useSession();
  const [f, setF] = useState({
    nom: magasin.nom, ville: magasin.ville ?? '', debut: hhmm(magasin.mineurs_debut), fin: hhmm(magasin.mineurs_fin),
  });
  const action = useAction();

  const enregistrer = () => action.lancer(async () => {
    await q(sb.from('magasins').update({ nom: f.nom, ville: f.ville || null, mineurs_debut: f.debut, mineurs_fin: f.fin }).eq('id', magasin.id));
    await recharger();
    return 'Magasin enregistré.';
  });

  return (
    <Carte titre="Magasin">
      <div className="pile">
        <div className="ligne">
          <Champ label="Nom"><input value={f.nom} onChange={e => setF({ ...f, nom: e.target.value })} /></Champ>
          <Champ label="Ville"><input value={f.ville} onChange={e => setF({ ...f, ville: e.target.value })} /></Champ>
        </div>
        <div className="ligne">
          <Champ label="Mineurs : pas avant"><input type="time" value={f.debut} onChange={e => setF({ ...f, debut: e.target.value })} /></Champ>
          <Champ label="Mineurs : pas après"><input type="time" value={f.fin} onChange={e => setF({ ...f, fin: e.target.value })} /></Champ>
        </div>
        <p className="muet petit">Les mineurs ne sont placés que sur des shifts entièrement dans cette plage, 8 h par jour et 35 h par semaine au plus, avec 12 h de repos. Plage à confirmer avec la direction.</p>
        <Message type="erreur">{action.erreur}</Message>
        <Message type="succes">{action.succes}</Message>
        <button className="principal" onClick={enregistrer} disabled={action.enCours}>Enregistrer</button>
      </div>
    </Carte>
  );
}

function Modeles() {
  const { magasin, competences } = useSession();
  const [edition, setEdition] = useState<ModeleRow | 'nouveau' | null>(null);
  const action = useAction();
  const { donnees, erreur, recharger } = useDonnees(
    () => q<ModeleRow[]>(sb.from('modeles_shift').select('*, modele_besoins(competence_id, nb_min, nb_maitrise_min)')
      .eq('magasin_id', magasin.id).order('heure_debut')),
    [magasin.id],
  );
  const noms = new Map(competences.map(c => [c.id, c.nom]));

  if (erreur) return <Message type="erreur">{erreur}</Message>;
  if (!donnees) return <Chargement />;

  const basculer = (m: ModeleRow) => action.lancer(async () => {
    await q(sb.from('modeles_shift').update({ actif: !m.actif }).eq('id', m.id));
    await recharger();
  });
  const supprimer = (m: ModeleRow) => {
    if (!confirm(`Supprimer le modèle « ${m.libelle} » ? Les shifts déjà créés sont conservés.`)) return;
    action.lancer(async () => { await q(sb.from('modeles_shift').delete().eq('id', m.id)); await recharger(); });
  };

  return (
    <Carte titre="Modèles de shift" actions={<button className="principal" onClick={() => setEdition('nouveau')}>Nouveau modèle</button>}>
      <p className="muet petit">Un modèle décrit un shift récurrent (ex. Ouverture tous les jours 06:00–11:00). Le planning s'en sert pour créer les shifts de la semaine.</p>
      {edition && <FormModele modele={edition === 'nouveau' ? null : edition} competences={competences}
        onFait={() => { setEdition(null); recharger(); }} onAnnuler={() => setEdition(null)} />}
      {!donnees.length && !edition && <Message type="alerte">Aucun modèle : commence par en créer un pour l'ouverture et un pour la fermeture.</Message>}
      <ul className="liste-modeles">
        {donnees.map(m => (
          <li key={m.id} className={m.actif ? '' : 'inactif'}>
            <div>
              <strong>{m.libelle}</strong> · {hhmm(m.heure_debut)}–{hhmm(m.heure_fin)} · {m.effectif_min} pers. min
              <div className="muet petit">{m.jours.map(j => JOURS_COURTS[j - 1]).join(' ')}</div>
              <div className="muet petit">{m.modele_besoins.map(b => `${noms.get(b.competence_id)} ×${b.nb_min} (dont ${b.nb_maitrise_min} maîtrisé)`).join(' · ') || 'Aucun poste'}</div>
            </div>
            <div className="actions">
              <button onClick={() => setEdition(m)}>Modifier</button>
              <button onClick={() => basculer(m)}>{m.actif ? 'Désactiver' : 'Activer'}</button>
              <button className="lien danger" onClick={() => supprimer(m)}>Supprimer</button>
            </div>
          </li>
        ))}
      </ul>
      <Message type="erreur">{action.erreur}</Message>
    </Carte>
  );
}

function FormModele({ modele, competences, onFait, onAnnuler }: {
  modele: ModeleRow | null; competences: Competence[]; onFait: () => void; onAnnuler: () => void;
}) {
  const { magasin } = useSession();
  const [f, setF] = useState({
    libelle: modele?.libelle ?? '', debut: modele ? hhmm(modele.heure_debut) : '06:00', fin: modele ? hhmm(modele.heure_fin) : '11:00',
    effectif: modele?.effectif_min ?? 4, jours: modele?.jours ?? [1, 2, 3, 4, 5, 6, 7],
  });
  const [besoins, setBesoins] = useState<Besoins>(() =>
    Object.fromEntries((modele?.modele_besoins ?? []).map(b => [b.competence_id, { nb: b.nb_min, maitrise: b.nb_maitrise_min }])));
  const action = useAction();

  const valider = (e: FormEvent) => {
    e.preventDefault();
    action.lancer(async () => {
      if (!f.jours.length) throw new Error('Choisis au moins un jour.');
      const valeurs = { magasin_id: magasin.id, libelle: f.libelle, heure_debut: f.debut, heure_fin: f.fin, effectif_min: f.effectif, jours: [...f.jours].sort() };
      let id = modele?.id;
      if (id) {
        await q(sb.from('modeles_shift').update(valeurs).eq('id', id));
        await q(sb.from('modele_besoins').delete().eq('modele_id', id));
      } else {
        id = (await q<{ id: string }>(sb.from('modeles_shift').insert(valeurs).select('id').single())).id;
      }
      const lignes = Object.entries(besoins).map(([c, b]) => ({
        modele_id: id, competence_id: c, nb_min: b.nb, nb_maitrise_min: Math.min(b.maitrise, b.nb),
      }));
      if (lignes.length) await q(sb.from('modele_besoins').insert(lignes));
      onFait();
    });
  };

  // Propose les postes de la catégorie dont le nom correspond au libellé
  const preremplir = () => {
    const cat = f.libelle.toLowerCase().startsWith('ferm') ? 'Fermeture' : 'Ouverture';
    setBesoins(Object.fromEntries(competences.filter(c => c.categorie === cat).map(c => [c.id, { nb: 1, maitrise: 1 }])));
  };

  return (
    <form onSubmit={valider} className="pile encadre">
      <div className="ligne">
        <Champ label="Libellé"><input required value={f.libelle} onChange={e => setF({ ...f, libelle: e.target.value })} placeholder="Ouverture" /></Champ>
        <Champ label="Effectif minimum"><input type="number" min={1} required value={f.effectif} onChange={e => setF({ ...f, effectif: Number(e.target.value) })} /></Champ>
      </div>
      <div className="ligne">
        <Champ label="Début"><input type="time" required value={f.debut} onChange={e => setF({ ...f, debut: e.target.value })} /></Champ>
        <Champ label="Fin" aide="Avant le début = le lendemain"><input type="time" required value={f.fin} onChange={e => setF({ ...f, fin: e.target.value })} /></Champ>
      </div>
      <div className="jours">
        {JOURS_COURTS.map((j, i) => (
          <label key={j} className="case">
            <input type="checkbox" checked={f.jours.includes(i + 1)}
              onChange={e => setF({ ...f, jours: e.target.checked ? [...f.jours, i + 1] : f.jours.filter(x => x !== i + 1) })} />
            {j}
          </label>
        ))}
      </div>
      <button type="button" className="lien" onClick={preremplir}>Pré-remplir avec les postes {f.libelle.toLowerCase().startsWith('ferm') ? 'de fermeture' : "d'ouverture"}</button>
      <EditeurBesoins competences={competences} besoins={besoins} onChange={setBesoins} />
      <Message type="erreur">{action.erreur}</Message>
      <div className="actions-barre">
        <button className="principal" disabled={action.enCours}>Enregistrer le modèle</button>
        <button type="button" onClick={onAnnuler}>Annuler</button>
      </div>
    </form>
  );
}

function Referentiel() {
  const { magasin, recharger } = useSession();
  const [nouv, setNouv] = useState({ nom: '', categorie: 'Ouverture' });
  const action = useAction();
  const { donnees, erreur, recharger: rechargerListe } = useDonnees(
    () => q<Competence[]>(sb.from('competences').select('*').eq('organisation_id', magasin.organisation_id).order('ordre')),
    [magasin.organisation_id],
  );

  if (erreur) return <Message type="erreur">{erreur}</Message>;
  if (!donnees) return <Chargement />;

  const apres = async () => { await rechargerListe(); await recharger(); };

  const ajouter = (e: FormEvent) => {
    e.preventDefault();
    action.lancer(async () => {
      const c = await q<{ id: string }>(sb.from('competences').insert({
        organisation_id: magasin.organisation_id, nom: nouv.nom.trim(), categorie: nouv.categorie || null,
        ordre: Math.max(0, ...donnees.map(x => x.ordre)) + 1,
      }).select('id').single());
      await q(sb.from('magasin_competences').insert({ magasin_id: magasin.id, competence_id: c.id }));
      setNouv({ ...nouv, nom: '' });
      await apres();
    });
  };

  const maj = (c: Competence, champs: Partial<Competence>) => action.lancer(async () => {
    await q(sb.from('competences').update(champs).eq('id', c.id));
    await apres();
  });

  return (
    <Carte titre="Référentiel de compétences (admin)">
      <p className="muet petit">Commun à tous les magasins de l'organisation. Désactiver un poste le retire de la matrice et des calculs sans perdre l'historique.</p>
      <table className="tableau">
        <thead><tr><th>Ordre</th><th>Poste</th><th>Catégorie</th><th>Actif</th></tr></thead>
        <tbody>
          {donnees.map(c => (
            <tr key={c.id} className={c.actif ? '' : 'inactif'}>
              <td><input type="number" className="court" defaultValue={c.ordre} onBlur={e => Number(e.target.value) !== c.ordre && maj(c, { ordre: Number(e.target.value) })} /></td>
              <td><input defaultValue={c.nom} onBlur={e => e.target.value.trim() && e.target.value !== c.nom && maj(c, { nom: e.target.value.trim() })} /></td>
              <td><input defaultValue={c.categorie ?? ''} onBlur={e => e.target.value !== (c.categorie ?? '') && maj(c, { categorie: e.target.value || null })} /></td>
              <td><input type="checkbox" checked={c.actif} onChange={() => maj(c, { actif: !c.actif })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <form onSubmit={ajouter} className="ligne ajout-poste">
        <input required placeholder="Nouveau poste" value={nouv.nom} onChange={e => setNouv({ ...nouv, nom: e.target.value })} />
        <input placeholder="Catégorie" value={nouv.categorie} onChange={e => setNouv({ ...nouv, categorie: e.target.value })} />
        <button disabled={action.enCours}>Ajouter</button>
      </form>
      <Message type="erreur">{action.erreur}</Message>
    </Carte>
  );
}
