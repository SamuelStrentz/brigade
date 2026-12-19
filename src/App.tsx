import { useCallback, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import type { Session as AuthSession } from '@supabase/supabase-js';
import { configOk, sb, q, VERSION } from './lib/supabase';
import { SessionCtx, type Session } from './lib/contexte';
import type { EmployeRow, Magasin } from './lib/types';
import { LIB_ROLE } from './lib/types';
import { chargerCompetences } from './lib/data';
import { Chargement, Message } from './components/ui';
import Connexion from './pages/Connexion';
import Bienvenue from './pages/Bienvenue';
import Planning from './pages/Planning';
import Equipe from './pages/Equipe';
import FicheEmploye from './pages/FicheEmploye';
import Matrice from './pages/Matrice';
import Conges from './pages/Conges';
import TableauBord from './pages/TableauBord';
import Reglages from './pages/Reglages';
import MonPlanning from './pages/MonPlanning';
import MesConges from './pages/MesConges';
import MonProfil from './pages/MonProfil';

export default function App() {
  const [auth, setAuth] = useState<AuthSession | null | undefined>(undefined);
  const [session, setSession] = useState<Session | null>(null);
  const [sansFiche, setSansFiche] = useState(false);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    if (!configOk) return;
    sb.auth.getSession().then(({ data }) => setAuth(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setAuth(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const charger = useCallback(async () => {
    if (!auth) { setSession(null); return; }
    try {
      const moi = await q<EmployeRow | null>(
        sb.from('employes').select('*').eq('user_id', auth.user.id).eq('actif', true).maybeSingle(),
      );
      if (!moi) { setSansFiche(true); setSession(null); return; }
      const magasin = await q<Magasin>(sb.from('magasins').select('*').eq('id', moi.magasin_id).single());
      const competences = await chargerCompetences(magasin.id);
      setSansFiche(false);
      setSession({
        email: auth.user.email ?? '',
        moi, magasin, competences,
        gestion: moi.role !== 'equipier',
        recharger: charger,
      });
      setErreur('');
    } catch (e) {
      setErreur((e as Error).message);
    }
  }, [auth]);

  useEffect(() => { charger(); }, [charger]);

  if (!configOk) {
    return (
      <div className="page-centre">
        <Message type="erreur">
          Configuration manquante : les variables VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY ne sont pas définies.
        </Message>
      </div>
    );
  }
  if (auth === undefined) return <Chargement />;
  if (!auth) return <Connexion />;
  if (erreur) return <div className="page-centre"><Message type="erreur">{erreur}</Message></div>;
  if (sansFiche) return <Bienvenue email={auth.user.email ?? ''} onFait={charger} />;
  if (!session) return <Chargement />;

  const liens = session.gestion
    ? [
        ['/', 'Planning'], ['/equipe', 'Équipe'], ['/matrice', 'Matrice'],
        ['/conges', 'Congés'], ['/tableau', 'Tableau de bord'], ['/reglages', 'Réglages'],
      ]
    : [['/', 'Mon planning'], ['/conges', 'Mes congés'], ['/profil', 'Mon profil']];

  return (
    <SessionCtx.Provider value={session}>
      <div className="appli">
        <header className="entete">
          <div className="marque">
            <span className="logo">B</span>
            <div>
              <strong>Brigade</strong>
              <small>{session.magasin.nom}</small>
            </div>
          </div>
          <div className="utilisateur">
            <span>{session.moi.prenom} · {LIB_ROLE[session.moi.role]}</span>
            <button className="lien" onClick={() => sb.auth.signOut()}>Déconnexion</button>
          </div>
        </header>
        <nav className="navigation">
          {liens.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === '/'}>{label}</NavLink>
          ))}
        </nav>
        <main className="contenu">
          <Routes>
            {session.gestion ? (
              <>
                <Route path="/" element={<Planning />} />
                <Route path="/equipe" element={<Equipe />} />
                <Route path="/equipe/:id" element={<FicheEmploye />} />
                <Route path="/matrice" element={<Matrice />} />
                <Route path="/conges" element={<Conges />} />
                <Route path="/tableau" element={<TableauBord />} />
                <Route path="/reglages" element={<Reglages />} />
              </>
            ) : (
              <>
                <Route path="/" element={<MonPlanning />} />
                <Route path="/conges" element={<MesConges />} />
                <Route path="/profil" element={<MonProfil />} />
              </>
            )}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        <footer className="pied">Brigade {VERSION}</footer>
      </div>
    </SessionCtx.Provider>
  );
}
