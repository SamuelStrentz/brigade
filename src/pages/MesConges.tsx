import { useSession } from '../lib/contexte';
import ListeConges from '../components/ListeConges';

export default function MesConges() {
  const { moi } = useSession();
  return (
    <div className="pile">
      <h1>Mes congés</h1>
      <ListeConges employeId={moi.id} gestion={false} />
    </div>
  );
}
