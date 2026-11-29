export default async () => {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) return new Response(JSON.stringify({ configured: false }), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  return new Response(JSON.stringify({ configured: true, url, anonKey, vapidPublicKey: process.env.VAPID_PUBLIC_KEY || null }), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } });
};
