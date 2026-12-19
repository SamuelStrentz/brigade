import { Link } from 'react-router-dom';
import { sb, q } from '../lib/supabase';
import { useSession } from '../lib/contexte';
import type { Niveau } from '../lib/allocation';
import type { EmployeRow } from '../lib/types';
import { NIVEAUX, LIB_ROLE } from '../lib/types';
import { Chargement, Message, Taux, useAction, useDonnees } from '../components/ui';

const tauxDe = (niveaux: Niveau[]) => {
  const concernes = niveaux.filter(n => n !== 'non_concerne');
  if (!concernes.length) return { maitrise: null, acquises: null };
  return {
    maitrise: (100 * concernes.filter(n => n === 'maitrise').length) / concernes.length,
    acquises: (100 * concernes.filter(n => n === 'maitrise' || n === 'autonome_aide').length) / concernes.length,
  };
};

export default function Matrice() {
  const { magasin, competences, moi } = useSession();
  const action = useAction();

  const { donnees, erreur, setDonnees } = useDonnees(async () => {
    const [employes, niveaux] = await Promise.all([
      q<EmployeRow[]>(sb.from('employes').select('*').eq('magasin_id', magasin.id)
        .eq('actif', true).eq('planifiable', true).order('role').order('prenom')),
      q<{ employe_id: string; competence_id: string; niveau: Niveau }[]>(
        sb.from('employe_competences').select('employe_id, competence_id, niveau, employes!employe_competences_employe_id_fkey!inner(magasin_id)')
          .eq('employes.magasin_id', magasin.id)),
    ]);
    const grille = new Map<string, Niveau>();
    for (const n of niveaux) grille.set(`${n.employe_id}|${n.competence_id}`, n.niveau);
    return { employes, grille };
  }, [magasin.id]);

  if (erreur) return <Message type="erreur">{erreur}</Message>;
  if (!donnees) return <Chargement />;

  const niv = (e: string, c: string): Niveau => donnees.grille.get(`${e}|${c}`) ?? 'non_forme';

  const changer = (employeId: string, competenceId: string, niveau: Niveau) => {
    const ancien = niv(employeId, competenceId);
    const grille = new Map(donnees.grille);
    grille.set(`${employeId}|${competenceId}`, niveau);
    setDonnees({ ...donnees, grille });
    action.lancer(async () => {
      try {
        await q(sb.from('employe_competences').upsert(
          { employe_id: employeId, competence_id: competenceId, niveau, evalue_par: moi.id, evalue_le: new Date().toISOString() },
          { onConflict: 'employe_id,competence_id' },
        ));
      } catch (e) {
        const retour = new Map(grille);
        retour.set(`${employeId}|${competenceId}`, ancien);
        setDonnees({ ...donnees, grille: retour });
        throw e;
      }
    });
  };

  const categories = [...new Set(competences.map(c => c.categorie ?? 'Autres'))];
  const totalTous = tauxDe(donnees.employes.flatMap(e => competences.map(c => niv(e.id, c.id))));

  return (
    <div className="pile">
      <h1>Matrice de formation</h1>
      <div className="legende">
        {NIVEAUX.map(n => <span key={n.val} className={`badge ${n.classe}`}>{n.label}</span>)}
        <span className="muet petit">« Non concerné » est exclu des calculs. Compétences acquises = Maîtrisé + Autonome avec aide.</span>
      </div>
      <Message type="erreur">{action.erreur}</Message>
      <div className="tableau-defilant">
        <table className="matrice">
          <thead>
            <tr>
              <th rowSpan={2} className="col-nom">Nom</th>
              <th rowSpan={2}>Fonction</th>
              <th rowSpan={2}>Statut</th>
              {categories.map(cat => (
                <th key={cat} colSpan={competences.filter(c => (c.categorie ?? 'Autres') === cat).length}
                  className={`cat cat-${cat.toLowerCase()}`}>{cat}</th>
              ))}
              <th rowSpan={2}>Maîtrise complète</th>
              <th rowSpan={2}>Compétences acquises</th>
            </tr>
            <tr>
              {competences.map(c => <th key={c.id} className={`cat-${(c.categorie ?? 'autres').toLowerCase()}`}>{c.nom}</th>)}
            </tr>
          </thead>
          <tbody>
            {donnees.employes.map(e => {
              const t = tauxDe(competences.map(c => niv(e.id, c.id)));
              return (
                <tr key={e.id}>
                  <td className="col-nom"><Link to={`/equipe/${e.id}`}>{e.prenom} {e.nom}</Link></td>
                  <td>{LIB_ROLE[e.role]}</td>
                  <td>{e.mineur ? 'Mineur' : 'Majeur'}</td>
                  {competences.map(c => {
                    const n = niv(e.id, c.id);
                    return (
                      <td key={c.id} className={`cellule ${NIVEAUX.find(x => x.val === n)!.classe}`}>
                        <select value={n} onChange={ev => changer(e.id, c.id, ev.target.value as Niveau)}>
                          {NIVEAUX.map(x => <option key={x.val} value={x.val}>{x.label}</option>)}
                        </select>
                      </td>
                    );
                  })}
                  <td><Taux valeur={t.maitrise} /></td>
                  <td><Taux valeur={t.acquises} /></td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={3}>Taux de maîtrise complète</th>
              {competences.map(c => <td key={c.id}><Taux valeur={tauxDe(donnees.employes.map(e => niv(e.id, c.id))).maitrise} /></td>)}
              <td><Taux valeur={totalTous.maitrise} /></td><td />
            </tr>
            <tr>
              <th colSpan={3}>Taux de compétences acquises</th>
              {competences.map(c => <td key={c.id}><Taux valeur={tauxDe(donnees.employes.map(e => niv(e.id, c.id))).acquises} /></td>)}
              <td /><td><Taux valeur={totalTous.acquises} /></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
