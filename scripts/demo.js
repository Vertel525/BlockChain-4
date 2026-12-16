// Su jau įdiegta sutartimi atlieka pagrindinę eigą ir vieną neleistiną veiksmą.
import { readFile } from "node:fs/promises";
import { network } from "hardhat";

const STATES = [
  "None", "Requested", "Approved", "Active", "ReturnDeclared",
  "ClaimOpened", "Disputed", "Completed", "Cancelled",
];
const ITEM_ID = 1n;
const DAYS = 3n;

const { ethers } = await network.create();
const { address } = JSON.parse(
  await readFile(new URL("../deployments/localhost.json", import.meta.url), "utf8"),
);
if ((await ethers.provider.getCode(address)) === "0x") {
  throw new Error("Šiuo adresu sutarties nėra. Pirmiausia paleisk: npm run deploy:local");
}

const [owner, renter, , stranger] = await ethers.getSigners();
const escrow = await ethers.getContractAt("RentalEscrow", address);

async function step(label, txPromise, rentalId) {
  await (await txPromise).wait();
  const { state } = await escrow.getRental(rentalId);
  console.log(`${label} -> ${STATES[Number(state)]}`);
}

const payment = await escrow.quote(ITEM_ID, DAYS);
const rentalId = (await escrow.rentalCount()) + 1n;
console.log(`Nuoma #${rentalId}: sumokama ${ethers.formatEther(payment)} ETH`);

await step("Nuomininkas: requestRental", escrow.connect(renter).requestRental(ITEM_ID, DAYS, { value: payment }), rentalId);

try {
  await escrow.connect(stranger).approveRequest.staticCall(rentalId);
  throw new Error("Pašalinis neturėjo galėti patvirtinti užklausos");
} catch (error) {
  // Per HTTP tinklą klaida ateina užkoduota, todėl pavadinimą iššifruojame pagal ABI.
  const name = error.data ? escrow.interface.parseError(error.data)?.name : undefined;
  if (name !== "NotAuthorized") throw error;
  console.log("Pašalinis:   approveRequest -> ATMESTA (NotAuthorized)");
}

await step("Savininkas:  approveRequest", escrow.connect(owner).approveRequest(rentalId), rentalId);
await step("Nuomininkas: confirmPickup", escrow.connect(renter).confirmPickup(rentalId), rentalId);
await step("Nuomininkas: declareReturn", escrow.connect(renter).declareReturn(rentalId), rentalId);
await step("Savininkas:  confirmReturn", escrow.connect(owner).confirmReturn(rentalId), rentalId);

for (const [label, signer] of [["Savininkas: ", owner], ["Nuomininkas:", renter]]) {
  const amount = await escrow.pendingWithdrawals(signer.address);
  await (await escrow.connect(signer).withdraw()).wait();
  console.log(`${label} withdraw -> ${ethers.formatEther(amount)} ETH`);
}
console.log(`Sutarties likutis: ${ethers.formatEther(await ethers.provider.getBalance(address))} ETH`);
