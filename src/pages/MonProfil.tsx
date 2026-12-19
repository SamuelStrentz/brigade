import { sb, q } from '../lib/supabase';
import { useSession } from '../lib/contexte';
import type { Niveau } from '../lib/allocation';
import Disponibilites from '../components/Disponibilites';
import { BadgeNiveau, Carte, Chargement, Message, Taux, useDonnees } from '../components/ui';

export default function MonProfil() {
  const { moi, competences, email } = useSession();

  const { donnees, erreur } = useDonnees(
    () => q<{ competence_id: string; niveau: Niveau }[]>(sb.from('employe_competences').select('competence_id, niveau').eq('employe_id', moi.id)),
    [moi.id],
  );

  if (erreur) return <Message type="erreur">{erreur}</Message>;
  if (!donnees) return <Chargement />;

  const niveaux = new Map(donnees.map(d => [d.competence_id, d.niveau]));
  const n = (c: string): Niveau => niveaux.get(c) ?? 'non_forme';
  const concernes = competences.filter(c => n(c.id) !== 'non_concerne');
  const maitrise = concernes.length ? (100 * concernes.filter(c => n(c.id) === 'maitrise').length) / concernes.length : null;
  const acquises = concernes.length
    ? (100 * concernes.filter(c => n(c.id) === 'maitrise' || n(c.id) === 'autonome_aide').length) / concernes.length : null;
  const aFormer = concernes.filter(c => n(c.id) !== 'maitrise');

  return (
    <div className="pile">
      <h1>{moi.prenom} {moi.nom}</h1>
      <p className="muet">{email}{moi.heures_contrat ? ` · contrat ${moi.heures_contrat} h` : ''}</p>
      <Carte titre="Mes compétences" actions={<span>Maîtrise <Taux valeur={maitrise} /> · Acquises <Taux valeur={acquises} /></span>}>
        <ul className="liste-simple">
          {competences.map(c => (
            <li key={c.id}><span>{c.nom} <span className="muet petit">{c.categorie}</span></span><BadgeNiveau niveau={n(c.id)} /></li>
          ))}
        </ul>
        {aFormer.length > 0 && <p className="muet petit">Prochaines étapes : {aFormer.map(c => c.nom).join(', ')}.</p>}
      </Carte>
      <Disponibilites employeId={moi.id} />
    </div>
  );
}
