import { readFile } from "node:fs/promises";
import { Contract, JsonRpcProvider, formatEther, formatUnits } from "ethers";

const { rpcUrl, chainId, address, abi, deployBlock } = JSON.parse(
  await readFile(new URL("../app/public/deployment.json", import.meta.url), "utf8"),
);
const provider = new JsonRpcProvider(rpcUrl, chainId, { staticNetwork: true, cacheTimeout: -1 });
const contract = new Contract(address, abi, provider);

const transactions = [];
const latest = await provider.getBlockNumber();
for (let number = deployBlock + 1; number <= latest; number++) {
  const block = await provider.getBlock(number, true);
  for (const transaction of block.prefetchedTransactions) {
    if (transaction.to?.toLowerCase() !== address.toLowerCase()) continue;
    const receipt = await provider.getTransactionReceipt(transaction.hash);
    const name = contract.interface.parseTransaction(transaction)?.name ?? "?";
    transactions.push({ name, transaction, receipt });
  }
}

console.log(`Tinklas ${chainId}, sutartis ${address}\n`);
console.table(transactions.map(({ name, transaction, receipt }) => ({
  blokas: receipt.blockNumber,
  funkcija: name,
  gasUsed: Number(receipt.gasUsed),
  "gas limit": Number(transaction.gasLimit),
  "pervesta ETH": formatEther(transaction.value),
  rezultatas: receipt.status === 1 ? "įvykdyta" : "atmesta",
})));

const request = transactions.find(({ name, receipt }) => name === "requestRental" && receipt.status === 1);
if (!request) {
  console.log("Nuomos užklausos dar nėra. Atlik ją per DApp arba paleisk npm run gas:scenario.");
  process.exit(0);
}

const { transaction, receipt } = request;
const fee = receipt.gasUsed * receipt.gasPrice;
const before = await provider.getBalance(transaction.from, receipt.blockNumber - 1);
const after = await provider.getBalance(transaction.from, receipt.blockNumber);
console.log(`\nrequestRental mokestis, transakcija ${transaction.hash}`);
console.log(`  gasUsed             ${receipt.gasUsed}`);
console.log(`  effectiveGasPrice   ${receipt.gasPrice} wei (${formatUnits(receipt.gasPrice, "gwei")} gwei)`);
console.log(`  tinklo mokestis     ${fee} wei (${formatEther(fee)} ETH)`);
console.log(`  pervesta sutarčiai  ${transaction.value} wei (${formatEther(transaction.value)} ETH)`);
console.log(`  balansas sumažėjo   ${before - after} wei`);
console.log(`  mokestis + suma     ${fee + transaction.value} wei`);

const state = async () => ({
  block: await provider.getBlockNumber(),
  nonce: await provider.getTransactionCount(transaction.from),
  balance: await provider.getBalance(transaction.from),
});
const data = contract.interface.encodeFunctionData("getRental", [1n]);
const stateBefore = await state();
const result = await provider.send("eth_call", [{ from: transaction.from, to: address, data }, "latest"]);
const stateAfter = await state();
const estimate = await provider.estimateGas({ from: transaction.from, to: address, data });
const [rental] = contract.interface.decodeFunctionResult("getRental", result);
console.log("\neth_call: getRental(1)");
console.log(`  atsakymas           nuomininkas ${rental.renter}, būsena ${rental.state}`);
console.log(`  bloko numeris       ${stateBefore.block} -> ${stateAfter.block}`);
console.log(`  paskyros nonce      ${stateBefore.nonce} -> ${stateAfter.nonce}`);
console.log(`  balanso pokytis     ${stateAfter.balance - stateBefore.balance} wei`);
console.log(`  mazgo darbas        apie ${estimate} gas, jei tai būtų transakcija`);
process.exit(0);
