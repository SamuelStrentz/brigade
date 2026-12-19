import { useState, type FormEvent } from 'react';
import { sb, q } from '../lib/supabase';
import { Carte, Champ, Message, useAction } from '../components/ui';

export default function Bienvenue({ email, onFait }: { email: string; onFait: () => Promise<void> }) {
  const [code, setCode] = useState('');
  const [org, setOrg] = useState({ organisation: '', magasin: '', prenom: '', nom: '' });
  const rejoindre = useAction();
  const creer = useAction();

  const validerCode = (e: FormEvent) => {
    e.preventDefault();
    rejoindre.lancer(async () => {
      await q(sb.rpc('rejoindre_magasin', { p_code: code }));
      await onFait();
    });
  };

  const validerCreation = (e: FormEvent) => {
    e.preventDefault();
    creer.lancer(async () => {
      await q(sb.rpc('creer_organisation', {
        p_org: org.organisation, p_magasin: org.magasin, p_prenom: org.prenom, p_nom: org.nom,
      }));
      await onFait();
    });
  };

  return (
    <div className="page-centre">
      <div className="pile formulaire-etroit">
        <p className="muet centre">Connecté en tant que {email} · <button className="lien" onClick={() => sb.auth.signOut()}>Déconnexion</button></p>

        <Carte titre="J'ai un code d'invitation">
          <form onSubmit={validerCode} className="pile">
            <p className="muet">Ton responsable t'a transmis un code à 6 caractères.</p>
            <Champ label="Code">
              <input required maxLength={6} className="code" value={code}
                onChange={e => setCode(e.target.value.toUpperCase())} placeholder="ABC123" />
            </Champ>
            <Message type="erreur">{rejoindre.erreur}</Message>
            <button className="principal" disabled={rejoindre.enCours}>Rejoindre mon magasin</button>
          </form>
        </Carte>

        <Carte titre="Déployer un nouveau magasin">
          <form onSubmit={validerCreation} className="pile">
            <p className="muet">Tu deviens administrateur. Le référentiel de compétences est créé automatiquement.</p>
            <Champ label="Organisation (franchisé)">
              <input required value={org.organisation} onChange={e => setOrg({ ...org, organisation: e.target.value })} />
            </Champ>
            <Champ label="Magasin">
              <input required value={org.magasin} onChange={e => setOrg({ ...org, magasin: e.target.value })} placeholder="Peipin" />
            </Champ>
            <div className="ligne">
              <Champ label="Prénom">
                <input required value={org.prenom} onChange={e => setOrg({ ...org, prenom: e.target.value })} />
              </Champ>
              <Champ label="Nom">
                <input value={org.nom} onChange={e => setOrg({ ...org, nom: e.target.value })} />
              </Champ>
            </div>
            <Message type="erreur">{creer.erreur}</Message>
            <button className="principal" disabled={creer.enCours}>Créer l'organisation</button>
          </form>
        </Carte>
      </div>
    </div>
  );
}
