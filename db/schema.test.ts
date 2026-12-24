// npm test: db/schema.sql on an in-memory Postgres, no database needed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const schema = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
const db = new PGlite();
const one = async <T>(q: string, args: unknown[] = []) => (await db.query<T>(q, args)).rows[0];

async function family(slug: string) {
  return (await one<{ id: string }>("insert into families (slug, name, owner_id) values ($1, 'Test', '1001') returning id", [slug])).id;
}
async function add(familyId: string, slug: string, kind: string, target: string | null, photo: string | null = null) {
  const q = "select (app_add_person($1, $2, $2, 1950::smallint, null, null, null, $5, $3, $4, '1001', 'hash')).id";
  return (await one<{ id: string }>(q, [familyId, slug, kind, target, photo])).id;
}
const unionOf = async (person: string) =>
  (await one<{ id: string }>("select id from unions where $1::uuid in (partner_a, partner_b)", [person])).id;

before(async () => {
  await db.exec(schema);
  await db.exec(schema); // running the migration again changes nothing and fails nothing
});

test("a tree: root, spouse, children in order, and an audit row for each write", async () => {
  const f = await family("tree");
  const root = await add(f, "root", "root", null);
  await add(f, "spouse", "spouse", root);
  const union = await unionOf(root);
  await add(f, "first", "child", union);
  await add(f, "second", "child", union);

  const kids = await db.query<{ slug: string }>("select slug from people where parent_union_id = $1 order by sibling_order", [union]);
  assert.deepEqual(kids.rows.map((r) => r.slug), ["first", "second"]);
  await assert.rejects(add(f, "third", "spouse", root), /already a partner/);

  const log = await one<{ n: number; who: string }>("select count(*)::int n, min(actor_id) who from person_edits where family_id = $1 and entity <> 'family'", [f]);
  assert.deepEqual(log, { n: 5, who: "1001" });
});

test("deleting someone with a spouse and children keeps the children, and can be undone", async () => {
  const f = await family("delete");
  const root = await add(f, "root", "root", null);
  await add(f, "spouse", "spouse", root);
  const child = await add(f, "child", "child", await unionOf(root));

  await db.query("select app_delete_person($1, '1001', null)", [root]);
  const kept = await one<{ family_id: string; parent_union_id: string | null }>("select family_id, parent_union_id from people where id = $1", [child]);
  assert.deepEqual(kept, { family_id: f, parent_union_id: null });

  const edit = await one<{ id: number }>("select id from person_edits where entity_id = $1 and action = 'delete'", [root]);
  await db.query("select app_revert_edit($1, '1001', null)", [edit.id]);
  assert.equal((await one<{ slug: string }>("select slug from people where id = $1", [root])).slug, "root");
  await assert.rejects(db.query("select app_revert_edit($1, '1001', null)", [edit.id]), /already reverted/);
});

test("nothing crosses from one family to another", async () => {
  const [a, b] = [await family("a"), await family("b")];
  const personA = await add(a, "root", "root", null);
  await assert.rejects(add(b, "x", "spouse", personA), /not found in family/);
  await assert.rejects(add(b, "x", "root", null, `families/${a}/photos/p.jpg`), /people_photo_key_in_family/);
  await assert.rejects(
    db.query("insert into photos (key, family_id, mime, bytes) values ($1, $2, 'image/jpeg', '\\x00')", [`families/${a}/photos/p.jpg`, b]),
    /photos_key_in_family/,
  );
});

test("deleting a family removes its people and photos", async () => {
  const f = await family("gone");
  await add(f, "root", "root", null);
  await db.query("insert into photos (key, family_id, mime, bytes) values ($1, $2, 'image/jpeg', '\\x00')", [`families/${f}/photos/p.jpg`, f]);
  await db.query("delete from families where id = $1", [f]);
  assert.equal((await one<{ n: number }>("select (select count(*) from people where family_id = $1)::int + (select count(*) from photos where family_id = $1)::int n", [f])).n, 0);
});
