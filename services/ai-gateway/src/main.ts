import { buildGatewayServer } from "./index.js";

const port = Number(process.env.PORT ?? 4100);
const app = buildGatewayServer();
await app.listen({ port, host: "0.0.0.0" });
console.log(`ai-gateway listening on :${port}`);
