import { sb, q } from '../lib/supabase';
import { useSession } from '../lib/contexte';
import { SELECT_SHIFT } from '../lib/data';
import type { AffectationRow, ShiftRow } from '../lib/types';
import { ajouterJours, fmtJour, fmtPlage } from '../lib/dates';
import { Carte, Chargement, Message, useDonnees } from '../components/ui';

export default function MonPlanning() {
  const { moi, magasin, competences } = useSession();
  const noms = new Map(competences.map(c => [c.id, c.nom]));

  const { donnees, erreur } = useDonnees(async () => {
    const debut = new Date();
    debut.setHours(0, 0, 0, 0);
    const mesAffs = await q<(AffectationRow & { shifts: ShiftRow })[]>(
      sb.from('affectations').select(`*, shifts!inner(${SELECT_SHIFT})`)
        .eq('employe_id', moi.id)
        .gte('shifts.debut', debut.toISOString()).lt('shifts.debut', ajouterJours(debut, 28).toISOString()),
    );
    const ids = mesAffs.map(a => a.shift_id);
    const collegues = ids.length
      ? await q<(AffectationRow & { employes: { prenom: string } })[]>(
        sb.from('affectations').select('*, employes(prenom)').in('shift_id', ids).neq('employe_id', moi.id))
      : [];
    return { mesAffs: mesAffs.sort((a, b) => Date.parse(a.shifts.debut) - Date.parse(b.shifts.debut)), collegues };
  }, [moi.id, magasin.id]);

  if (erreur) return <Message type="erreur">{erreur}</Message>;
  if (!donnees) return <Chargement />;

  return (
    <div className="pile">
      <h1>Mon planning</h1>
      {!donnees.mesAffs.length && <Message>Aucun shift prévu sur les 4 prochaines semaines.</Message>}
      {donnees.mesAffs.map(a => {
        const s = a.shifts;
        const avec = donnees.collegues.filter(c => c.shift_id === s.id);
        return (
          <Carte key={a.id} titre={<>{fmtJour(new Date(s.debut))}</>}>
            <p><strong>{s.libelle || 'Shift'}</strong> · {fmtPlage(new Date(s.debut), new Date(s.fin))}</p>
            <p>Poste : <strong>{a.competence_id ? noms.get(a.competence_id) ?? 'Poste' : 'Renfort'}</strong></p>
            {avec.length > 0 && <p className="muet petit">Avec {avec.map(c => c.employes.prenom).join(', ')}</p>}
          </Carte>
        );
      })}
    </div>
  );
}
