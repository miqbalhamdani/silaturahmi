"use server";

import { revalidatePath } from "next/cache";

import { currentUserId } from "@/auth";
import { sql } from "../db";
import { assertUnderRateLimit, hashActor, noteUpload, RateLimitError } from "../actor";
import { findFamilyBySlug, loadFamilyData, personIdBySlug, type FamilyRow } from "../mappers";
import { assertValidPerson, ValidationError } from "../validation";
import {
  MAX_STORED_BYTES,
  extForMime,
  familySlugFor,
  isMediaKey,
  photoPath,
  slugify,
} from "../slug";
import type { FamilyData, PersonDraft, PersonPatch } from "../types";
// Anything thrown as an ActionError is shown to the user verbatim.
import { ActionError } from "../errors";

interface Actor {
  family: FamilyRow;
  actorId: string | null;
  actorHash: string;
}

/**
 * The preamble every public action shares (§6).
 *
 * Step 1 IS the authorization check for anonymous traffic: holding the slug is
 * the capability, and there is no other gate.
 */
async function openFamily(slug: string): Promise<Actor> {
  const family = await findFamilyBySlug(slug);
  if (!family) throw new ActionError("This family link is not valid.");

  const actorId = await currentUserId();
  const actorHash = await hashActor();
  await assertUnderRateLimit(family.id, actorHash, actorId);

  return { family, actorId, actorHash };
}

/** Owner-only actions layer this on top. */
async function requireOwner(slug: string): Promise<Actor> {
  const ctx = await openFamily(slug);
  if (!ctx.actorId || ctx.actorId !== ctx.family.owner_id)
    throw new ActionError("Only the family owner can do that.");
  return ctx;
}

/**
 * Postgres errors carry the constraint that failed. Surfacing the raw message
 * would leak schema detail and read as a crash; these are the ones a normal
 * user can actually trigger.
 */
function toUserMessage(error: { message?: string; code?: string }): string {
  const msg = error.message ?? "";
  if (msg.includes("already a partner")) return "That person already has a spouse.";
  if (msg.includes("ancestor cycle")) return "That would make someone their own ancestor.";
  if (msg.includes("people_slug_unique")) return "Someone with that name was just added. Try again.";
  if (msg.includes("unions_pair_uniq")) return "Those two are already partners.";
  if (msg.includes("people_death_after_birth")) return "Death year can't be before birth year.";

  // Misconfiguration, not user error: say what to do about it.
  if (msg.includes("does not exist"))
    return "The database is missing this project's tables. Run `npm run db:migrate`.";

  // Anything unrecognised: log the real thing and carry a summary out, rather
  // than swallowing it and leaving a failure nobody can diagnose.
  console.error("[family action] unmapped database error:", error);
  return msg ? `That change could not be saved: ${msg}` : "That change could not be saved.";
}

/**
 * A client-supplied Storage key, or null for none. A key outside this family's
 * own folder is refused: stored, it would be served to anyone holding this
 * slug and later deleted.
 */
function checkedKey(familyId: string, folder: "photos" | "cover", key: unknown): string | null {
  if (key === undefined || key === null || key === "") return null;
  if (!isMediaKey(key, familyId, folder)) throw new ValidationError("That image is not part of this family.");
  return key;
}

function rethrow(e: unknown): never {
  if (e instanceof ActionError || e instanceof ValidationError || e instanceof RateLimitError)
    throw new ActionError(e.message);
  const err = e as { message?: string; code?: string };
  throw new ActionError(toUserMessage(err));
}

/**
 * A slug unique within the family. The DB's (family_id, slug) constraint is the
 * real guarantee — this just avoids burning a round trip on the common case.
 */
async function nextPersonSlug(familyId: string, name: string): Promise<string> {
  const base = slugify(name);
  const rows = await sql<{ slug: string }[]>`
    select slug from people where family_id = ${familyId} and slug like ${`${base}%`}`;

  const taken = new Set(rows.map((r) => r.slug));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/**
 * Add a person and return the family's WHOLE graph alongside them.
 *
 * Returning everything means the canvas has no merge logic and no id
 * reconciliation to get wrong: it swaps one useState value. The read is the two
 * indexed selects the page already does.
 */
export async function addPersonAction(
  slug: string,
  draft: PersonDraft,
): Promise<{ data: FamilyData; personSlug: string }> {
  try {
    const { family, actorId, actorHash } = await openFamily(slug);
    assertValidPerson(draft);

    // Person.id is a slug on the client; the RPCs take uuids.
    let relTarget: string | null = null;
    if (draft.relation.kind === "child") {
      relTarget = draft.relation.unionId;
    } else {
      relTarget = await personIdBySlug(family.id, draft.relation.personId);
      if (!relTarget) throw new ActionError("That person is no longer in this family.");
    }

    const personSlug = await nextPersonSlug(family.id, draft.name);

    await sql`
      select app_add_person(
        p_family_id  => ${family.id},
        p_slug       => ${personSlug},
        p_name       => ${draft.name.trim()},
        p_birth_year => ${draft.birthYear},
        p_death_year => ${draft.deathYear ?? null},
        p_bio        => ${draft.bio ?? null},
        p_gender     => ${draft.gender ?? null},
        p_photo_key  => ${checkedKey(family.id, "photos", draft.photoKey)},
        p_rel_kind   => ${draft.relation.kind},
        p_rel_target => ${relTarget},
        p_actor_id   => ${actorId},
        p_actor_hash => ${actorHash}
      )`;

    const data = await loadFamilyData(family);
    revalidatePath(`/f/${slug}`);
    return { data, personSlug };
  } catch (e) {
    rethrow(e);
  }
}

export async function updatePersonAction(
  slug: string,
  personSlug: string,
  patch: PersonPatch,
): Promise<FamilyData> {
  try {
    const { family, actorId, actorHash } = await openFamily(slug);
    assertValidPerson(patch);

    const personId = await personIdBySlug(family.id, personSlug);
    if (!personId) throw new ActionError("That person is no longer in this family.");

    await sql`
      select app_update_person(
        p_person_id  => ${personId},
        p_name       => ${patch.name.trim()},
        p_birth_year => ${patch.birthYear},
        p_death_year => ${patch.deathYear ?? null},
        p_bio        => ${patch.bio ?? null},
        p_gender     => ${patch.gender ?? null},
        p_photo_key  => ${checkedKey(family.id, "photos", patch.photoKey)},
        p_actor_id   => ${actorId},
        p_actor_hash => ${actorHash}
      )`;

    // A replaced or removed photo is deliberately kept:
    // app_revert_edit restores photo_key from history, and the revert is only
    // worth anything if the bytes are still there.
    // TODO: sweep orphans later — photos that no people row and no
    // person_edits before/after references.

    const data = await loadFamilyData(family);
    revalidatePath(`/f/${slug}`);
    return data;
  } catch (e) {
    rethrow(e);
  }
}

export async function deletePersonAction(slug: string, personSlug: string): Promise<FamilyData> {
  try {
    const { family, actorId, actorHash } = await requireOwner(slug);

    const personId = await personIdBySlug(family.id, personSlug);
    if (!personId) throw new ActionError("That person is no longer in this family.");

    // One transaction: the person and their photo go together, or not at all.
    await sql.begin(async (tx) => {
      const [before] = await tx<{ photo_key: string | null }[]>`
        select photo_key from people where id = ${personId}`;
      await tx`select app_delete_person(${personId}, ${actorId}, ${actorHash})`;
      if (isMediaKey(before?.photo_key, family.id, "photos"))
        await tx`delete from photos where key = ${before.photo_key} and family_id = ${family.id}`;
    });

    const data = await loadFamilyData(family);
    revalidatePath(`/f/${slug}`);
    return data;
  } catch (e) {
    rethrow(e);
  }
}

export async function updateFamilyAction(
  slug: string,
  settings: { name: string; description: string; coverKey?: string | null },
): Promise<void> {
  try {
    const { family } = await requireOwner(slug);
    const name = settings.name.trim();
    if (!name || name.length > 120) throw new ValidationError("Family name is required.");

    // undefined means "not touched"; null means "cleared".
    const cover = settings.coverKey === undefined ? sql`cover_key` : sql`${checkedKey(family.id, "cover", settings.coverKey)}`;
    await sql`
      update families
         set name = ${name}, description = ${settings.description.trim() || null}, cover_key = ${cover}
       where id = ${family.id}`;

    revalidatePath(`/f/${slug}`);
    revalidatePath(`/f/${slug}/settings`);
  } catch (e) {
    rethrow(e);
  }
}

/**
 * Rotate the namespace slug. This is the ONLY revocation mechanism — the old
 * URL 404s immediately and everyone holding it loses access, including people
 * the owner meant to keep.
 */
export async function rotateSlugAction(slug: string): Promise<string> {
  try {
    const { family } = await requireOwner(slug);
    const next = familySlugFor(family.name);

    await sql`update families set slug = ${next} where id = ${family.id}`;

    revalidatePath(`/f/${slug}`);
    return next;
  } catch (e) {
    rethrow(e);
  }
}

export async function revertEditAction(slug: string, editId: number): Promise<FamilyData> {
  try {
    const { family, actorId, actorHash } = await requireOwner(slug);

    // Scope the id to this family so an owner cannot revert another family's
    // history by guessing a bigserial.
    const [edit] = await sql`
      select id from person_edits where id = ${editId} and family_id = ${family.id}`;
    if (!edit) throw new ActionError("That edit is not part of this family.");

    await sql`select app_revert_edit(${editId}, ${actorId}, ${actorHash})`;

    const data = await loadFamilyData(family);
    revalidatePath(`/f/${slug}`);
    revalidatePath(`/f/${slug}/settings`);
    return data;
  } catch (e) {
    rethrow(e);
  }
}

/**
 * Store one cropped photo and return its key. The browser has already turned it
 * into a small JPEG; the checks here are the real ones, on the bytes received.
 */
export async function uploadPhotoAction(slug: string, formData: FormData): Promise<string> {
  try {
    const { family, actorId, actorHash } = await openFamily(slug);

    const file = formData.get("photo");
    const ext = file instanceof File ? extForMime(file.type) : undefined;
    if (!(file instanceof File) || !ext) throw new ValidationError("Photos must be JPEG, PNG, or WebP.");
    if (file.size === 0 || file.size > MAX_STORED_BYTES) throw new ValidationError("That photo is too large.");

    noteUpload(family.id, actorHash, actorId);
    const key = photoPath(family.id, ext);
    const bytes = Buffer.from(await file.arrayBuffer());
    await sql`insert into photos (key, family_id, mime, bytes) values (${key}, ${family.id}, ${file.type}, ${bytes})`;
    return key;
  } catch (e) {
    rethrow(e);
  }
}
