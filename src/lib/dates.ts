// L'appli est utilisée en France : l'heure du navigateur fait foi.
export const JOUR_MS = 86_400_000;

export function lundiDe(d: Date): Date {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const jour = (r.getDay() + 6) % 7; // 0 = lundi
  r.setDate(r.getDate() - jour);
  return r;
}

export function ajouterJours(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

const deux = (n: number) => String(n).padStart(2, '0');

export const isoDate = (d: Date) => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
export const heure = (d: Date) => `${deux(d.getHours())}:${deux(d.getMinutes())}`;
export const hhmm = (t: string) => t.slice(0, 5);

// "2027-01-05" + "11:30" -> Date locale
export function combiner(date: string, h: string): Date {
  const [y, m, j] = date.split('-').map(Number);
  const [hh, mm] = h.split(':').map(Number);
  return new Date(y, m - 1, j, hh, mm || 0);
}

// Valeur pour <input type="datetime-local">
export const versChampDateHeure = (d: Date) => `${isoDate(d)}T${heure(d)}`;
export const depuisChampDateHeure = (v: string) => {
  const [date, h] = v.split('T');
  return combiner(date, h);
};

export const fmtJour = (d: Date) =>
  d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

export const fmtDateCourte = (d: Date) =>
  d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

export const fmtDateHeure = (d: Date) =>
  `${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} ${heure(d)}`;

export const fmtPlage = (debut: Date, fin: Date) => `${heure(debut)} – ${heure(fin)}`;

export const estHeureValide = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(v);
