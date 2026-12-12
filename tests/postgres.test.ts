// The same checks on Postgres (what Supabase is), using PGlite: a real Postgres inside this process, behind a socket
import { afterAll, beforeAll } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { openDb, type Db } from "../src/server/db";
import { suite } from "./shared";

let db: Db;
let server: PGLiteSocketServer;
beforeAll(async () => {
  const pg = await PGlite.create();
  server = new PGLiteSocketServer({ db: pg, port: 54329, host: "127.0.0.1" });
  await server.start();
  db = await openDb("postgres", "postgres://postgres:postgres@127.0.0.1:54329/postgres?sslmode=disable");
});
afterAll(async () => {
  await db.sql.close();
  await server.stop();
});
suite(() => db);
