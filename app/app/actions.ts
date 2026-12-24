"use server";

import { redirect } from "next/navigation";
import { currentUserId } from "@/auth";
import { sql } from "@/lib/db";
import { hashActor } from "@/lib/actor";
import { familySlugFor, slugify } from "@/lib/slug";
import { birthYearError, nameError } from "@/lib/validation";

export interface WizardState {
  error?: string;
  /**
   * Echoed back so the form can repopulate. A form submitted through a Server
   * Action is reset by React afterwards, which wipes uncontrolled inputs — so
   * an error would otherwise cost the user everything they typed.
   */
  values?: {
    familyName: string;
    description: string;
    personName: string;
    birthYear: string;
    gender: string;
  };
}

/**
 * Postgres messages are for us, not for the person filling in the form — but
 * throwing them away entirely (as this action first did) leaves nobody able to
 * tell why a save failed. Log the real thing, show a usable summary.
 */
function describeDbError(error: unknown): string {
  console.error("[createFamilyAction]", error);
  const msg = error instanceof Error ? error.message : "";

  if (msg.includes("does not exist"))
    return "The database is missing this project's tables. Run `npm run db:migrate`.";
  if (msg.includes("families_slug_key")) return "That link was already taken. Try again.";

  return "Could not create the family. Try again.";
}

/**
 * Creates the family and its first person together — step 3 of the product
 * flow. The first person is the only one ever created with p_rel_kind='root';
 * every later write is "child of a union" or "spouse of a person", which is
 * what keeps the single-root invariant that lib/layout.ts depends on.
 */
export async function createFamilyAction(
  _prev: WizardState,
  formData: FormData,
): Promise<WizardState> {
  const userId = await currentUserId();
  if (!userId) redirect("/login");

  const familyName = String(formData.get("familyName") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const personName = String(formData.get("personName") ?? "").trim();
  const birthYearRaw = String(formData.get("birthYear") ?? "").trim();
  const birthYear = Number(birthYearRaw);
  const genderRaw = String(formData.get("gender") ?? "");
  const gender = genderRaw === "male" || genderRaw === "female" ? genderRaw : null;

  const values = { familyName, description, personName, birthYear: birthYearRaw, gender: genderRaw };
  const fail = (error: string): WizardState => ({ error, values });

  if (!familyName) return fail("Give the family a name.");
  if (familyName.length > 120) return fail("That family name is too long.");
  if (description.length > 2000) return fail("Keep the description under 2000 characters.");

  if (!birthYearRaw) return fail("Enter a birth year for the first person.");
  const personProblem = nameError(personName) ?? birthYearError(birthYear);
  if (personProblem) return fail(personProblem);
  if (!gender) return fail("Choose Male or Female for the first person.");

  const slug = familySlugFor(familyName);
  const actorHash = await hashActor();

  try {
    // One transaction: a family with no people would strand the owner on an
    // empty canvas.
    await sql.begin(async (tx) => {
      const [family] = await tx<{ id: string }[]>`
        insert into families (slug, name, description, owner_id)
        values (${slug}, ${familyName}, ${description || null}, ${userId})
        returning id`;
      await tx`
        select app_add_person(
          p_family_id  => ${family.id},
          p_slug       => ${slugify(personName)},
          p_name       => ${personName},
          p_birth_year => ${birthYear},
          p_death_year => null,
          p_bio        => null,
          p_gender     => ${gender},
          p_photo_key  => null,
          p_rel_kind   => 'root',
          p_rel_target => null,
          p_actor_id   => ${userId},
          p_actor_hash => ${actorHash}
        )`;
    });
  } catch (e) {
    return fail(describeDbError(e));
  }

  // Outside the try: redirect() works by throwing.
  redirect(`/f/${slug}`);
}
