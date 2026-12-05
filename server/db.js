import { MongoClient } from "mongodb";

const G = Symbol.for("fw.mongo");

export async function getDb() {
  const slot = globalThis[G];
  if (slot?.db) return slot.db;
  if (slot?.ready) return slot.ready;

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Falta MONGODB_URI");

  const ready = (async () => {
    const client = new MongoClient(uri, {
      maxPoolSize: 1,
      minPoolSize: 0,
      maxIdleTimeMS: 15_000,
      serverSelectionTimeoutMS: 8_000,
    });
    await client.connect();
    const db = client.db(process.env.MONGODB_DB || "futurewarriors");
    globalThis[G] = { client, db };
    return db;
  })();

  globalThis[G] = { ...(slot || {}), ready };
  try {
    return await ready;
  } catch (e) {
    globalThis[G] = undefined;
    throw e;
  }
}
