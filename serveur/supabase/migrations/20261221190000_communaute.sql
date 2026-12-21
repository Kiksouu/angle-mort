-- Comptes, ajouts, votes et modération.
--
-- Les tables vivent dans « prive », que l'API n'expose pas. Un membre n'agit que par les fonctions
-- de « public », et chacune commence par vérifier qui appelle. Un refus ordinaire est une valeur de
-- retour : une erreur SQL finirait dans les journaux, avec la position envoyée.

create extension if not exists http with schema extensions;
create extension if not exists pg_cron;

create schema prive;
revoke all on schema prive from public, anon;
grant usage on schema prive to authenticated;

-- ——— Tables ———

create table prive.reglages (
  rayon_m double precision not null default 20,
  precision_max_m double precision not null default 30,
  jours_entre_votes int not null default 30,
  jours_votes int not null default 90,
  oui_verifiee int not null default 2,
  non_masquee int not null default 2,
  confirmations int not null default 2,
  deplacement_max_m double precision not null default 60,
  ajouts_par_jour int not null default 30,
  commentaires_par_jour int not null default 50,
  photos_par_jour int not null default 20,
  seule boolean primary key default true check (seule)
);
insert into prive.reglages default values;

create table prive.profils (
  id uuid primary key references auth.users on delete cascade,
  pseudo text not null check (pseudo ~ '^[A-Za-z0-9_-]{2,20}$'),
  role text not null default 'utilisateur' check (role in ('utilisateur', 'moderateur', 'admin')),
  suspendu boolean not null default false,
  cree_le timestamptz not null default now()
);
create unique index profils_pseudo on prive.profils (lower(pseudo));

create table prive.invitations (
  code text primary key,
  role text not null default 'utilisateur' check (role in ('utilisateur', 'moderateur', 'admin')),
  restantes int not null check (restantes >= 0),
  expire_le timestamptz,
  cree_par uuid references prive.profils on delete set null
);

-- Copie des positions OSM, lue dans le paquet public : sert à vérifier qu'on vote bien sur place.
create table prive.cameras_osm (
  id text primary key,
  lon double precision not null,
  lat double precision not null,
  presente boolean not null default true
);

create table prive.cameras (
  id text primary key default 'com-' || gen_random_uuid(),
  lon double precision not null,
  lat double precision not null,
  type text not null check (type in ('fixe', 'dome', 'rotative', 'panoramique', 'inconnu')),
  direction double precision check (direction >= 0 and direction < 360),
  support text check (length(support) <= 40),
  auteur uuid references prive.profils on delete set null,
  cree_le timestamptz not null default now()
);

-- Absente : à confirmer. Avec « par_moderateur », les votes ne changent plus rien.
create table prive.etats (
  camera text primary key,
  statut text not null check (statut in ('verifiee', 'masquee', 'retiree')),
  par_moderateur boolean not null default false
);

create table prive.votes (
  id bigint generated always as identity primary key,
  camera text not null,
  auteur uuid not null references prive.profils on delete cascade,
  existe boolean not null,
  cree_le timestamptz not null default now()
);
create index votes_camera on prive.votes (camera, auteur, cree_le desc);

create table prive.propositions (
  id uuid primary key default gen_random_uuid(),
  camera text not null,
  auteur uuid references prive.profils on delete set null,
  type text check (type in ('fixe', 'dome', 'rotative', 'panoramique', 'inconnu')),
  direction double precision check (direction >= 0 and direction < 360),
  -- La direction relevée est fausse et personne ne connaît la bonne : la zone redevient prudente.
  direction_inconnue boolean not null default false,
  lon double precision,
  lat double precision,
  support text check (length(support) <= 40),
  statut text not null default 'ouverte' check (statut in ('ouverte', 'appliquee', 'refusee')),
  cree_le timestamptz not null default now(),
  decide_le timestamptz
);
create index propositions_camera on prive.propositions (camera, statut);

create table prive.confirmations (
  proposition uuid references prive.propositions on delete cascade,
  auteur uuid references prive.profils on delete cascade,
  primary key (proposition, auteur)
);

create table prive.aimes (
  camera text,
  auteur uuid references prive.profils on delete cascade,
  primary key (camera, auteur)
);

create table prive.commentaires (
  id uuid primary key default gen_random_uuid(),
  camera text not null,
  auteur uuid not null references prive.profils on delete cascade,
  texte text not null check (length(texte) between 1 and 500),
  masque boolean not null default false,
  cree_le timestamptz not null default now()
);
create index commentaires_camera on prive.commentaires (camera, cree_le desc);

create table prive.signalements (
  commentaire uuid references prive.commentaires on delete cascade,
  auteur uuid references prive.profils on delete cascade,
  primary key (commentaire, auteur)
);

create table prive.photos (
  id uuid primary key default gen_random_uuid(),
  camera text not null,
  auteur uuid not null references prive.profils on delete cascade,
  chemin text not null unique,
  -- Le fichier examiné, et pas un autre déposé plus tard au même endroit.
  objet uuid not null,
  statut text not null default 'attente' check (statut in ('attente', 'validee', 'refusee')),
  cree_le timestamptz not null default now()
);
create index photos_camera on prive.photos (camera, statut);

create table prive.journal (
  id bigint generated always as identity primary key,
  moderateur uuid references prive.profils on delete set null,
  objet text not null,
  cible text not null,
  decision text not null,
  le timestamptz not null default now()
);

-- Ceinture et bretelles : même si le schéma était exposé un jour, aucune ligne ne sortirait.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'prive' loop
    execute format('alter table prive.%I enable row level security', t);
    execute format('revoke all on prive.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ——— Qui appelle ———

create function prive.est_membre() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from prive.profils where id = auth.uid() and not suspendu);
$$;

create function prive.est_moderateur() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from prive.profils where id = auth.uid() and not suspendu and role in ('moderateur', 'admin'));
$$;

create function prive.exiger_membre() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not prive.est_membre() then raise exception 'acces' using errcode = '42501'; end if;
  return auth.uid();
end $$;

create function prive.exiger_moderateur() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not prive.est_moderateur() then raise exception 'acces' using errcode = '42501'; end if;
  return auth.uid();
end $$;

-- ——— Inscription ———

create function public.verifier_invitation(p_code text, p_pseudo text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from prive.invitations
      where code = lower(trim(p_code)) and restantes > 0 and (expire_le is null or expire_le > now())) then 'code'
    when coalesce(p_pseudo, '') !~ '^[A-Za-z0-9_-]{2,20}$' then 'pseudo'
    when exists (select 1 from prive.profils where lower(pseudo) = lower(p_pseudo)) then 'pris'
    else 'ok' end;
$$;

-- Dans la même transaction que la création du compte : sans invitation valable, rien n'est créé.
create function prive.nouveau_compte() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_pseudo text := new.raw_user_meta_data ->> 'pseudo';
  v_role text;
begin
  if new.email is distinct from lower(v_pseudo) || '@angle-mort.invalid' then raise exception 'adresse'; end if;
  update prive.invitations set restantes = restantes - 1
    where code = lower(trim(new.raw_user_meta_data ->> 'code')) and restantes > 0 and (expire_le is null or expire_le > now())
    returning role into v_role;
  if v_role is null then raise exception 'invitation'; end if;
  insert into prive.profils (id, pseudo, role) values (new.id, v_pseudo, v_role);
  return new;
end $$;
create trigger nouveau_compte after insert on auth.users for each row execute function prive.nouveau_compte();

-- L'adresse porte le pseudo : la changer permettrait de prendre celui d'un autre.
create function prive.adresse_figee() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email is distinct from old.email or coalesce(new.email_change, '') <> '' then raise exception 'adresse'; end if;
  return new;
end $$;
create trigger adresse_figee before update on auth.users for each row execute function prive.adresse_figee();

create function public.mon_profil() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('pseudo', pseudo, 'role', role, 'suspendu', suspendu) from prive.profils where id = auth.uid();
$$;

-- Ouverte aussi à un membre suspendu : partir reste un droit.
create function public.supprimer_mon_compte() returns text
language plpgsql security definer set search_path = '' as $$
declare v_cameras text[] := (select array_agg(distinct camera) from prive.votes where auteur = auth.uid());
begin
  if auth.uid() is null then raise exception 'acces' using errcode = '42501'; end if;
  delete from auth.users where id = auth.uid();
  perform prive.recalculer_statut(c) from unnest(v_cameras) c;
  return 'ok';
end $$;

-- ——— Caméras ———

create function prive.distance_m(lon1 double precision, lat1 double precision, lon2 double precision, lat2 double precision)
returns double precision language sql immutable set search_path = '' as $$
  select sqrt(power((lon1 - lon2) * 111320 * cos(radians((lat1 + lat2) / 2)), 2) + power((lat1 - lat2) * 111132, 2));
$$;

-- Position actuelle : la dernière correction appliquée, sinon celle d'origine. Aucune ligne si la caméra est inconnue.
create function prive.position_de(p_camera text) returns table (lon double precision, lat double precision)
language sql stable security definer set search_path = '' as $$
  with origine as (
    select o.lon, o.lat from prive.cameras_osm o where o.id = p_camera and o.presente
    union all
    select c.lon, c.lat from prive.cameras c where c.id = p_camera
  ), corrigee as (
    select p.lon, p.lat from prive.propositions p
    where p.camera = p_camera and p.statut = 'appliquee' and p.lon is not null
    order by p.decide_le desc limit 1
  )
  select coalesce((select c.lon from corrigee c), o.lon), coalesce((select c.lat from corrigee c), o.lat) from origine o;
$$;

create function prive.sur_place(p_camera text, p_lon double precision, p_lat double precision, p_precision double precision)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  r prive.reglages := (select x from prive.reglages x);
  v_lon double precision;
  v_lat double precision;
begin
  select p.lon, p.lat into v_lon, v_lat from prive.position_de(p_camera) p;
  if v_lon is null then return 'inconnue'; end if;
  if p_lon is null or p_lat is null or p_precision is null or p_precision < 0 or p_precision > r.precision_max_m then
    return 'imprecis';
  end if;
  if prive.distance_m(p_lon, p_lat, v_lon, v_lat) > r.rayon_m then return 'loin'; end if;
  return 'ok';
end $$;

create function prive.compter(p_camera text, out oui int, out non int)
language sql stable security definer set search_path = '' as $$
  select count(*) filter (where existe)::int, count(*) filter (where not existe)::int
  from (
    select distinct on (v.auteur) v.existe from prive.votes v join prive.profils p on p.id = v.auteur and not p.suspendu
    where v.camera = p_camera and v.cree_le > now() - make_interval(days => (select jours_votes from prive.reglages))
    order by v.auteur, v.cree_le desc
  ) derniers;
$$;

create function prive.recalculer_statut(p_camera text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r prive.reglages := (select x from prive.reglages x);
  v record;
  v_statut text;
begin
  if exists (select 1 from prive.etats where camera = p_camera and par_moderateur) then return; end if;
  select * into v from prive.compter(p_camera);
  v_statut := case
    when v.non >= r.non_masquee and v.non >= 2 * v.oui then 'masquee'
    when v.oui >= r.oui_verifiee then 'verifiee' end;
  if v_statut is null then
    delete from prive.etats where camera = p_camera;
  else
    insert into prive.etats (camera, statut) values (p_camera, v_statut) on conflict (camera) do update set statut = excluded.statut;
  end if;
end $$;

-- Les votes vieillissent sans que personne n'appelle : une fois par jour, on refait les comptes.
create function prive.recalculer_statuts() returns void
language sql security definer set search_path = '' as $$
  select prive.recalculer_statut(camera) from prive.etats where not par_moderateur;
$$;

create function public.voter(p_camera text, p_existe boolean, p_lon double precision, p_lat double precision, p_precision double precision)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_moi uuid := prive.exiger_membre();
  v_place text := prive.sur_place(p_camera, p_lon, p_lat, p_precision);
begin
  if v_place <> 'ok' then return v_place; end if;
  if p_existe is null then return 'invalide'; end if;
  if exists (select 1 from prive.cameras where id = p_camera and auteur = v_moi) then return 'auteur'; end if;
  -- Deux votes au même instant passent l'un après l'autre.
  perform pg_advisory_xact_lock(hashtextextended(p_camera, 0));
  if exists (select 1 from prive.votes where camera = p_camera and auteur = v_moi
      and cree_le > now() - make_interval(days => (select jours_entre_votes from prive.reglages))) then
    return 'deja';
  end if;
  insert into prive.votes (camera, auteur, existe) values (p_camera, v_moi, p_existe);
  perform prive.recalculer_statut(p_camera);
  return 'ok';
end $$;

-- Rectangle large autour des deux communes ; l'app vérifie le contour exact.
create function prive.dans_la_ville(p_lon double precision, p_lat double precision) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_lon between 5.66 and 5.80 and p_lat between 45.14 and 45.22, false);
$$;

create function public.ajouter_camera(p_lon double precision, p_lat double precision, p_type text, p_direction double precision, p_support text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_moi uuid := prive.exiger_membre();
  v_id text;
begin
  if not prive.dans_la_ville(p_lon, p_lat) then return jsonb_build_object('resultat', 'hors_ville'); end if;
  if p_type is null or p_type not in ('fixe', 'dome', 'rotative', 'panoramique', 'inconnu')
      or p_direction < 0 or p_direction >= 360 or length(p_support) > 40 then
    return jsonb_build_object('resultat', 'invalide');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_moi::text, 0));
  if (select count(*) from prive.cameras where auteur = v_moi and cree_le > now() - interval '1 day') >= (select ajouts_par_jour from prive.reglages) then
    return jsonb_build_object('resultat', 'trop');
  end if;
  if exists (select 1 from prive.cameras c left join prive.etats e on e.camera = c.id
      where coalesce(e.statut, '') not in ('retiree', 'masquee') and prive.distance_m(c.lon, c.lat, p_lon, p_lat) < 2) then
    return jsonb_build_object('resultat', 'doublon');
  end if;
  insert into prive.cameras (lon, lat, type, direction, support, auteur)
    values (p_lon, p_lat, p_type, p_direction, nullif(trim(p_support), ''), v_moi) returning id into v_id;
  if prive.est_moderateur() then
    insert into prive.etats (camera, statut, par_moderateur) values (v_id, 'verifiee', true);
  end if;
  return jsonb_build_object('resultat', 'ok', 'id', v_id);
end $$;

create function public.proposer_correction(p_camera text, p_type text, p_direction double precision, p_lon double precision, p_lat double precision, p_support text, p_direction_inconnue boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  r prive.reglages := (select x from prive.reglages x);
  v_moi uuid := prive.exiger_membre();
  v_lon double precision;
  v_lat double precision;
begin
  select p.lon, p.lat into v_lon, v_lat from prive.position_de(p_camera) p;
  if v_lon is null then return 'inconnue'; end if;
  if (p_lon is null) <> (p_lat is null) or coalesce(p_type, p_direction::text, p_lon::text, nullif(trim(p_support), ''), nullif(p_direction_inconnue, false)::text) is null
      or (p_direction_inconnue and p_direction is not null)
      or p_type not in ('fixe', 'dome', 'rotative', 'panoramique', 'inconnu')
      or p_direction < 0 or p_direction >= 360 or length(p_support) > 40 then
    return 'invalide';
  end if;
  if prive.distance_m(p_lon, p_lat, v_lon, v_lat) > r.deplacement_max_m then return 'trop_loin'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_moi::text, 0));
  if (select count(*) from prive.propositions where auteur = v_moi and cree_le > now() - interval '1 day') >= r.ajouts_par_jour then
    return 'trop';
  end if;
  insert into prive.propositions (camera, auteur, type, direction, direction_inconnue, lon, lat, support)
    values (p_camera, v_moi, p_type, p_direction, coalesce(p_direction_inconnue, false), p_lon, p_lat, nullif(trim(p_support), ''));
  return 'ok';
end $$;

create function public.confirmer_correction(p_proposition uuid, p_lon double precision, p_lat double precision, p_precision double precision)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_moi uuid := prive.exiger_membre();
  v prive.propositions;
  v_place text;
begin
  select * into v from prive.propositions where id = p_proposition and statut = 'ouverte' for update;
  if v.id is null then return 'inconnue'; end if;
  if v.auteur = v_moi then return 'auteur'; end if;
  v_place := prive.sur_place(v.camera, p_lon, p_lat, p_precision);
  if v_place <> 'ok' then return v_place; end if;
  insert into prive.confirmations (proposition, auteur) values (v.id, v_moi) on conflict do nothing;
  if not found then return 'deja'; end if;
  if (select count(*) from prive.confirmations c join prive.profils p on p.id = c.auteur and not p.suspendu where c.proposition = v.id) >= (select confirmations from prive.reglages) then
    update prive.propositions set statut = 'appliquee', decide_le = clock_timestamp() where id = v.id;
  end if;
  return 'ok';
end $$;

-- Tout ce que l'app fusionne avec le paquet public. Aucun nom : seulement des caméras.
create function public.contributions() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform prive.exiger_membre();
  return jsonb_build_object(
    'ajouts', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'lon', c.lon, 'lat', c.lat, 'type', c.type, 'direction', c.direction,
        'support', c.support, 'statut', coalesce(e.statut, 'a_confirmer')) order by c.cree_le), '[]')
      from prive.cameras c left join prive.etats e on e.camera = c.id where coalesce(e.statut, '') <> 'retiree'),
    'statuts', (select coalesce(jsonb_object_agg(camera, statut), '{}') from prive.etats where camera not like 'com-%'),
    'corrections', (select coalesce(jsonb_agg(jsonb_build_object('camera', camera, 'type', type, 'direction', direction,
        'direction_inconnue', direction_inconnue, 'lon', lon, 'lat', lat,
        'support', support) order by decide_le), '[]')
      from prive.propositions where statut = 'appliquee'));
end $$;

create function public.fiche(p_camera text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_moi uuid := prive.exiger_membre();
  v record;
begin
  select * into v from prive.compter(p_camera);
  return jsonb_build_object(
    'oui', v.oui, 'non', v.non,
    'a_moi', exists (select 1 from prive.cameras where id = p_camera and auteur = v_moi),
    'a_vote', exists (select 1 from prive.votes where camera = p_camera and auteur = v_moi
      and cree_le > now() - make_interval(days => (select jours_entre_votes from prive.reglages))),
    'aimes', (select count(*) from prive.aimes where camera = p_camera),
    'j_aime', exists (select 1 from prive.aimes where camera = p_camera and auteur = v_moi),
    'commentaires', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'pseudo', p.pseudo, 'texte', c.texte, 'le', c.cree_le,
        'a_moi', c.auteur = v_moi) order by c.cree_le desc), '[]')
      from prive.commentaires c join prive.profils p on p.id = c.auteur where c.camera = p_camera and not c.masque),
    'photos', (select coalesce(jsonb_agg(p.chemin order by p.cree_le desc), '[]') from prive.photos p join storage.objects o on o.id = p.objet
      where p.camera = p_camera and p.statut = 'validee'),
    'propositions', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'type', p.type, 'direction', p.direction, 'direction_inconnue', p.direction_inconnue, 'lon', p.lon, 'lat', p.lat,
        'support', p.support, 'a_moi', p.auteur is not distinct from v_moi,
        'confirmations', (select count(*) from prive.confirmations where proposition = p.id)) order by p.cree_le), '[]')
      from prive.propositions p where p.camera = p_camera and p.statut = 'ouverte'));
end $$;

-- ——— J'aime, commentaires, photos ———

create function public.aimer(p_camera text, p_oui boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare v_moi uuid := prive.exiger_membre();
begin
  if not exists (select 1 from prive.position_de(p_camera)) then return 'inconnue'; end if;
  if p_oui then insert into prive.aimes (camera, auteur) values (p_camera, v_moi) on conflict do nothing;
  else delete from prive.aimes where camera = p_camera and auteur = v_moi; end if;
  return 'ok';
end $$;

create function public.commenter(p_camera text, p_texte text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_moi uuid := prive.exiger_membre();
  v_texte text := trim(coalesce(p_texte, ''));
begin
  if not exists (select 1 from prive.position_de(p_camera)) then return 'inconnue'; end if;
  if length(v_texte) not between 1 and 500 then return 'invalide'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_moi::text, 0));
  if (select count(*) from prive.commentaires where auteur = v_moi and cree_le > now() - interval '1 day') >= (select commentaires_par_jour from prive.reglages) then
    return 'trop';
  end if;
  insert into prive.commentaires (camera, auteur, texte) values (p_camera, v_moi, v_texte);
  return 'ok';
end $$;

create function public.signaler(p_commentaire uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_moi uuid := prive.exiger_membre();
begin
  if not exists (select 1 from prive.commentaires where id = p_commentaire) then return 'inconnue'; end if;
  insert into prive.signalements (commentaire, auteur) values (p_commentaire, v_moi) on conflict do nothing;
  return 'ok';
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('photos', 'photos', false, 2097152, array['image/jpeg']);

-- Compte aussi les photos effacées depuis : sinon effacer remettrait le compteur à zéro.
create function prive.photos_du_jour() returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from prive.photos where auteur = auth.uid() and cree_le > now() - interval '1 day';
$$;

create function prive.peut_envoyer(p_nom text) returns boolean
language sql stable security definer set search_path = '' as $$
  select prive.est_membre()
    and p_nom ~ ('^' || auth.uid()::text || '/[A-Za-z0-9-]{1,40}\.jpg$')
    and not exists (select 1 from prive.photos where chemin = p_nom)
    and greatest(prive.photos_du_jour(), (select count(*) from storage.objects where bucket_id = 'photos' and name like auth.uid()::text || '/%'
      and created_at > now() - interval '1 day')) < (select photos_par_jour from prive.reglages);
$$;

create function prive.peut_voir(p_nom text) returns boolean
language sql stable security definer set search_path = '' as $$
  select prive.est_membre() and (prive.est_moderateur() or p_nom like auth.uid()::text || '/%'
    or exists (select 1 from prive.photos p join storage.objects o on o.id = p.objet where p.chemin = p_nom and o.name = p_nom and p.statut = 'validee'));
$$;

create policy "envoyer dans son dossier" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and prive.peut_envoyer(name));
create policy "voir une photo validee" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and prive.peut_voir(name));
create policy "effacer sa photo" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and prive.est_membre() and (prive.est_moderateur() or name like auth.uid()::text || '/%'));

create function public.ajouter_photo(p_camera text, p_chemin text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_moi uuid := prive.exiger_membre();
  v_objet uuid := (select id from storage.objects where bucket_id = 'photos' and name = p_chemin and name like v_moi::text || '/%');
begin
  if not exists (select 1 from prive.position_de(p_camera)) then return 'inconnue'; end if;
  if v_objet is null then return 'invalide'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_moi::text, 0));
  if prive.photos_du_jour() >= (select photos_par_jour from prive.reglages) then return 'trop'; end if;
  insert into prive.photos (camera, auteur, chemin, objet) values (p_camera, v_moi, p_chemin, v_objet) on conflict do nothing;
  return 'ok';
end $$;

-- ——— Modération ———

create function public.file_moderation() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform prive.exiger_moderateur();
  return jsonb_build_object(
    'cameras', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'lon', c.lon, 'lat', c.lat, 'type', c.type, 'support', c.support,
        'direction', c.direction, 'pseudo', p.pseudo, 'oui', v.oui, 'non', v.non) order by c.cree_le), '[]')
      from prive.cameras c left join prive.profils p on p.id = c.auteur cross join lateral prive.compter(c.id) v
      where not exists (select 1 from prive.etats e where e.camera = c.id)),
    -- Ce qui ne filme plus sur la carte des membres : un modérateur doit pouvoir le voir et l'annuler.
    'cachees', (select coalesce(jsonb_agg(jsonb_build_object('id', e.camera, 'statut', e.statut, 'par_moderateur', e.par_moderateur,
        'lon', p.lon, 'lat', p.lat, 'oui', v.oui, 'non', v.non) order by e.camera), '[]')
      from prive.etats e cross join lateral prive.position_de(e.camera) p cross join lateral prive.compter(e.camera) v
      where e.statut in ('masquee', 'retiree')),
    'appliquees', (select coalesce(jsonb_agg(a.o order by a.decide_le desc), '[]') from (
      select c.decide_le, jsonb_build_object('id', c.id, 'camera', c.camera, 'type', c.type, 'direction', c.direction,
        'direction_inconnue', c.direction_inconnue, 'lon', c.lon, 'lat', c.lat, 'support', c.support, 'pseudo', p.pseudo) o
      from prive.propositions c left join prive.profils p on p.id = c.auteur
      where c.statut = 'appliquee' order by c.decide_le desc limit 20) a),
    'propositions', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'camera', c.camera, 'type', c.type, 'direction', c.direction,
        'direction_inconnue', c.direction_inconnue,
        'lon', c.lon, 'lat', c.lat, 'support', c.support, 'pseudo', p.pseudo,
        'confirmations', (select count(*) from prive.confirmations where proposition = c.id)) order by c.cree_le), '[]')
      from prive.propositions c left join prive.profils p on p.id = c.auteur where c.statut = 'ouverte'),
    'commentaires', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'camera', c.camera, 'texte', c.texte, 'pseudo', p.pseudo,
        'signalements', s.n) order by c.cree_le), '[]')
      from prive.commentaires c join prive.profils p on p.id = c.auteur
      cross join lateral (select count(*) n from prive.signalements where commentaire = c.id) s where s.n > 0 and not c.masque),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'camera', c.camera, 'chemin', c.chemin, 'pseudo', p.pseudo) order by c.cree_le), '[]')
      from prive.photos c left join prive.profils p on p.id = c.auteur where c.statut = 'attente'));
end $$;

create function public.creer_invitation(p_usages int, p_jours int) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_moi uuid := prive.exiger_moderateur();
  -- Sans les signes qui se confondent (0 et o, 1, i et l). Douze tirages : impossible à deviner.
  v_signes text := 'abcdefghjkmnpqrstvwxyz23456789';
  v_code text;
begin
  if p_usages is null or p_usages not between 1 and 50 or p_jours is null or p_jours not between 1 and 90 then return 'invalide'; end if;
  select string_agg(substr(v_signes, 1 + get_byte(extensions.gen_random_bytes(1), 0) % length(v_signes), 1) || case when n in (4, 8) then '-' else '' end, '' order by n)
    into v_code from generate_series(1, 12) n;
  insert into prive.invitations (code, restantes, expire_le, cree_par) values (v_code, p_usages, now() + make_interval(days => p_jours), v_moi);
  return v_code;
end $$;

create function prive.decider_compte(p_moi uuid, p_pseudo text, p_decision text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v prive.profils;
  v_admin boolean := (select role = 'admin' from prive.profils where id = p_moi);
begin
  select * into v from prive.profils where lower(pseudo) = lower(p_pseudo);
  if v.id is null then return 'inconnue'; end if;
  -- Personne ne touche à un admin ; seul un admin touche à un modérateur ou nomme quelqu'un.
  if v.role = 'admin' or (not v_admin and (v.role = 'moderateur' or p_decision in ('moderateur', 'utilisateur'))) then return 'interdit'; end if;
  if p_decision in ('suspendre', 'retablir') then
    update prive.profils set suspendu = p_decision = 'suspendre' where id = v.id;
    -- Ses invitations lui permettraient de revenir ; ses votes ne comptent plus tant que c'est suspendu.
    if p_decision = 'suspendre' then update prive.invitations set restantes = 0 where cree_par = v.id; end if;
    perform prive.recalculer_statut(c.camera) from (select distinct camera from prive.votes where auteur = v.id) c;
  elsif p_decision in ('moderateur', 'utilisateur') then update prive.profils set role = p_decision where id = v.id;
  else return 'decision'; end if;
  return 'ok';
end $$;

create function public.moderer(p_objet text, p_cible text, p_decision text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_moi uuid := prive.exiger_membre();
  v_resultat text := 'ok';
begin
  -- Seule exception : chacun peut retirer son propre commentaire.
  if p_objet = 'commentaire' and p_decision = 'masquer' then
    update prive.commentaires set masque = true where id::text = p_cible and auteur = v_moi;
    if found then return 'ok'; end if;
  end if;
  perform prive.exiger_moderateur();

  if p_objet = 'camera' then
    if not exists (select 1 from prive.position_de(p_cible)) then return 'inconnue'; end if;
    if p_decision in ('verifiee', 'masquee', 'retiree') then
      insert into prive.etats (camera, statut, par_moderateur) values (p_cible, p_decision, true)
        on conflict (camera) do update set statut = excluded.statut, par_moderateur = true;
    elsif p_decision = 'votes' then
      delete from prive.etats where camera = p_cible;
      perform prive.recalculer_statut(p_cible);
    else return 'decision'; end if;
  elsif p_objet = 'commentaire' then
    if p_decision is null or p_decision not in ('masquer', 'retablir') then return 'decision'; end if;
    update prive.commentaires set masque = p_decision = 'masquer' where id::text = p_cible;
    if not found then return 'inconnue'; end if;
    delete from prive.signalements where commentaire::text = p_cible;
  elsif p_objet = 'photo' then
    if p_decision is null or p_decision not in ('valider', 'refuser') then return 'decision'; end if;
    update prive.photos set statut = case p_decision when 'valider' then 'validee' else 'refusee' end where id::text = p_cible;
    if not found then return 'inconnue'; end if;
  elsif p_objet = 'proposition' then
    if p_decision is null or p_decision not in ('accepter', 'refuser', 'annuler') then return 'decision'; end if;
    update prive.propositions set statut = case p_decision when 'accepter' then 'appliquee' else 'refusee' end, decide_le = clock_timestamp()
      where id::text = p_cible and statut = case p_decision when 'annuler' then 'appliquee' else 'ouverte' end;
    if not found then return 'inconnue'; end if;
  elsif p_objet = 'compte' then
    v_resultat := prive.decider_compte(v_moi, p_cible, p_decision);
  else return 'objet'; end if;

  if v_resultat = 'ok' then
    insert into prive.journal (moderateur, objet, cible, decision) values (v_moi, p_objet, p_cible, p_decision);
  end if;
  return v_resultat;
end $$;

-- ——— Positions OSM ———

create function prive.charger_osm(p_paquet jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare v_nombre int := jsonb_array_length(p_paquet -> 'features');
begin
  if v_nombre is null or v_nombre = 0 or v_nombre < 0.8 * (select count(*) from prive.cameras_osm where presente) then
    raise exception 'import OSM trop petit : %', v_nombre;
  end if;
  update prive.cameras_osm set presente = false where presente;
  insert into prive.cameras_osm (id, lon, lat)
    select f -> 'properties' ->> 'id', (f -> 'geometry' -> 'coordinates' ->> 0)::float8, (f -> 'geometry' -> 'coordinates' ->> 1)::float8
    from jsonb_array_elements(p_paquet -> 'features') f
    on conflict (id) do update set lon = excluded.lon, lat = excluded.lat, presente = true;
  return v_nombre;
end $$;

create function prive.importer_osm() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_base text := 'https://kiksouu.github.io/angle-mort/paquet/';
  v_version text;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '60000');
  v_version := (extensions.http_get(v_base || 'dernier.json')).content::jsonb ->> 'version';
  return prive.charger_osm((extensions.http_get(v_base || v_version || '/cameras.geojson')).content::jsonb);
end $$;

select cron.schedule('positions-osm', '30 5 * * *', 'select prive.importer_osm()');
select cron.schedule('statuts', '45 5 * * *', 'select prive.recalculer_statuts()');

-- ——— Droits ———

-- Par défaut, Supabase et PostgreSQL ouvrent toute nouvelle fonction à tout le monde.
revoke execute on all functions in schema public, prive from public, anon, authenticated;
grant execute on all functions in schema public to authenticated;
grant execute on function public.verifier_invitation(text, text) to anon;
grant execute on function prive.peut_envoyer(text), prive.peut_voir(text), prive.est_membre(), prive.est_moderateur() to authenticated;
alter default privileges in schema public, prive revoke execute on functions from anon, authenticated;
-- Sans « in schema » : PostgreSQL ne laisse pas retirer autrement le droit donné à tout le monde.
alter default privileges revoke execute on functions from public;
