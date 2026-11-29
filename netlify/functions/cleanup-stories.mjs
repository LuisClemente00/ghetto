import { createClient } from "@supabase/supabase-js";

export const config = { schedule: "@hourly" };

export default async () => {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("Missing Supabase server credentials");

  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data: expired, error: queryError } = await admin
    .from("stories")
    .select("id,media_path")
    .lte("expires_at", new Date().toISOString())
    .limit(500);

  if (queryError) throw queryError;
  if (!expired?.length) return Response.json({ deletedStories: 0, deletedMedia: 0 });

  const paths = expired.map(story => story.media_path).filter(Boolean);
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await admin.storage.from("story-media").remove(paths.slice(i, i + 100));
    if (error) throw error;
  }

  const ids = expired.map(story => story.id);
  const { error: deleteError } = await admin.from("stories").delete().in("id", ids);
  if (deleteError) throw deleteError;

  return Response.json({ deletedStories: ids.length, deletedMedia: paths.length });
};
