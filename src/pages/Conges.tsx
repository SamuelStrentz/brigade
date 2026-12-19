import ListeConges from '../components/ListeConges';

export default function Conges() {
  return (
    <div className="pile">
      <h1>Congés et absences</h1>
      <ListeConges gestion />
    </div>
  );
}
