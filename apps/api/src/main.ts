import { buildServer } from "./server.js";
import { createDb } from "@gitatlas/db";

const url = process.env.DATABASE_URL ?? "postgres://localhost:5432/gitatlas";
const app = await buildServer({ db: createDb(url) });
const port = Number(process.env.PORT ?? 4000);
await app.listen({ port, host: "0.0.0.0" });
console.log(`api listening on :${port}`);
