import { useState } from 'react';
import { sb, q } from '../lib/supabase';
import type { DispoRow } from '../lib/types';
import { JOURS_COURTS } from '../lib/types';
import { estHeureValide, hhmm } from '../lib/dates';
import { Carte, Chargement, Message, useAction, useDonnees } from './ui';

export const TOUJOURS = Array.from({ length: 7 }, (_, i) => ({ jour_semaine: i + 1, heure_debut: '00:00', heure_fin: '24:00' }));

export default function Disponibilites({ employeId }: { employeId: string }) {
  const { donnees, erreur, recharger } = useDonnees(
    () => q<DispoRow[]>(sb.from('disponibilites').select('*').eq('employe_id', employeId).order('jour_semaine').order('heure_debut')),
    [employeId],
  );
  const [nouv, setNouv] = useState({ jour: 1, debut: '06:00', fin: '24:00' });
  const action = useAction();

  const ajouter = () => action.lancer(async () => {
    if (!estHeureValide(nouv.debut) || !estHeureValide(nouv.fin)) throw new Error('Heures au format HH:MM (24:00 autorisé).');
    if (nouv.fin <= nouv.debut) throw new Error('La fin doit être après le début. Pour une nuit, crée deux créneaux (jusqu’à 24:00 puis dès 00:00).');
    await q(sb.from('disponibilites').insert({ employe_id: employeId, jour_semaine: nouv.jour, heure_debut: nouv.debut, heure_fin: nouv.fin }));
    await recharger();
  });

  const toutDisponible = () => action.lancer(async () => {
    await q(sb.from('disponibilites').delete().eq('employe_id', employeId));
    await q(sb.from('disponibilites').insert(TOUJOURS.map(d => ({ ...d, employe_id: employeId }))));
    await recharger();
  });

  const supprimer = (id: string) => action.lancer(async () => {
    await q(sb.from('disponibilites').delete().eq('id', id));
    await recharger();
  });

  if (erreur) return <Message type="erreur">{erreur}</Message>;
  if (!donnees) return <Chargement />;

  return (
    <Carte titre="Disponibilités" actions={<button className="lien" onClick={toutDisponible}>Disponible tout le temps</button>}>
      {!donnees.length && <Message type="alerte">Aucune disponibilité : cette personne ne sera jamais planifiée.</Message>}
      <div className="grille-dispos">
        {JOURS_COURTS.map((j, i) => (
          <div key={j} className="dispo-jour">
            <strong>{j}</strong>
            {donnees.filter(d => d.jour_semaine === i + 1).map(d => (
              <span key={d.id} className="creneau">
                {hhmm(d.heure_debut)}–{hhmm(d.heure_fin)}
                <button className="icone danger" onClick={() => supprimer(d.id)} title="Supprimer">×</button>
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="ligne ajout-dispo">
        <select value={nouv.jour} onChange={e => setNouv({ ...nouv, jour: Number(e.target.value) })}>
          {JOURS_COURTS.map((j, i) => <option key={j} value={i + 1}>{j}</option>)}
        </select>
        <input value={nouv.debut} onChange={e => setNouv({ ...nouv, debut: e.target.value })} placeholder="06:00" size={5} />
        <input value={nouv.fin} onChange={e => setNouv({ ...nouv, fin: e.target.value })} placeholder="24:00" size={5} />
        <button onClick={ajouter} disabled={action.enCours}>Ajouter</button>
      </div>
      <Message type="erreur">{action.erreur}</Message>
    </Carte>
  );
}
