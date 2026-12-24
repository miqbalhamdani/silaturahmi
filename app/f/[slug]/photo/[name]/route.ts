import { sql } from "@/lib/db";
import { findFamilyBySlug } from "@/lib/mappers";
import { isMediaKey, photoKeyFor } from "@/lib/slug";

/**
 * One photo. The family slug in the path is the capability, exactly as on the
 * page itself, so a rotated slug stops serving photos too.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; name: string }> }) {
  const { slug, name } = await params;
  const family = await findFamilyBySlug(slug);
  const key = family && photoKeyFor(family.id, name);
  if (!family || !isMediaKey(key, family.id, "photos")) return new Response(null, { status: 404 });

  const [photo] = await sql<{ mime: string; bytes: Buffer }[]>`
    select mime, bytes from photos where key = ${key} and family_id = ${family.id}`;
  if (!photo) return new Response(null, { status: 404 });

  return new Response(new Uint8Array(photo.bytes), {
    headers: {
      "Content-Type": photo.mime,
      // Names are random and never reused. private: only the visitor's own browser keeps it.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
