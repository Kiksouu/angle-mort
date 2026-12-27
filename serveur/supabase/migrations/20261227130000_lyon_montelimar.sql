-- Lyon avec Villeurbanne, et Montélimar : on peut y ajouter des caméras, et leurs positions sont importées.

-- Un rectangle large par ville ; l'app vérifie le contour exact.
create or replace function prive.dans_la_ville(p_lon double precision, p_lat double precision) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    (p_lon between 5.66 and 5.80 and p_lat between 45.14 and 45.22)
    or (p_lon between 4.76 and 4.93 and p_lat between 45.70 and 45.82)
    or (p_lon between 4.68 and 4.81 and p_lat between 44.51 and 44.60), false);
$$;

-- Tout ce qui est déjà là vient du paquet de Grenoble.
alter table prive.cameras_osm add column ville text not null default 'grenoble' check (ville in ('grenoble', 'lyon', 'montelimar'));
alter table prive.cameras_osm alter column ville drop default;

drop function prive.charger_osm(jsonb);

-- Ne touche qu'aux caméras de cette ville.
create function prive.charger_osm(p_ville text, p_paquet jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare v_nombre int := jsonb_array_length(p_paquet -> 'features');
begin
  if v_nombre is null or v_nombre = 0 or v_nombre < 0.8 * (select count(*) from prive.cameras_osm where presente and ville = p_ville) then
    raise exception 'import OSM trop petit : %', v_nombre;
  end if;
  update prive.cameras_osm set presente = false where presente and ville = p_ville;
  insert into prive.cameras_osm (id, lon, lat, ville)
    select f -> 'properties' ->> 'id', (f -> 'geometry' -> 'coordinates' ->> 0)::float8, (f -> 'geometry' -> 'coordinates' ->> 1)::float8, p_ville
    from jsonb_array_elements(p_paquet -> 'features') f
    on conflict (id) do update set lon = excluded.lon, lat = excluded.lat, ville = excluded.ville, presente = true;
  return v_nombre;
end $$;
revoke execute on function prive.charger_osm(text, jsonb) from public, anon, authenticated;

create or replace function prive.importer_osm() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_ville text;
  v_base text;
  v_version text;
  v_nombre int := 0;
begin
  -- Six téléchargements au pire : ensemble, ils restent sous la limite de deux minutes de Supabase.
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '15000');
  foreach v_ville in array array['grenoble', 'lyon', 'montelimar'] loop
    v_base := 'https://kiksouu.github.io/angle-mort/paquet/' || case v_ville when 'grenoble' then '' else v_ville || '/' end;
    -- Une ville injoignable garde ses positions de la veille et n'empêche pas les autres.
    begin
      v_version := (extensions.http_get(v_base || 'dernier.json')).content::jsonb ->> 'version';
      v_nombre := v_nombre + prive.charger_osm(v_ville, (extensions.http_get(v_base || v_version || '/cameras.geojson')).content::jsonb);
    exception when others then
      raise warning 'import OSM de % : %', v_ville, sqlerrm;
    end;
  end loop;
  if v_nombre = 0 then raise exception 'import OSM : aucune ville lue'; end if;
  return v_nombre;
end $$;
