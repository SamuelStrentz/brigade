import { useState, type FormEvent } from 'react';
import { sb, traduireErreur, VERSION } from '../lib/supabase';
import { Champ, Message, useAction } from '../components/ui';

export default function Connexion() {
  const [creation, setCreation] = useState(false);
  const [email, setEmail] = useState('');
  const [mdp, setMdp] = useState('');
  const action = useAction();

  const valider = (e: FormEvent) => {
    e.preventDefault();
    action.lancer(async () => {
      if (creation) {
        const { data, error } = await sb.auth.signUp({ email, password: mdp });
        if (error) throw new Error(traduireErreur(error.message));
        if (!data.session) return 'Compte créé. Clique sur le lien reçu par email, puis reviens te connecter.';
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password: mdp });
        if (error) throw new Error(traduireErreur(error.message));
      }
    });
  };

  return (
    <div className="page-centre">
      <form className="carte formulaire-etroit" onSubmit={valider}>
        <div className="marque grande">
          <span className="logo">B</span>
          <div>
            <strong>Brigade</strong>
            <small>Compétences et planning d'équipe</small>
          </div>
        </div>
        <h2>{creation ? 'Créer un compte' : 'Connexion'}</h2>
        <Champ label="Email">
          <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
        </Champ>
        <Champ label="Mot de passe" aide={creation ? '6 caractères minimum' : undefined}>
          <input type="password" required minLength={6} autoComplete={creation ? 'new-password' : 'current-password'}
            value={mdp} onChange={e => setMdp(e.target.value)} />
        </Champ>
        <Message type="erreur">{action.erreur}</Message>
        <Message type="succes">{action.succes}</Message>
        <button className="principal" disabled={action.enCours}>
          {creation ? 'Créer mon compte' : 'Se connecter'}
        </button>
        <button type="button" className="lien" onClick={() => { setCreation(!creation); action.setErreur(''); }}>
          {creation ? "J'ai déjà un compte" : 'Pas encore de compte ? En créer un'}
        </button>
        <p className="muet petit centre">Version {VERSION}</p>
      </form>
    </div>
  );
}
