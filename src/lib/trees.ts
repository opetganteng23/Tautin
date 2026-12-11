import { revalidatePath } from "next/cache";
import type { Db, ObjectId } from "mongodb";
import { getDb } from "./db";
import { isReserved } from "./reserved";
import type { Plan, Profile, User } from "./types";

/**
 * "Tree" = satu halaman link-in-bio (satu dokumen `profiles` dengan `username` unik).
 * Satu akun bisa punya beberapa tree; tree utama (`isPrimary`) memakai username akun dan tidak bisa dihapus.
 */

export const USERNAME_RE = /^[a-z0-9_.]{3,30}$/;

/** Batas jumlah tree per paket. Paket lama tanpa field ini dianggap 1 tree. */
export const treeLimit = (plan: Pick<Plan, "maxTrees">) => Math.max(1, plan.maxTrees ?? 1);

const newTreeFields = (user: Pick<User, "_id">, username: string, displayName: string, isPrimary: boolean, createdAt = new Date()) => ({
  userId: user._id, username, isPrimary, displayName, bio: "", avatarUrl: "", themeId: null, themeOverrides: {}, customDomain: null, createdAt,
});

/** Tree utama akun; dibuat bila belum ada. Aman dipanggil berulang. */
export async function ensurePrimaryTree(user: Pick<User, "_id" | "username"> & { createdAt?: Date }, db?: Db): Promise<Profile> {
  db ??= await getDb();
  const col = db.collection<Profile>("profiles");
  const primary = await col.findOne({ userId: user._id, isPrimary: true });
  if (primary) return primary;
  // Data lama: satu profil per akun tanpa username/isPrimary. Jadikan itu tree utama (tidak ada data yang dibuang).
  const legacy = (await col.findOne({ userId: user._id, username: user.username })) ?? (await col.find({ userId: user._id }).sort({ _id: 1 }).limit(1).next());
  if (legacy) {
    await col.updateOne({ _id: legacy._id }, { $set: { isPrimary: true, username: legacy.username ?? user.username, createdAt: legacy.createdAt ?? user.createdAt ?? new Date() } });
    return (await col.findOne({ _id: legacy._id }))!;
  }
  await col.updateOne(
    { userId: user._id, isPrimary: true },
    { $setOnInsert: newTreeFields(user, user.username, user.username, true, user.createdAt ?? new Date()) },
    { upsert: true }
  );
  return (await col.findOne({ userId: user._id, isPrimary: true }))!;
}

/** Semua tree milik akun: utama dulu, lalu urut waktu dibuat. */
export async function listTrees(userId: ObjectId) {
  const db = await getDb();
  return db.collection<Profile>("profiles").find({ userId }).sort({ isPrimary: -1, createdAt: 1, _id: 1 }).toArray();
}

/** Tree yang sedang diedit di dashboard (`?tree=<id>`); default tree utama. */
export async function getTree(user: User, req: Request): Promise<Profile | null> {
  const id = new URL(req.url).searchParams.get("tree");
  const primary = await ensurePrimaryTree(user);
  if (!id || id === primary._id.toString()) return primary;
  const trees = await listTrees(user._id);
  return trees.find((t) => t._id.toString() === id) ?? null;
}

/** Username tersedia untuk tree baru? Unik di seluruh tree dan akun, dan bukan kata yang dicadangkan. */
export async function usernameAvailable(username: string) {
  if (!USERNAME_RE.test(username) || (await isReserved(username))) return false;
  const db = await getDb();
  const [p, u] = await Promise.all([
    db.collection("profiles").findOne({ username }, { projection: { _id: 1 } }),
    db.collection("users").findOne({ username }, { projection: { _id: 1 } }),
  ]);
  return !p && !u;
}

export async function createTree(user: User, username: string, displayName: string) {
  const db = await getDb();
  const r = await db.collection("profiles").insertOne(newTreeFields(user, username, displayName, false));
  return r.insertedId;
}

/** Buang cache halaman publik semua tree milik akun. */
export async function revalidateTrees(userId: ObjectId) {
  for (const t of await listTrees(userId)) if (t.username) revalidatePath(`/${t.username}`);
}

/**
 * Migrasi ke multi-tree. NON-DESTRUKTIF dan IDEMPOTEN (aman dijalankan berkali-kali):
 * - tiap akun mendapat tree utama dengan username akun (profil lama dipakai ulang, bukan diganti),
 * - link lama diberi `profileId` tree utama,
 * - paket lama tanpa `maxTrees` diberi nilai awal (Free 1, berbayar 5), bisa diubah admin.
 * Tidak ada dokumen yang dihapus.
 */
export async function migrateTrees(db: Db) {
  const users = db.collection<User>("users");
  const profiles = db.collection<Profile>("profiles");
  const links = db.collection("links");

  // Akun yang belum punya tree utama.
  const withPrimary = await profiles.distinct("userId", { isPrimary: true });
  const cursor = users.find({ _id: { $nin: withPrimary } }, { projection: { _id: 1, username: 1, createdAt: 1 } });
  for await (const u of cursor) await ensurePrimaryTree(u, db);

  // Link lama tanpa tree: pasangkan ke tree utama pemiliknya.
  const owners = await links.distinct("userId", { profileId: { $exists: false } });
  for (const userId of owners) {
    const primary = await profiles.findOne({ userId, isPrimary: true }, { projection: { _id: 1 } });
    if (primary) await links.updateMany({ userId, profileId: { $exists: false } }, { $set: { profileId: primary._id } });
  }

  await db.collection("plans").updateMany({ maxTrees: { $exists: false }, isFree: true }, { $set: { maxTrees: 1 } });
  await db.collection("plans").updateMany({ maxTrees: { $exists: false }, isFree: { $ne: true } }, { $set: { maxTrees: 5 } });
}
