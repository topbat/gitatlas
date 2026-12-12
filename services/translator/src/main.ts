import { buildTranslatorServer } from "./server.js";

const port = Number(process.env.PORT ?? 4200);
const app = await buildTranslatorServer({
  gatewayUrl: process.env.GATEWAY_URL ?? "http://localhost:4100",
});
await app.listen({ port, host: "0.0.0.0" });
console.log(`translator listening on :${port}`);
