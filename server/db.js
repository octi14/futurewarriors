import { MongoClient } from "mongodb";

let client;
let db;

export async function getDb() {
  if (db) return db;
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Falta MONGODB_URI");
  client = new MongoClient(uri);
  await client.connect();
  db = client.db(process.env.MONGODB_DB || "futurewarriors");
  await db.collection("users").createIndex({ username: 1 }, { unique: true });
  return db;
}
