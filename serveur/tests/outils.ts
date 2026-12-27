// Vrais comptes, vraie API : ces essais passent par la même porte que l'app.
import { execFileSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const { API_URL, ANON_KEY, PUBLISHABLE_KEY } = JSON.parse(
  execFileSync("npx supabase status -o json", { shell: true, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }),
);

const psql = (role: string) => (requete: string): string =>
  execFileSync("docker", ["exec", "-i", "supabase_db_angle-mort", "psql", "-U", role, "-d", "postgres", "-tA", "-v", "ON_ERROR_STOP=1"], { input: requete, encoding: "utf8" }).trim();
export const sql = psql("postgres");
// Le propriétaire des extensions, seul à pouvoir remplacer une de leurs fonctions.
export const sqlAdmin = psql("supabase_admin");

export const client = (): SupabaseClient =>
  createClient(API_URL, PUBLISHABLE_KEY ?? ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

export async function inscrire(c: SupabaseClient, pseudo: string, code: string) {
  return c.auth.signUp({ email: `${pseudo.toLowerCase()}@angle-mort.invalid`, password: "mot de passe long", options: { data: { pseudo, code } } });
}

export async function membre(pseudo: string, role = "utilisateur"): Promise<SupabaseClient> {
  const code = `essai-${pseudo.toLowerCase()}`;
  sql(`insert into prive.invitations (code, role, restantes) values ('${code}', '${role}', 1)`);
  const c = client();
  const { error } = await inscrire(c, pseudo, code);
  if (error) throw error;
  return c;
}

export async function rpc<T = unknown>(c: SupabaseClient, nom: string, args: object = {}): Promise<T> {
  const { data, error } = await c.rpc(nom, args);
  if (error) throw new Error(`${nom} : ${error.code} ${error.message}`);
  return data as T;
}

export function vider(): void {
  sql(`delete from auth.users; truncate prive.invitations, prive.cameras, prive.cameras_osm, prive.etats, prive.votes,
    prive.propositions, prive.confirmations, prive.aimes, prive.commentaires, prive.signalements, prive.photos, prive.journal cascade;
    set session_replication_role = replica; delete from storage.objects;`);
  sql(`select prive.charger_osm('grenoble', '{"features":[
    {"geometry":{"coordinates":[5.7275,45.1905]},"properties":{"id":"osm-node-1"}},
    {"geometry":{"coordinates":[5.7300,45.1905]},"properties":{"id":"osm-node-2"}}]}'::jsonb)`);
}
