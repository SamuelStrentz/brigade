import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Niveau } from '../lib/allocation';
import { infoNiveau } from '../lib/types';

export function Carte({ titre, actions, children }: { titre?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="carte">
      {(titre || actions) && (
        <header className="carte-titre">
          {titre && <h2>{titre}</h2>}
          {actions && <div className="actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Message({ type = 'info', children }: { type?: 'info' | 'erreur' | 'succes' | 'alerte'; children: ReactNode }) {
  if (!children) return null;
  return <div className={`message ${type}`}>{children}</div>;
}

export function Champ({ label, children, aide }: { label: string; children: ReactNode; aide?: string }) {
  return (
    <label className="champ">
      <span>{label}</span>
      {children}
      {aide && <small>{aide}</small>}
    </label>
  );
}

const COURTS: Record<Niveau, string> = {
  maitrise: 'Maîtrisé', autonome_aide: 'Avec aide', en_formation: 'Formation', non_forme: 'Non formé', non_concerne: 'N/C',
};

export function BadgeNiveau({ niveau, court = false }: { niveau: Niveau; court?: boolean }) {
  const i = infoNiveau(niveau);
  const texte = court ? COURTS[niveau] : i.label;
  return <span className={`badge ${i.classe}`}>{texte}</span>;
}

export function Taux({ valeur }: { valeur: number | null | undefined }) {
  if (valeur == null) return <span className="muet">–</span>;
  const classe = valeur >= 75 ? 'taux-bon' : valeur >= 40 ? 'taux-moyen' : 'taux-faible';
  return <span className={`taux ${classe}`}>{Math.round(valeur)} %</span>;
}

export function Chargement() {
  return <div className="chargement">Chargement…</div>;
}

// Charge des données asynchrones avec gestion d'erreur et rechargement
export function useDonnees<T>(charger: () => Promise<T>, deps: unknown[]) {
  const [donnees, setDonnees] = useState<T | null>(null);
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recharger = useCallback(async () => {
    setEnCours(true);
    try {
      setDonnees(await charger());
      setErreur('');
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setEnCours(false);
    }
  }, deps);
  useEffect(() => { recharger(); }, [recharger]);
  return { donnees, erreur, enCours, recharger, setDonnees };
}

// Exécute une action et expose son état (bouton désactivé, message)
export function useAction() {
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState('');
  const [succes, setSucces] = useState('');
  const lancer = async (action: () => Promise<string | void>) => {
    setEnCours(true);
    setErreur('');
    setSucces('');
    try {
      const m = await action();
      if (m) setSucces(m);
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setEnCours(false);
    }
  };
  return { enCours, erreur, succes, lancer, setErreur, setSucces };
}
