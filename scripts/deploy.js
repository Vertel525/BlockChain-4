import { mkdir, writeFile } from "node:fs/promises";
import { artifacts, network } from "hardhat";

const { ethers } = await network.create();
const { chainId } = await ethers.provider.getNetwork();
if (chainId !== 31337n) {
  throw new Error(`Scenarijus skirtas vietiniam tinklui (31337), o prisijungta prie ${chainId}`);
}

const [owner, renter, arbiter, stranger] = await ethers.getSigners();
const escrow = await ethers.deployContract("RentalEscrow", [], owner);
await escrow.waitForDeployment();

const items = [
  ["Fotoaparatas Sony A7 IV", "0.05", "0.5", 14],
  ["Perforatorius Bosch GBH 2-26", "0.01", "0.1", 30],
];
for (const [title, pricePerDay, deposit, maxDays] of items) {
  const tx = await escrow.listItem(
    title,
    ethers.parseEther(pricePerDay),
    ethers.parseEther(deposit),
    maxDays,
    arbiter.address,
  );
  await tx.wait();
}

const address = await escrow.getAddress();
const { abi } = await artifacts.readArtifact("RentalEscrow");
const { blockNumber } = await escrow.deploymentTransaction().wait();
const deployment = {
  chainId: Number(chainId),
  chainName: "Hardhat Local",
  rpcUrl: "http://127.0.0.1:8545",
  address,
  deployBlock: blockNumber,
  abi,
};
const directory = new URL("../app/public/", import.meta.url);
await mkdir(directory, { recursive: true });
await writeFile(
  new URL("deployment.json", directory),
  JSON.stringify(deployment, null, 2) + "\n",
);

console.log(`RentalEscrow adresas: ${address}`);
console.log(`Tinklo chain ID:      ${chainId}`);
console.log(`Paskelbta daiktų:     ${await escrow.itemCount()}`);
console.table({
  "Savininkas (#0)": owner.address,
  "Nuomininkas (#1)": renter.address,
  "Arbitras (#2)": arbiter.address,
  "Pašalinis (#3)": stranger.address,
});
