import { useState, type FormEvent } from 'react';
import { sb, q } from '../lib/supabase';
import { useSession } from '../lib/contexte';
import type { CongeRow, StatutConge, TypeConge } from '../lib/types';
import { LIB_STATUT, LIB_TYPE_CONGE } from '../lib/types';
import { traiterRecalculs } from '../lib/data';
import { combiner, depuisChampDateHeure, fmtDateHeure, isoDate, versChampDateHeure } from '../lib/dates';
import { Carte, Champ, Chargement, Message, useAction, useDonnees } from './ui';

interface Ligne extends CongeRow {
  employes: { prenom: string; nom: string };
}

// employeId absent = tout le magasin (vue responsable)
export default function ListeConges({ employeId, gestion }: { employeId?: string; gestion: boolean }) {
  const { magasin, competences, moi } = useSession();
  const [onglet, setOnglet] = useState<'traiter' | 'venir' | 'passes'>(gestion && !employeId ? 'traiter' : 'venir');
  const [form, setForm] = useState(false);
  const action = useAction();

  const { donnees, erreur, recharger } = useDonnees(async () => {
    let r = sb.from('conges').select('*, employes!inner(prenom, nom, magasin_id)')
      .eq('employes.magasin_id', magasin.id).order('debut', { ascending: false }).limit(300);
    if (employeId) r = r.eq('employe_id', employeId);
    const conges = await q<Ligne[]>(r);
    const employes = gestion && !employeId
      ? await q<{ id: string; prenom: string; nom: string }[]>(
        sb.from('employes').select('id, prenom, nom').eq('magasin_id', magasin.id).eq('actif', true).eq('planifiable', true).order('prenom'))
      : [];
    return { conges, employes };
  }, [employeId, magasin.id]);

  const apresValidation = async () => {
    const n = await traiterRecalculs(magasin, competences);
    await recharger();
    return n ? `Congé validé : ${n} shift(s) recalculé(s).` : 'Congé validé.';
  };

  const changerStatut = (c: Ligne, statut: StatutConge) => action.lancer(async () => {
    await q(sb.from('conges').update({ statut }).eq('id', c.id));
    if (statut === 'valide') return apresValidation();
    await recharger();
  });

  const supprimer = (c: Ligne) => {
    if (!confirm('Supprimer ce congé ?')) return;
    action.lancer(async () => { await q(sb.from('conges').delete().eq('id', c.id)); await recharger(); });
  };

  if (erreur) return <Message type="erreur">{erreur}</Message>;
  if (!donnees) return <Chargement />;

  const maintenant = Date.now();
  const filtres = {
    traiter: donnees.conges.filter(c => c.statut === 'demande'),
    venir: donnees.conges.filter(c => Date.parse(c.fin) >= maintenant).reverse(),
    passes: donnees.conges.filter(c => Date.parse(c.fin) < maintenant),
  };
  const liste = filtres[onglet];

  return (
    <Carte titre={employeId && gestion ? 'Congés et absences' : undefined}
      actions={<button className="principal" onClick={() => setForm(!form)}>{gestion ? 'Déclarer un congé ou une absence' : 'Demander un congé'}</button>}>
      {form && (
        <FormConge gestion={gestion} employeId={employeId ?? (gestion ? '' : moi.id)} employes={donnees.employes}
          onFait={async valide => {
            setForm(false);
            if (valide) await action.lancer(apresValidation); else await recharger();
          }} />
      )}
      <div className="onglets">
        {gestion && <button className={onglet === 'traiter' ? 'actif' : ''} onClick={() => setOnglet('traiter')}>À valider ({filtres.traiter.length})</button>}
        <button className={onglet === 'venir' ? 'actif' : ''} onClick={() => setOnglet('venir')}>En cours et à venir</button>
        <button className={onglet === 'passes' ? 'actif' : ''} onClick={() => setOnglet('passes')}>Passés</button>
      </div>
      <Message type="erreur">{action.erreur}</Message>
      <Message type="succes">{action.succes}</Message>
      {!liste.length && <p className="muet">Rien ici.</p>}
      <ul className="liste-conges">
        {liste.map(c => (
          <li key={c.id}>
            <div>
              {!employeId && <strong>{c.employes.prenom} {c.employes.nom} · </strong>}
              <span>{LIB_TYPE_CONGE[c.type]}</span>
              <div className="muet petit">{fmtDateHeure(new Date(c.debut))} → {fmtDateHeure(new Date(c.fin))}{c.commentaire ? ` · ${c.commentaire}` : ''}</div>
            </div>
            <div className="actions">
              <span className={`pastille statut-${c.statut}`}>{LIB_STATUT[c.statut]}</span>
              {gestion && c.statut !== 'valide' && <button onClick={() => changerStatut(c, 'valide')} disabled={action.enCours}>Valider</button>}
              {gestion && c.statut === 'demande' && <button onClick={() => changerStatut(c, 'refuse')} disabled={action.enCours}>Refuser</button>}
              {(gestion || c.statut === 'demande') && <button className="lien danger" onClick={() => supprimer(c)}>Supprimer</button>}
            </div>
          </li>
        ))}
      </ul>
    </Carte>
  );
}

function FormConge({ gestion, employeId, employes, onFait }: {
  gestion: boolean; employeId: string; employes: { id: string; prenom: string; nom: string }[];
  onFait: (valide: boolean) => void;
}) {
  const aujourdhui = isoDate(new Date());
  const [f, setF] = useState({
    employe: employeId, type: (gestion ? 'absence_imprevue' : 'conges_payes') as TypeConge,
    debut: versChampDateHeure(combiner(aujourdhui, '00:00')), fin: versChampDateHeure(combiner(aujourdhui, '23:59')), commentaire: '',
  });
  const action = useAction();

  const valider = (e: FormEvent) => {
    e.preventDefault();
    action.lancer(async () => {
      const debut = depuisChampDateHeure(f.debut);
      const fin = depuisChampDateHeure(f.fin);
      if (fin <= debut) throw new Error('La fin doit être après le début.');
      await q(sb.from('conges').insert({
        employe_id: f.employe, type: f.type, debut: debut.toISOString(), fin: fin.toISOString(),
        commentaire: f.commentaire || null, statut: gestion ? 'valide' : 'demande',
      }));
      onFait(gestion);
    });
  };

  return (
    <form onSubmit={valider} className="pile encadre">
      {gestion && !employeId && (
        <Champ label="Employé">
          <select required value={f.employe} onChange={e => setF({ ...f, employe: e.target.value })}>
            <option value="">Choisir…</option>
            {employes.map(e => <option key={e.id} value={e.id}>{e.prenom} {e.nom}</option>)}
          </select>
        </Champ>
      )}
      <Champ label="Type">
        <select value={f.type} onChange={e => setF({ ...f, type: e.target.value as TypeConge })}>
          {Object.entries(LIB_TYPE_CONGE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </Champ>
      <div className="ligne">
        <Champ label="Début"><input type="datetime-local" required value={f.debut} onChange={e => setF({ ...f, debut: e.target.value })} /></Champ>
        <Champ label="Fin"><input type="datetime-local" required value={f.fin} onChange={e => setF({ ...f, fin: e.target.value })} /></Champ>
      </div>
      <Champ label="Commentaire"><input value={f.commentaire} onChange={e => setF({ ...f, commentaire: e.target.value })} /></Champ>
      {gestion && <p className="muet petit">Déclaré par un responsable, le congé est validé tout de suite et les shifts concernés sont recalculés.</p>}
      <Message type="erreur">{action.erreur}</Message>
      <button className="principal" disabled={action.enCours}>{gestion ? 'Enregistrer' : 'Envoyer la demande'}</button>
    </form>
  );
}
