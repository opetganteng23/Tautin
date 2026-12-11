import { MongoClient, Db } from "mongodb";
import { env } from "./env";
import { ensureDefaults } from "./seed";
import { migrateTrees } from "./trees";

const g = globalThis as unknown as { _mongo?: Promise<MongoClient>; _init?: Promise<void> };
const YEAR = 365 * 24 * 3600;

export async function getDb(): Promise<Db> {
  if (!g._mongo) g._mongo = new MongoClient(env("MONGODB_URI")).connect();
  const db = (await g._mongo).db();
  // Semua request menunggu inisialisasi yang sama (indeks, data awal, migrasi) sebelum jalan.
  g._init ??= (async () => {
    await ensureIndexes(db);
    await ensureDefaults(db);
    await migrateTrees(db);
    await ensureTreeIndexes(db);
  })().catch((e) => { g._init = undefined; throw e; });
  await g._init;
  return db;
}

async function ensureIndexes(db: Db) {
  await db.collection("users").createIndex({ email: 1 }, { unique: true });
  await db.collection("users").createIndex({ username: 1 }, { unique: true });
  await db.collection("rateLimits").createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });
  // Multi-tree: satu akun boleh punya banyak profil. Indeks unik lama pada userId diganti indeks biasa
  // (hanya indeksnya yang diganti; tidak ada data yang dihapus).
  const old = (await db.collection("profiles").indexes().catch(() => [])).find((i) => i.name === "userId_1");
  if (old?.unique) await db.collection("profiles").dropIndex("userId_1");
  await db.collection("profiles").createIndex({ userId: 1 });
  await db.collection("links").createIndex({ userId: 1, order: 1 });
  await db.collection("orders").createIndex({ midtransOrderId: 1 }, { unique: true });
  await db.collection("orders").createIndex({ userId: 1, createdAt: -1 });
  await db.collection("blocklist").createIndex({ domain: 1 }, { unique: true });
  // Data mentah analitik disimpan 12 bulan (UU PDP: IP hanya berupa hash).
  await db.collection("clickEvents").createIndex({ timestamp: 1 }, { expireAfterSeconds: YEAR });
  await db.collection("clickEvents").createIndex({ profileId: 1, timestamp: -1 });
  await db.collection("pageViews").createIndex({ timestamp: 1 }, { expireAfterSeconds: YEAR });
  await db.collection("pageViews").createIndex({ profileId: 1, timestamp: -1 });
  await db.collection("analyticsDaily").createIndex({ profileId: 1, date: 1 }, { unique: true });
}

/** Dibuat setelah migrasi, saat semua profil sudah punya username / semua link punya profileId. */
async function ensureTreeIndexes(db: Db) {
  await db.collection("profiles").createIndex({ username: 1 }, { unique: true, partialFilterExpression: { username: { $type: "string" } } });
  await db.collection("profiles").createIndex({ userId: 1, isPrimary: 1 }, { unique: true, partialFilterExpression: { isPrimary: true } });
  await db.collection("links").createIndex({ profileId: 1, order: 1 });
}
