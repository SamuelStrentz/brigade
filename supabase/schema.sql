-- =====================================================================
-- Brigade — modèle de données 0.0.1
-- Cible : Supabase (Postgres 15+), région UE
-- À exécuter une seule fois dans l'éditeur SQL d'un projet vide.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Types
-- ---------------------------------------------------------------------
create type role_utilisateur as enum ('equipier', 'responsable', 'admin');

-- Référentiel de la matrice de formation
create type niveau_competence as enum ('non_forme', 'en_formation', 'autonome_aide', 'maitrise', 'non_concerne');

create type statut_conge as enum ('demande', 'valide', 'refuse');
create type type_conge   as enum ('conges_payes', 'maladie', 'absence_imprevue', 'autre');
create type source_affectation as enum ('auto', 'manuel');

-- ---------------------------------------------------------------------
-- 2. Structure : organisation (franchisé) > magasins
-- ---------------------------------------------------------------------
create table organisations (
  id         uuid primary key default gen_random_uuid(),
  nom        text not null,
  cree_le    timestamptz not null default now()
);

create table magasins (
  id                    uuid primary key default gen_random_uuid(),
  organisation_id       uuid not null references organisations(id) on delete cascade,
  nom                   text not null,
  ville                 text,
  -- Plage horaire autorisée pour les mineurs (à vérifier avec la direction)
  mineurs_debut         time not null default '06:00',
  mineurs_fin           time not null default '22:00',
  cree_le               timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 3. Employés
--    Créés par un responsable AVANT d'avoir un compte (user_id nul),
--    puis liés à auth.users quand l'équipier saisit son code.
-- ---------------------------------------------------------------------
create table employes (
  id             uuid primary key default gen_random_uuid(),
  magasin_id     uuid not null references magasins(id) on delete cascade,
  user_id        uuid unique references auth.users(id) on delete set null,
  prenom         text not null,
  nom            text not null default '',
  role           role_utilisateur not null default 'equipier',
  mineur         boolean not null default false,
  planifiable    boolean not null default true,   -- faux pour un admin qui ne travaille pas en magasin
  heures_contrat numeric(4,1),            -- heures hebdo
  date_entree    date,
  actif          boolean not null default true,
  cree_le        timestamptz not null default now()
);
create index on employes (magasin_id);

create table invitations (
  code        text primary key,
  employe_id  uuid not null references employes(id) on delete cascade,
  cree_par    uuid references employes(id) on delete set null,
  expire_le   timestamptz not null default now() + interval '7 days',
  utilise_le  timestamptz
);

-- ---------------------------------------------------------------------
-- 4. Référentiel de compétences (par organisation, activable par magasin)
-- ---------------------------------------------------------------------
create table competences (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  nom             text not null,
  categorie       text,                   -- "Ouverture", "Fermeture"
  ordre           smallint not null default 0,
  actif           boolean not null default true,
  unique (organisation_id, nom)
);

create table magasin_competences (
  magasin_id    uuid references magasins(id) on delete cascade,
  competence_id uuid references competences(id) on delete cascade,
  primary key (magasin_id, competence_id)
);

-- Absence de ligne = "Non formé"
create table employe_competences (
  employe_id    uuid references employes(id) on delete cascade,
  competence_id uuid references competences(id) on delete cascade,
  niveau        niveau_competence not null default 'non_forme',
  evalue_par    uuid references employes(id) on delete set null,
  evalue_le     timestamptz not null default now(),
  primary key (employe_id, competence_id)
);

create table historique_competences (
  id             bigint generated always as identity primary key,
  employe_id     uuid not null references employes(id) on delete cascade,
  competence_id  uuid not null references competences(id) on delete cascade,
  ancien_niveau  niveau_competence,
  nouveau_niveau niveau_competence not null,
  evalue_par     uuid references employes(id) on delete set null,
  le             timestamptz not null default now()
);

create or replace function trace_competence() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.niveau is distinct from old.niveau then
    insert into historique_competences (employe_id, competence_id, ancien_niveau, nouveau_niveau, evalue_par)
    values (new.employe_id, new.competence_id,
            case when tg_op = 'UPDATE' then old.niveau end,
            new.niveau, new.evalue_par);
  end if;
  return new;
end $$;

create trigger trg_trace_competence
after insert or update on employe_competences
for each row execute function trace_competence();

-- ---------------------------------------------------------------------
-- 5. Disponibilités et congés
-- ---------------------------------------------------------------------
create table disponibilites (
  id           uuid primary key default gen_random_uuid(),
  employe_id   uuid not null references employes(id) on delete cascade,
  jour_semaine smallint not null check (jour_semaine between 1 and 7), -- 1 = lundi
  heure_debut  time not null,
  heure_fin    time not null,                                          -- 24:00 autorisé
  check (heure_fin > heure_debut)
);

create table conges (
  id          uuid primary key default gen_random_uuid(),
  employe_id  uuid not null references employes(id) on delete cascade,
  debut       timestamptz not null,
  fin         timestamptz not null,
  type        type_conge not null default 'conges_payes',
  statut      statut_conge not null default 'demande',
  commentaire text,
  cree_le     timestamptz not null default now(),
  check (fin > debut)
);
create index on conges (employe_id, debut, fin);

-- ---------------------------------------------------------------------
-- 6. Modèles de shift, shifts, besoins et affectations
-- ---------------------------------------------------------------------
create table modeles_shift (
  id           uuid primary key default gen_random_uuid(),
  magasin_id   uuid not null references magasins(id) on delete cascade,
  libelle      text not null,                 -- ex. "Ouverture", "Fermeture"
  jours        smallint[] not null default '{1,2,3,4,5,6,7}',
  heure_debut  time not null,
  heure_fin    time not null,                 -- si < heure_debut : finit le lendemain
  effectif_min smallint not null check (effectif_min > 0),
  actif        boolean not null default true
);

create table modele_besoins (
  modele_id       uuid references modeles_shift(id) on delete cascade,
  competence_id   uuid references competences(id) on delete cascade,
  nb_min          smallint not null default 1,
  nb_maitrise_min smallint not null default 1,
  primary key (modele_id, competence_id),
  check (nb_maitrise_min <= nb_min)
);

create table shifts (
  id           uuid primary key default gen_random_uuid(),
  magasin_id   uuid not null references magasins(id) on delete cascade,
  modele_id    uuid references modeles_shift(id) on delete set null,
  debut        timestamptz not null,
  fin          timestamptz not null,
  libelle      text,
  effectif_min smallint not null check (effectif_min > 0),
  check (fin > debut)
);
create index on shifts (magasin_id, debut);
create unique index shifts_modele_unique on shifts (modele_id, debut) where modele_id is not null;

create table shift_besoins (
  shift_id        uuid references shifts(id) on delete cascade,
  competence_id   uuid references competences(id) on delete cascade,
  nb_min          smallint not null default 1,
  nb_maitrise_min smallint not null default 1,
  primary key (shift_id, competence_id),
  check (nb_maitrise_min <= nb_min)
);

create table affectations (
  id            uuid primary key default gen_random_uuid(),
  shift_id      uuid not null references shifts(id) on delete cascade,
  employe_id    uuid not null references employes(id) on delete cascade,
  competence_id uuid references competences(id) on delete set null,
  source        source_affectation not null default 'auto',
  verrouille    boolean not null default false,
  cree_le       timestamptz not null default now(),
  unique (shift_id, employe_id)
);

-- File de recalcul (traitée par l'appli côté responsable)
create table recalculs (
  id         bigint generated always as identity primary key,
  shift_id   uuid not null references shifts(id) on delete cascade,
  motif      text not null,
  demande_le timestamptz not null default now(),
  traite_le  timestamptz
);

-- Un congé validé retire la personne des shifts de la période (même verrouillés :
-- l'absence prime) et met les shifts concernés en file de recalcul.
create or replace function conge_declenche_recalcul() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.statut = 'valide' and (tg_op = 'INSERT' or old.statut is distinct from 'valide') then
    delete from affectations a
    using shifts s
    where a.shift_id = s.id
      and a.employe_id = new.employe_id
      and tstzrange(s.debut, s.fin) && tstzrange(new.debut, new.fin);

    insert into recalculs (shift_id, motif)
    select s.id, 'conge:' || new.id
    from shifts s
    join employes e on e.magasin_id = s.magasin_id and e.id = new.employe_id
    where tstzrange(s.debut, s.fin) && tstzrange(new.debut, new.fin)
      and s.fin > now();
  end if;
  return new;
end $$;

create trigger trg_conge_recalcul
after insert or update of statut on conges
for each row execute function conge_declenche_recalcul();

create table snapshots_charge (
  id               bigint generated always as identity primary key,
  shift_id         uuid not null references shifts(id) on delete cascade,
  le               timestamptz not null default now(),
  effectif_min     smallint not null,
  effectif_affecte smallint not null,
  surcharge_pct    numeric(6,1)
);

-- ---------------------------------------------------------------------
-- 7. Vues d'analyse (mêmes règles que la matrice de formation)
--    Maîtrise complète   = Maîtrisé / postes concernés
--    Compétences acquises = (Maîtrisé + Autonome avec aide) / postes concernés
--    "Non concerné" est exclu des calculs, une case vide vaut "Non formé".
-- ---------------------------------------------------------------------
create view v_niveaux as
select e.id as employe_id, e.magasin_id, c.id as competence_id,
       coalesce(ec.niveau, 'non_forme') as niveau
from employes e
join magasin_competences mc on mc.magasin_id = e.magasin_id
join competences c on c.id = mc.competence_id and c.actif
left join employe_competences ec on ec.employe_id = e.id and ec.competence_id = c.id
where e.actif and e.planifiable;

create view v_autonomie_employe as
select e.id as employe_id, e.magasin_id, e.prenom, e.nom, e.role, e.mineur,
       count(*) filter (where n.niveau <> 'non_concerne') as nb_concernes,
       round(100.0 * count(*) filter (where n.niveau = 'maitrise')
             / nullif(count(*) filter (where n.niveau <> 'non_concerne'), 0), 0) as taux_maitrise_pct,
       round(100.0 * count(*) filter (where n.niveau in ('maitrise', 'autonome_aide'))
             / nullif(count(*) filter (where n.niveau <> 'non_concerne'), 0), 0) as taux_acquises_pct
from employes e
left join v_niveaux n on n.employe_id = e.id
where e.actif and e.planifiable
group by e.id;

create view v_besoins_formation as
select n.magasin_id, c.id as competence_id, c.nom, c.categorie, c.ordre,
       count(*) filter (where n.niveau <> 'non_concerne') as nb_concernes,
       count(*) filter (where n.niveau = 'maitrise')      as nb_maitrise,
       count(*) filter (where n.niveau = 'autonome_aide') as nb_autonome_aide,
       count(*) filter (where n.niveau = 'en_formation')  as nb_en_formation,
       count(*) filter (where n.niveau = 'non_forme')     as nb_non_forme,
       round(100.0 * count(*) filter (where n.niveau = 'maitrise')
             / nullif(count(*) filter (where n.niveau <> 'non_concerne'), 0), 0) as taux_maitrise_pct,
       round(100.0 * count(*) filter (where n.niveau in ('maitrise', 'autonome_aide'))
             / nullif(count(*) filter (where n.niveau <> 'non_concerne'), 0), 0) as taux_acquises_pct
from v_niveaux n
join competences c on c.id = n.competence_id
group by n.magasin_id, c.id;

-- ---------------------------------------------------------------------
-- 8. Sécurité : fonctions d'aide
-- ---------------------------------------------------------------------
create or replace function mon_employe_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from employes where user_id = auth.uid() and actif limit 1;
$$;

create or replace function mon_role() returns role_utilisateur
language sql stable security definer set search_path = public as $$
  select role from employes where user_id = auth.uid() and actif limit 1;
$$;

create or replace function mon_magasin() returns uuid
language sql stable security definer set search_path = public as $$
  select magasin_id from employes where user_id = auth.uid() and actif limit 1;
$$;

create or replace function mon_organisation() returns uuid
language sql stable security definer set search_path = public as $$
  select m.organisation_id from employes e join magasins m on m.id = e.magasin_id
  where e.user_id = auth.uid() and e.actif limit 1;
$$;

-- Vrai si l'utilisateur gère ce magasin (responsable du magasin ou admin de l'organisation)
create or replace function gere_magasin(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(case mon_role()
    when 'admin' then exists (select 1 from magasins where id = m and organisation_id = mon_organisation())
    when 'responsable' then m = mon_magasin()
    else false end, false);
$$;

create or replace function magasin_de(emp uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select magasin_id from employes where id = emp;
$$;

create or replace function magasin_du_shift(s uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select magasin_id from shifts where id = s;
$$;

create or replace function magasin_du_modele(m uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select magasin_id from modeles_shift where id = m;
$$;

-- ---------------------------------------------------------------------
-- 9. Fonctions métier appelées par l'appli
-- ---------------------------------------------------------------------

-- Premier lancement : crée l'organisation, le magasin, l'admin et le référentiel
create or replace function creer_organisation(p_org text, p_magasin text, p_prenom text, p_nom text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_mag uuid; v_emp uuid;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if exists (select 1 from employes where user_id = auth.uid()) then
    raise exception 'Ce compte est déjà rattaché à un magasin';
  end if;

  insert into organisations (nom) values (p_org) returning id into v_org;
  insert into magasins (organisation_id, nom) values (v_org, p_magasin) returning id into v_mag;
  insert into employes (magasin_id, user_id, prenom, nom, role, planifiable)
  values (v_mag, auth.uid(), p_prenom, coalesce(p_nom, ''), 'admin', false) returning id into v_emp;

  insert into competences (organisation_id, nom, categorie, ordre) values
    (v_org, 'Open cuisine',   'Ouverture', 1),
    (v_org, 'Open comptoir',  'Ouverture', 2),
    (v_org, 'Open filtrage',  'Ouverture', 3),
    (v_org, 'Open lobby',     'Ouverture', 4),
    (v_org, 'Close cuisine',  'Fermeture', 5),
    (v_org, 'Close comptoir', 'Fermeture', 6),
    (v_org, 'Close grill',    'Fermeture', 7),
    (v_org, 'Close lobby',    'Fermeture', 8),
    (v_org, 'Close plonge',   'Fermeture', 9);

  insert into magasin_competences (magasin_id, competence_id)
  select v_mag, id from competences where organisation_id = v_org;

  return v_mag;
end $$;

-- Rejoindre un magasin avec un code
create or replace function rejoindre_magasin(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_emp uuid;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if exists (select 1 from employes where user_id = auth.uid()) then
    raise exception 'Ce compte est déjà rattaché à un employé';
  end if;
  select employe_id into v_emp from invitations
  where code = upper(trim(p_code)) and utilise_le is null and expire_le > now()
  for update;
  if v_emp is null then raise exception 'Code invalide ou expiré'; end if;
  update employes set user_id = auth.uid() where id = v_emp and user_id is null;
  if not found then raise exception 'Cette fiche est déjà liée à un compte'; end if;
  update invitations set utilise_le = now() where code = upper(trim(p_code));
  return v_emp;
end $$;

-- ---------------------------------------------------------------------
-- 10. RLS
-- ---------------------------------------------------------------------
alter table organisations          enable row level security;
alter table magasins               enable row level security;
alter table employes               enable row level security;
alter table invitations            enable row level security;
alter table competences            enable row level security;
alter table magasin_competences    enable row level security;
alter table employe_competences    enable row level security;
alter table historique_competences enable row level security;
alter table disponibilites         enable row level security;
alter table conges                 enable row level security;
alter table modeles_shift          enable row level security;
alter table modele_besoins         enable row level security;
alter table shifts                 enable row level security;
alter table shift_besoins          enable row level security;
alter table affectations           enable row level security;
alter table recalculs              enable row level security;
alter table snapshots_charge       enable row level security;

-- Organisation / magasins
create policy org_lecture on organisations for select using (id = mon_organisation());
create policy org_admin on organisations for update
  using (mon_role() = 'admin' and id = mon_organisation());
create policy mag_lecture on magasins for select using (organisation_id = mon_organisation());
create policy mag_gestion on magasins for update using (gere_magasin(id)) with check (gere_magasin(id));
create policy mag_admin on magasins for insert
  with check (mon_role() = 'admin' and organisation_id = mon_organisation());

-- Employés : collègues visibles, gestion par responsable/admin
create policy emp_lecture on employes for select
  using (magasin_id = mon_magasin() or gere_magasin(magasin_id));
create policy emp_gestion on employes for all
  using (gere_magasin(magasin_id)) with check (gere_magasin(magasin_id));

create policy inv_gestion on invitations for all
  using (gere_magasin(magasin_de(employe_id))) with check (gere_magasin(magasin_de(employe_id)));

-- Référentiel : lecture par tous, écriture admin
create policy comp_lecture on competences for select using (organisation_id = mon_organisation());
create policy comp_admin on competences for all
  using (mon_role() = 'admin' and organisation_id = mon_organisation())
  with check (mon_role() = 'admin' and organisation_id = mon_organisation());
create policy magcomp_lecture on magasin_competences for select
  using (magasin_id = mon_magasin() or gere_magasin(magasin_id));
create policy magcomp_gestion on magasin_competences for all
  using (gere_magasin(magasin_id)) with check (gere_magasin(magasin_id));

-- Niveaux : chacun voit les siens, le responsable voit et évalue son magasin
create policy empcomp_lecture on employe_competences for select
  using (employe_id = mon_employe_id() or gere_magasin(magasin_de(employe_id)));
create policy empcomp_gestion on employe_competences for all
  using (gere_magasin(magasin_de(employe_id))) with check (gere_magasin(magasin_de(employe_id)));
create policy histo_lecture on historique_competences for select
  using (employe_id = mon_employe_id() or gere_magasin(magasin_de(employe_id)));

-- Disponibilités
create policy dispo_perso on disponibilites for all
  using (employe_id = mon_employe_id()) with check (employe_id = mon_employe_id());
create policy dispo_gestion on disponibilites for all
  using (gere_magasin(magasin_de(employe_id))) with check (gere_magasin(magasin_de(employe_id)));

-- Congés : l'équipier demande, le responsable valide
create policy conge_lecture_perso on conges for select using (employe_id = mon_employe_id());
create policy conge_demande on conges for insert
  with check (employe_id = mon_employe_id() and statut = 'demande');
create policy conge_annulation on conges for delete
  using (employe_id = mon_employe_id() and statut = 'demande');
create policy conge_gestion on conges for all
  using (gere_magasin(magasin_de(employe_id))) with check (gere_magasin(magasin_de(employe_id)));

-- Modèles de shift
create policy modele_lecture on modeles_shift for select
  using (magasin_id = mon_magasin() or gere_magasin(magasin_id));
create policy modele_gestion on modeles_shift for all
  using (gere_magasin(magasin_id)) with check (gere_magasin(magasin_id));
create policy mbesoin_lecture on modele_besoins for select
  using (magasin_du_modele(modele_id) = mon_magasin() or gere_magasin(magasin_du_modele(modele_id)));
create policy mbesoin_gestion on modele_besoins for all
  using (gere_magasin(magasin_du_modele(modele_id))) with check (gere_magasin(magasin_du_modele(modele_id)));

-- Shifts, besoins, affectations : lecture par le magasin, écriture responsable/admin
create policy shift_lecture on shifts for select
  using (magasin_id = mon_magasin() or gere_magasin(magasin_id));
create policy shift_gestion on shifts for all
  using (gere_magasin(magasin_id)) with check (gere_magasin(magasin_id));

create policy besoin_lecture on shift_besoins for select
  using (magasin_du_shift(shift_id) = mon_magasin() or gere_magasin(magasin_du_shift(shift_id)));
create policy besoin_gestion on shift_besoins for all
  using (gere_magasin(magasin_du_shift(shift_id))) with check (gere_magasin(magasin_du_shift(shift_id)));

create policy aff_lecture on affectations for select
  using (magasin_du_shift(shift_id) = mon_magasin() or gere_magasin(magasin_du_shift(shift_id)));
create policy aff_gestion on affectations for all
  using (gere_magasin(magasin_du_shift(shift_id))) with check (gere_magasin(magasin_du_shift(shift_id)));

create policy recalc_gestion on recalculs for all
  using (gere_magasin(magasin_du_shift(shift_id))) with check (gere_magasin(magasin_du_shift(shift_id)));
create policy snap_gestion on snapshots_charge for all
  using (gere_magasin(magasin_du_shift(shift_id))) with check (gere_magasin(magasin_du_shift(shift_id)));

-- Les vues appliquent les droits de l'utilisateur qui les lit
alter view v_niveaux           set (security_invoker = true);
alter view v_autonomie_employe set (security_invoker = true);
alter view v_besoins_formation set (security_invoker = true);

-- ---------------------------------------------------------------------
-- 11. Droits d'accès via l'API (la RLS filtre ensuite ligne par ligne)
-- ---------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke all on all tables in schema public from anon;
