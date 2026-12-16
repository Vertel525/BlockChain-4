import { readFile } from "node:fs/promises";
import { createReader } from "../app/src/chain.js";

const REFRESHES = 10;
const deployment = JSON.parse(
  await readFile(new URL("../app/public/deployment.json", import.meta.url), "utf8"),
);
const reader = createReader(deployment);
const account = await (await reader.provider.getSigner(1)).getAddress();

let calls = 0;
reader.provider.on("debug", ({ action, payload }) => {
  if (action === "sendRpcPayload") calls += [payload].flat().length;
});

for (let i = 0; i < REFRESHES; i++) {
  const { rentals } = await reader.read(account);
  if (rentals.length > 0) await reader.history(rentals[0].id);
}

console.log(`Atnaujinimų: ${REFRESHES}, RPC užklausų: ${calls}`);
process.exit(0);
