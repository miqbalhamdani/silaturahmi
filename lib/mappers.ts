import "server-only";

import { sql } from "./db";
import type { FamilyData, Person, Union } from "./types";
import { isMediaKey } from "./slug";

export interface FamilyRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  cover_key: string | null;
  owner_id: string;
}

interface PersonRow {
  id: string;
  slug: string;
  name: string;
  birth_year: number;
  death_year: number | null;
  bio: string | null;
  gender: "male" | "female" | null;
  photo_key: string | null;
  parent_union_id: string | null;
}

interface UnionRow {
  id: string;
  partner_a: string;
  partner_b: string | null;
  married_year: number | null;
}

/**
 * Load a family as the exact shapes the canvas already consumes.
 *
 * Person.id is the SLUG, not the uuid — it is what ?person= carries and what
 * PersonCard's data-person-id selector uses. Union.id is the uuid, because
 * union ids never appear in a URL.
 */
export async function loadFamilyData(family: Pick<FamilyRow, "id" | "slug">): Promise<FamilyData> {
  const [personRows, unionRows] = await Promise.all([
    sql<PersonRow[]>`
      select id, slug, name, birth_year, death_year, bio, gender, photo_key, parent_union_id
        from people where family_id = ${family.id}
       order by sibling_order, created_at`,
    sql<UnionRow[]>`
      select id, partner_a, partner_b, married_year from unions where family_id = ${family.id}`,
  ]);

  // Only this family's own photos are handed out. A key pointing anywhere else
  // reads as no photo, and the next edit of that person clears it.
  const photoKey = (r: PersonRow) =>
    isMediaKey(r.photo_key, family.id, "photos") ? r.photo_key : undefined;
  const photoUrl = (r: PersonRow) => {
    const name = photoKey(r)?.split("/").pop();
    return name && `/f/${family.slug}/photo/${name}`;
  };

  const slugById = new Map(personRows.map((r) => [r.id, r.slug]));

  const people: Person[] = personRows.map((r) => ({
    id: r.slug,
    name: r.name,
    birthYear: r.birth_year,
    deathYear: r.death_year ?? undefined,
    bio: r.bio ?? undefined,
    gender: r.gender ?? undefined,
    photoKey: photoKey(r),
    photoUrl: photoUrl(r),
  }));

  // children[] is the inverse of people.parent_union_id, in sibling_order —
  // personRows already arrives sorted, so append order is the render order.
  const childrenByUnion = new Map<string, string[]>();
  for (const r of personRows) {
    if (!r.parent_union_id) continue;
    const list = childrenByUnion.get(r.parent_union_id) ?? [];
    list.push(r.slug);
    childrenByUnion.set(r.parent_union_id, list);
  }

  const unions: Union[] = unionRows.map((u) => ({
    id: u.id,
    // partner_a/partner_b are ordinal — this preserves left/right render order.
    // A single-parent union has no partner_b; the tuple repeats partner_a so
    // the layout still has two endpoints to draw between.
    partners: [
      slugById.get(u.partner_a) ?? u.partner_a,
      slugById.get(u.partner_b ?? u.partner_a) ?? u.partner_a,
    ] as [string, string],
    marriedYear: u.married_year ?? undefined,
    children: childrenByUnion.get(u.id) ?? [],
  }));

  return { people, unions };
}

export async function findFamilyBySlug(slug: string): Promise<FamilyRow | null> {
  const [family] = await sql<FamilyRow[]>`
    select id, slug, name, description, cover_key, owner_id from families where slug = ${slug}`;
  return family ?? null;
}

/** Resolve a client-facing person slug to its uuid, scoped to one family. */
export async function personIdBySlug(familyId: string, slug: string): Promise<string | null> {
  const [person] = await sql<{ id: string }[]>`
    select id from people where family_id = ${familyId} and slug = ${slug}`;
  return person?.id ?? null;
}
