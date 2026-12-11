import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { applyPlanLimits, effectivePlan } from "@/lib/plans";
import { createTree, ensurePrimaryTree, listTrees, treeLimit, usernameAvailable, USERNAME_RE } from "@/lib/trees";
import { bad, oid, unauthorized } from "@/lib/api";

/** Daftar tree milik akun + batas paket. */
export async function GET() {
  const u = await getCurrentUser();
  if (!u) return unauthorized();
  await ensurePrimaryTree(u);
  const [trees, { plan }] = await Promise.all([listTrees(u._id), effectivePlan(u)]);
  return NextResponse.json({
    maxTrees: treeLimit(plan),
    planName: plan.name,
    trees: trees.map((t) => ({ id: t._id.toString(), username: t.username, displayName: t.displayName, isPrimary: !!t.isPrimary, disabledByPlan: !!t.disabledByPlan })),
  });
}

const schema = z.object({
  username: z.string().trim().toLowerCase().regex(USERNAME_RE, "Username 3-30 karakter: huruf, angka, _ atau ."),
  displayName: z.string().trim().max(60).optional(),
});

/** Buat tree baru (dibatasi plan.maxTrees). */
export async function POST(req: Request) {
  const u = await getCurrentUser();
  if (!u) return unauthorized();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad(parsed.error.issues[0].message);
  const { username } = parsed.data;
  const { plan } = await effectivePlan(u);
  await ensurePrimaryTree(u);
  const count = (await listTrees(u._id)).length;
  if (count >= treeLimit(plan)) return bad(`Batas ${treeLimit(plan)} tree pada paket ${plan.name} tercapai. Upgrade paket untuk menambah.`, 403);
  if (!(await usernameAvailable(username))) return bad("Username tidak tersedia", 409);
  try {
    const id = await createTree(u, username, parsed.data.displayName || username);
    return NextResponse.json({ ok: true, id: id.toString() });
  } catch (e: unknown) {
    if ((e as { code?: number }).code === 11000) return bad("Username tidak tersedia", 409);
    throw e;
  }
}

/** Hapus tree (bukan tree utama) beserta link-nya. */
export async function DELETE(req: Request) {
  const u = await getCurrentUser();
  if (!u) return unauthorized();
  const id = oid(new URL(req.url).searchParams.get("id"));
  if (!id) return bad("ID tidak valid");
  const db = await getDb();
  const tree = await db.collection("profiles").findOne({ _id: id, userId: u._id });
  if (!tree) return bad("Tree tidak ditemukan", 404);
  if (tree.isPrimary) return bad("Tree utama tidak bisa dihapus");
  await db.collection("links").deleteMany({ profileId: id, userId: u._id });
  await db.collection("profiles").deleteOne({ _id: id, userId: u._id });
  revalidatePath(`/${tree.username}`);
  await applyPlanLimits(u._id); // slot kosong: tree yang tadinya nonaktif bisa aktif lagi
  return NextResponse.json({ ok: true });
}
