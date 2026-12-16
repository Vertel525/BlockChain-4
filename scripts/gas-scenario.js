import { readFile } from "node:fs/promises";
import { network } from "hardhat";

const ITEM_ID = 1n;
const DAYS = 3n;

const { ethers } = await network.create();
const { address } = JSON.parse(
  await readFile(new URL("../app/public/deployment.json", import.meta.url), "utf8"),
);
const [owner, renter, arbiter] = await ethers.getSigners();
const escrow = await ethers.getContractAt("RentalEscrow", address);
if ((await escrow.rentalCount()) !== 0n) {
  throw new Error("Scenarijui reikia naujo tinklo: iš naujo paleisk npm run node ir npm run deploy:local");
}

const value = await escrow.quote(ITEM_ID, DAYS);
const steps = [
  () => escrow.connect(renter).requestRental(ITEM_ID, DAYS, { value }),
  () => escrow.connect(owner).approveRequest(1n),
  () => escrow.connect(renter).confirmPickup(1n),
  () => escrow.connect(renter).declareReturn(1n),
  () => escrow.connect(owner).openClaim(1n, ethers.parseEther("0.1"), "Subraižytas objektyvas"),
  () => escrow.connect(renter).disputeClaim(1n, "Įbrėžimas jau buvo"),
  () => escrow.connect(arbiter).resolveDispute(1n, ethers.parseEther("0.05")),
  () => escrow.connect(owner).withdraw(),
  () => escrow.connect(renter).withdraw(),
  () => escrow.connect(renter).requestRental(ITEM_ID, DAYS, { value }),
  () => escrow.connect(renter).cancelRequest(2n),
];
for (const step of steps) await (await step()).wait();
console.log(`Atlikta transakcijų: ${steps.length}. Ataskaita: npm run gas:report`);
