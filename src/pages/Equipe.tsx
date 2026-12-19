import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { sb, q } from '../lib/supabase';
import { useSession } from '../lib/contexte';
import type { EmployeRow, Role } from '../lib/types';
import { LIB_ROLE } from '../lib/types';
import { TOUJOURS } from '../components/Disponibilites';
import { NOM_TEST, genererJeuTest, supprimerJeuTest } from '../lib/jeuTest';
import { Carte, Champ, Chargement, Message, Taux, useAction, useDonnees } from '../components/ui';

interface Ligne extends EmployeRow {
  invitations: { code: string; expire_le: string; utilise_le: string | null }[];
}

export default function Equipe() {
  const { magasin, moi, competences } = useSession();
  const [form, setForm] = useState(false);
  const jeu = useAction();
  const [voirInactifs, setVoirInactifs] = useState(false);

  const { donnees, erreur, recharger } = useDonnees(async () => {
    const [employes, taux] = await Promise.all([
      q<Ligne[]>(sb.from('employes')
        .select('*, invitations!invitations_employe_id_fkey(code, expire_le, utilise_le)')
        .eq('magasin_id', magasin.id).order('prenom')),
      q<{ employe_id: string; taux_maitrise_pct: number | null; taux_acquises_pct: number | null }[]>(
        sb.from('v_autonomie_employe').select('employe_id, taux_maitrise_pct, taux_acquises_pct').eq('magasin_id', magasin.id)),
    ]);
    return { employes, taux: new Map(taux.map(t => [t.employe_id, t])) };
  }, [magasin.id]);

  if (erreur) return <Message type="erreur">{erreur}</Message>;
  if (!donnees) return <Chargement />;

  const liste = donnees.employes.filter(e => voirInactifs || e.actif);
  const nbTest = donnees.employes.filter(e => e.nom === NOM_TEST && !e.user_id).length;

  const creerJeu = () => {
    if (!confirm('Créer 20 employés fictifs (nom « Test ») avec des compétences, disponibilités et contrats aléatoires ?')) return;
    jeu.lancer(async () => {
      const n = await genererJeuTest(magasin.id, competences, moi.id);
      await recharger();
      return `${n} employés de test créés.`;
    });
  };

  const supprimerJeu = () => {
    if (!confirm(`Supprimer les ${nbTest} employés de test, avec leurs affectations et congés ?`)) return;
    jeu.lancer(async () => {
      const n = await supprimerJeuTest(magasin.id);
      await recharger();
      return `${n} employés de test supprimés.`;
    });
  };
  const statutCompte = (e: Ligne) => {
    if (e.user_id) return <span className="pastille ok">Compte lié</span>;
    const code = e.invitations.find(i => !i.utilise_le && Date.parse(i.expire_le) > Date.now());
    return code ? <span className="pastille attente">Code {code.code}</span> : <span className="pastille">Pas de compte</span>;
  };

  return (
    <div className="pile">
      <div className="actions-barre">
        <button className="principal" onClick={() => setForm(!form)}>Ajouter un employé</button>
        {moi.role === 'admin' && (
          <>
            <button onClick={creerJeu} disabled={jeu.enCours}>Générer un jeu de test (20 personnes)</button>
            {nbTest > 0 && <button className="danger" onClick={supprimerJeu} disabled={jeu.enCours}>Supprimer le jeu de test ({nbTest})</button>}
          </>
        )}
        <label className="case"><input type="checkbox" checked={voirInactifs} onChange={e => setVoirInactifs(e.target.checked)} /> Voir les inactifs</label>
      </div>
      <Message type="erreur">{jeu.erreur}</Message>
      <Message type="succes">{jeu.succes}</Message>
      {form && <NouvelEmploye onFait={recharger} admin={moi.role === 'admin'} />}

      <Carte titre={`Équipe (${liste.filter(e => e.planifiable).length} au planning)`}>
        <div className="tableau-defilant">
          <table className="tableau">
            <thead>
              <tr><th>Nom</th><th>Fonction</th><th>Statut</th><th>Contrat</th><th>Maîtrise complète</th><th>Compétences acquises</th><th>Compte</th></tr>
            </thead>
            <tbody>
              {liste.map(e => {
                const t = donnees.taux.get(e.id);
                return (
                  <tr key={e.id} className={e.actif ? '' : 'inactif'}>
                    <td><Link to={`/equipe/${e.id}`}>{e.prenom} {e.nom}</Link></td>
                    <td>{LIB_ROLE[e.role]}{!e.planifiable && <span className="muet petit"> (hors planning)</span>}</td>
                    <td>{e.mineur ? 'Mineur' : 'Majeur'}</td>
                    <td>{e.heures_contrat ? `${e.heures_contrat} h` : '–'}</td>
                    <td>{e.planifiable ? <Taux valeur={t?.taux_maitrise_pct} /> : '–'}</td>
                    <td>{e.planifiable ? <Taux valeur={t?.taux_acquises_pct} /> : '–'}</td>
                    <td>{statutCompte(e)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Carte>
    </div>
  );
}

function NouvelEmploye({ onFait, admin }: { onFait: () => void; admin: boolean }) {
  const { magasin } = useSession();
  const nav = useNavigate();
  const [f, setF] = useState({ prenom: '', nom: '', role: 'equipier' as Role, mineur: false, heures: '', toujours: true });
  const action = useAction();

  const valider = (e: FormEvent) => {
    e.preventDefault();
    action.lancer(async () => {
      const cree = await q<{ id: string }>(sb.from('employes').insert({
        magasin_id: magasin.id, prenom: f.prenom.trim(), nom: f.nom.trim(), role: f.role, mineur: f.mineur,
        heures_contrat: f.heures ? Number(f.heures) : null,
      }).select('id').single());
      if (f.toujours) {
        await q(sb.from('disponibilites').insert(TOUJOURS.map(d => ({ ...d, employe_id: cree.id }))));
      }
      onFait();
      nav(`/equipe/${cree.id}`);
    });
  };

  return (
    <Carte titre="Nouvel employé">
      <form onSubmit={valider} className="pile">
        <div className="ligne">
          <Champ label="Prénom"><input required value={f.prenom} onChange={e => setF({ ...f, prenom: e.target.value })} /></Champ>
          <Champ label="Nom"><input value={f.nom} onChange={e => setF({ ...f, nom: e.target.value })} /></Champ>
        </div>
        <div className="ligne">
          <Champ label="Fonction">
            <select value={f.role} onChange={e => setF({ ...f, role: e.target.value as Role })}>
              <option value="equipier">Équipier</option>
              <option value="responsable">Responsable</option>
              {admin && <option value="admin">Admin</option>}
            </select>
          </Champ>
          <Champ label="Contrat hebdo (h)"><input type="number" min={1} max={48} step={0.5} value={f.heures} onChange={e => setF({ ...f, heures: e.target.value })} /></Champ>
        </div>
        <label className="case"><input type="checkbox" checked={f.mineur} onChange={e => setF({ ...f, mineur: e.target.checked })} /> Mineur</label>
        <label className="case"><input type="checkbox" checked={f.toujours} onChange={e => setF({ ...f, toujours: e.target.checked })} /> Disponible tous les jours (modifiable ensuite)</label>
        <Message type="erreur">{action.erreur}</Message>
        <button className="principal" disabled={action.enCours}>Créer la fiche</button>
      </form>
    </Carte>
  );
}
