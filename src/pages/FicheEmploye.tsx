import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { sb, q } from '../lib/supabase';
import { useSession } from '../lib/contexte';
import type { Niveau } from '../lib/allocation';
import type { EmployeRow, Role } from '../lib/types';
import { NIVEAUX } from '../lib/types';
import { genererCode } from '../lib/data';
import { fmtDateCourte } from '../lib/dates';
import Disponibilites from '../components/Disponibilites';
import ListeConges from '../components/ListeConges';
import { Carte, Champ, Chargement, Message, Taux, useAction, useDonnees } from '../components/ui';

export default function FicheEmploye() {
  const { id = '' } = useParams();
  const { moi, competences } = useSession();

  const { donnees, erreur, recharger } = useDonnees(async () => {
    const [e, niveaux, invitations] = await Promise.all([
      q<EmployeRow>(sb.from('employes').select('*').eq('id', id).single()),
      q<{ competence_id: string; niveau: Niveau }[]>(sb.from('employe_competences').select('competence_id, niveau').eq('employe_id', id)),
      q<{ code: string; expire_le: string; utilise_le: string | null }[]>(
        sb.from('invitations').select('code, expire_le, utilise_le').eq('employe_id', id).order('expire_le', { ascending: false })),
    ]);
    return { e, niveaux: Object.fromEntries(niveaux.map(n => [n.competence_id, n.niveau])) as Record<string, Niveau>, invitations };
  }, [id]);

  if (erreur) return <Message type="erreur">{erreur}</Message>;
  if (!donnees) return <Chargement />;
  const { e } = donnees;

  return (
    <div className="pile">
      <Link to="/equipe" className="lien">‹ Retour à l'équipe</Link>
      <h1>{e.prenom} {e.nom}</h1>
      <Infos employe={e} admin={moi.role === 'admin'} estMoi={e.id === moi.id} onFait={recharger} />
      {!e.user_id && <Invitation employeId={e.id} invitations={donnees.invitations} onFait={recharger} />}
      {e.planifiable && (
        <>
          <Competences employeId={e.id} niveaux={donnees.niveaux} competences={competences} onFait={recharger} />
          <Disponibilites employeId={e.id} />
          <ListeConges employeId={e.id} gestion />
        </>
      )}
    </div>
  );
}

function Infos({ employe, admin, estMoi, onFait }: { employe: EmployeRow; admin: boolean; estMoi: boolean; onFait: () => void }) {
  const [f, setF] = useState(employe);
  const action = useAction();
  useEffect(() => setF(employe), [employe]);

  const enregistrer = () => action.lancer(async () => {
    await q(sb.from('employes').update({
      prenom: f.prenom, nom: f.nom, role: f.role, mineur: f.mineur, planifiable: f.planifiable,
      heures_contrat: f.heures_contrat, actif: f.actif,
    }).eq('id', employe.id));
    onFait();
    return 'Fiche enregistrée.';
  });

  return (
    <Carte titre="Informations">
      <div className="pile">
        <div className="ligne">
          <Champ label="Prénom"><input value={f.prenom} onChange={e => setF({ ...f, prenom: e.target.value })} /></Champ>
          <Champ label="Nom"><input value={f.nom} onChange={e => setF({ ...f, nom: e.target.value })} /></Champ>
        </div>
        <div className="ligne">
          <Champ label="Fonction">
            <select value={f.role} disabled={estMoi} onChange={e => setF({ ...f, role: e.target.value as Role })}>
              <option value="equipier">Équipier</option>
              <option value="responsable">Responsable</option>
              {(admin || f.role === 'admin') && <option value="admin">Admin</option>}
            </select>
          </Champ>
          <Champ label="Contrat hebdo (h)">
            <input type="number" min={1} max={48} step={0.5} value={f.heures_contrat ?? ''}
              onChange={e => setF({ ...f, heures_contrat: e.target.value ? Number(e.target.value) : null })} />
          </Champ>
        </div>
        <label className="case"><input type="checkbox" checked={f.mineur} onChange={e => setF({ ...f, mineur: e.target.checked })} /> Mineur</label>
        <label className="case"><input type="checkbox" checked={f.planifiable} onChange={e => setF({ ...f, planifiable: e.target.checked })} /> Apparaît au planning et dans la matrice</label>
        {!estMoi && <label className="case"><input type="checkbox" checked={f.actif} onChange={e => setF({ ...f, actif: e.target.checked })} /> Actif (décocher si la personne quitte le magasin)</label>}
        <Message type="erreur">{action.erreur}</Message>
        <Message type="succes">{action.succes}</Message>
        <button className="principal" onClick={enregistrer} disabled={action.enCours}>Enregistrer</button>
      </div>
    </Carte>
  );
}

function Invitation({ employeId, invitations, onFait }: {
  employeId: string; invitations: { code: string; expire_le: string; utilise_le: string | null }[]; onFait: () => void;
}) {
  const { moi } = useSession();
  const action = useAction();
  const valide = invitations.find(i => !i.utilise_le && Date.parse(i.expire_le) > Date.now());

  const generer = () => action.lancer(async () => {
    await q(sb.from('invitations').insert({ code: genererCode(), employe_id: employeId, cree_par: moi.id }));
    onFait();
  });

  return (
    <Carte titre="Invitation">
      {valide ? (
        <div className="pile">
          <p>Code à transmettre : <strong className="code-affiche">{valide.code}</strong></p>
          <p className="muet petit">Valable jusqu'au {fmtDateCourte(new Date(valide.expire_le))}. L'équipier crée son compte puis saisit ce code.</p>
          <div className="actions-barre">
            <button onClick={() => navigator.clipboard?.writeText(valide.code)}>Copier le code</button>
            <button onClick={generer} disabled={action.enCours}>Nouveau code</button>
          </div>
        </div>
      ) : (
        <button className="principal" onClick={generer} disabled={action.enCours}>Générer un code d'invitation</button>
      )}
      <Message type="erreur">{action.erreur}</Message>
    </Carte>
  );
}

function Competences({ employeId, niveaux, competences, onFait }: {
  employeId: string; niveaux: Record<string, Niveau>;
  competences: { id: string; nom: string; categorie: string | null }[]; onFait: () => void;
}) {
  const { moi } = useSession();
  const action = useAction();
  const n = (c: string): Niveau => niveaux[c] ?? 'non_forme';
  const concernes = competences.filter(c => n(c.id) !== 'non_concerne');
  const maitrise = concernes.length ? (100 * concernes.filter(c => n(c.id) === 'maitrise').length) / concernes.length : null;
  const acquises = concernes.length
    ? (100 * concernes.filter(c => ['maitrise', 'autonome_aide'].includes(n(c.id))).length) / concernes.length : null;

  const changer = (competenceId: string, niveau: Niveau) => action.lancer(async () => {
    await q(sb.from('employe_competences').upsert(
      { employe_id: employeId, competence_id: competenceId, niveau, evalue_par: moi.id, evalue_le: new Date().toISOString() },
      { onConflict: 'employe_id,competence_id' },
    ));
    onFait();
  });

  const categories = [...new Set(competences.map(c => c.categorie ?? 'Autres'))];

  return (
    <Carte titre="Compétences" actions={<span>Maîtrise <Taux valeur={maitrise} /> · Acquises <Taux valeur={acquises} /></span>}>
      {categories.map(cat => (
        <div key={cat} className="groupe-competences">
          <h3>{cat}</h3>
          {competences.filter(c => (c.categorie ?? 'Autres') === cat).map(c => (
            <div key={c.id} className="ligne-competence">
              <span>{c.nom}</span>
              <select className={`select-niveau ${NIVEAUX.find(x => x.val === n(c.id))!.classe}`}
                value={n(c.id)} onChange={e => changer(c.id, e.target.value as Niveau)}>
                {NIVEAUX.map(x => <option key={x.val} value={x.val}>{x.label}</option>)}
              </select>
            </div>
          ))}
        </div>
      ))}
      <Message type="erreur">{action.erreur}</Message>
    </Carte>
  );
}
