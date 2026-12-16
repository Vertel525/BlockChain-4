const days = Number(process.argv[2]);
if (!Number.isInteger(days) || days < 1 || days > 400) {
  console.error("Nurodyk dienų skaičių, pavyzdžiui: npm run time 3");
  process.exit(1);
}

async function rpc(method, params = []) {
  const response = await fetch("http://127.0.0.1:8545", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const { result, error } = await response.json();
  if (error) throw new Error(error.message);
  return result;
}

await rpc("evm_increaseTime", [days * 24 * 60 * 60]);
await rpc("evm_mine");
const block = await rpc("eth_getBlockByNumber", ["latest", false]);
console.log(`Vietinio tinklo laikas: ${new Date(Number(block.timestamp) * 1000).toLocaleString("lt-LT")}`);
