import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const cle = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const configOk = Boolean(url && cle);
export const sb = createClient(url || 'http://localhost', cle || 'cle-absente');
export const VERSION = __VERSION__;

// Exécute une requête Supabase et lève une erreur lisible
export async function q<T>(requete: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await requete;
  if (error) throw new Error(traduireErreur(error.message));
  return data as T;
}

export function traduireErreur(m: string): string {
  if (m.includes('Invalid login credentials')) return 'Email ou mot de passe incorrect.';
  if (m.includes('User already registered')) return 'Un compte existe déjà avec cet email.';
  if (m.includes('Password should be at least')) return 'Le mot de passe doit faire au moins 6 caractères.';
  if (m.includes('Email not confirmed')) return "L'email n'est pas encore confirmé : clique sur le lien reçu.";
  if (m.includes('row-level security')) return "Action non autorisée pour ton profil.";
  if (m.includes('duplicate key')) return 'Cet élément existe déjà.';
  return m;
}
