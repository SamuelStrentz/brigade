import { createContext, useContext } from 'react';
import type { Competence, EmployeRow, Magasin } from './types';

export interface Session {
  email: string;
  moi: EmployeRow;
  magasin: Magasin;
  competences: Competence[];
  gestion: boolean;            // responsable ou admin
  recharger: () => Promise<void>;
}

export const SessionCtx = createContext<Session | null>(null);

export function useSession(): Session {
  const s = useContext(SessionCtx);
  if (!s) throw new Error('Session absente');
  return s;
}
