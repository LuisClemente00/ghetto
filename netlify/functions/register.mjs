import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const hashCode = (code) => createHash("sha256").update(code.trim().toUpperCase()).digest("hex");

export default async (request) => {
  if (request.method !== "POST") return json({ error: "Método no permitido." }, 405);
  const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) return json({ error: "El servidor aún no está configurado." }, 503);
  let input;
  try { input = await request.json(); } catch { return json({ error: "Solicitud no válida." }, 400); }
  const email = String(input.email || "").trim().toLowerCase();
  const password = String(input.password || "");
  const displayName = String(input.displayName || "").trim().slice(0, 40);
  const code = String(input.inviteCode || "").trim().toUpperCase();
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 8 || displayName.length < 1 || !/^[A-Z0-9-]{6,40}$/.test(code)) return json({ error: "Revisa el correo, el nombre, la contraseña y el código." }, 400);
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: invite, error: lookupError } = await admin.from("invites").select("id").eq("code_hash", hashCode(code)).is("redeemed_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (lookupError) {
    console.error("[register] No se pudo consultar la invitación en Supabase:", lookupError.code, lookupError.message);
    return json({ error: "No se pudo verificar la invitación por un problema de conexión o configuración del servidor. El código no se ha consumido; inténtalo más tarde o avisa al administrador." }, 503);
  }
  if (!invite) return json({ error: "El código no es válido, ha caducado o ya se usó." }, 400);
  const { data: created, error: createError } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: displayName } });
  if (createError || !created.user) return json({ error: createError?.message || "No se pudo crear la cuenta." }, 400);
  const { data: redeemed, error: redeemError } = await admin.from("invites").update({ redeemed_at: new Date().toISOString(), redeemed_by: created.user.id }).eq("id", invite.id).is("redeemed_at", null).select("id").maybeSingle();
  if (redeemError || !redeemed) {
    await admin.auth.admin.deleteUser(created.user.id);
    return json({ error: "Este código ya se utilizó. Pide otro al administrador." }, 409);
  }
  const { data: activated, error: activationError } = await admin.from("profiles").update({ is_active: true }).eq("id", created.user.id).select("id").maybeSingle();
  if (activationError || !activated) {
    await admin.from("invites").update({ redeemed_at: null, redeemed_by: null }).eq("id", invite.id).eq("redeemed_by", created.user.id);
    await admin.auth.admin.deleteUser(created.user.id);
    return json({ error: "No se pudo activar la cuenta. Vuelve a probar con el mismo código." }, 500);
  }
  const { data: defaultGroup } = await admin.from("groups").select("id").order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (defaultGroup) {
    const { error: membershipError } = await admin.from("group_members").upsert({ group_id: defaultGroup.id, user_id: created.user.id, role: "member" }, { onConflict: "group_id,user_id" });
    if (membershipError) {
      await admin.from("invites").update({ redeemed_at: null, redeemed_by: null }).eq("id", invite.id).eq("redeemed_by", created.user.id);
      await admin.auth.admin.deleteUser(created.user.id);
      return json({ error: "No se pudo añadir la cuenta al grupo principal. Vuelve a pedir una invitación." }, 500);
    }
  }
  return json({ ok: true });
};
