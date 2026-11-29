import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "node:crypto";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export default async (request) => {
  if (request.method !== "POST") return json({ error: "Método no permitido." }, 405);
  const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) return json({ error: "El servidor aún no está configurado." }, 503);
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Inicia sesión para crear una invitación." }, 401);
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: auth, error: authError } = await userClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "La sesión ha caducado." }, 401);
  const { data: profile, error: profileError } = await userClient.from("profiles").select("role,is_active").eq("id", auth.user.id).maybeSingle();
  if (profileError) {
    console.error("[create-invite] No se pudo consultar el perfil:", profileError.code, profileError.message);
    return json({ error: "No se pudo comprobar tu rol. Recarga la app e inténtalo de nuevo." }, 500);
  }
  if (String(profile?.role || "").toLowerCase() !== "admin" || profile?.is_active !== true) return json({ error: "Tu cuenta no tiene permisos de administrador para invitar." }, 403);
  const code = `GHETTO-${randomBytes(12).toString("hex").toUpperCase()}`;
  const codeHash = createHash("sha256").update(code).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error } = await adminClient.from("invites").insert({
    code_hash: codeHash,
    created_by: auth.user.id,
    expires_at: expiresAt,
  });
  if (error) {
    console.error("[create-invite] No se pudo guardar la invitación:", error.code, error.message);
    return json({ error: "No se pudo guardar la invitación. Recarga la app e inténtalo de nuevo." }, 500);
  }
  await adminClient.from("activity_logs").insert({ actor_id: auth.user.id, action: "invite_created", details: { expires_at: expiresAt } });
  const inviteUrl = new URL("/", request.url);
  inviteUrl.searchParams.set("invite", code);
  return json({ code, url: inviteUrl.toString(), expiresAt });
};
