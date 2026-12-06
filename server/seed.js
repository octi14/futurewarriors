import "dotenv/config";
import bcrypt from "bcryptjs";
import { getDb } from "./db.js";

const ACCOUNTS = [
  { username: "nelford", password: "1234" },
  { username: "totti", password: "1234" },
  { username: "deplax", password: "1234" },
  { username: "tilin", password: "1234" },
];

async function main() {
  const db = await getDb();
  const users = db.collection("users");
  await users.createIndex({ username: 1 }, { unique: true });
  for (const a of ACCOUNTS) {
    const hash = await bcrypt.hash(a.password, 10);
    await users.updateOne(
      { username: a.username },
      {
        $setOnInsert: {
          username: a.username,
          lat: null,
          lon: null,
          inventory: { coins: 8, equipment: null, bag: [], core: null, uniqueDropCounts: {} },
          createdAt: new Date(),
        },
        $set: { passwordHash: hash, updatedAt: new Date() },
      },
      { upsert: true },
    );
    console.log("ok:", a.username);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
