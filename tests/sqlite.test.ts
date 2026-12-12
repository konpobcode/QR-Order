import { beforeAll } from "bun:test";
import { openDb, type Db } from "../src/server/db";
import { suite } from "./shared";

let db: Db;
beforeAll(async () => {
  db = await openDb("sqlite", ":memory:");
});
suite(() => db);
