import { expect } from "chai";
import { network } from "hardhat";
import * as rules from "../app/src/rules.js";

const { ethers, networkHelpers } = await network.create();
const { time, loadFixture } = networkHelpers;

const DAY = 24n * 60n * 60n;
const PRICE = ethers.parseEther("0.05");
const DEPOSIT = ethers.parseEther("0.5");
const RENT = PRICE * 3n;
const CLAIM = ethers.parseEther("0.2");
const ID = 1n;

describe("DI peržiūros radiniai", function () {
  async function active() {
    const [owner, renter, arbiter, stranger] = await ethers.getSigners();
    const escrow = await ethers.deployContract("RentalEscrow", [], owner);
    await escrow.listItem("Fotoaparatas", PRICE, DEPOSIT, 14, arbiter.address);
    await escrow.connect(renter).requestRental(ID, 3, { value: RENT + DEPOSIT });
    await escrow.approveRequest(ID);
    await escrow.connect(renter).confirmPickup(ID);
    return { escrow, owner, renter, arbiter, stranger };
  }

  async function claimed() {
    const ctx = await active();
    await ctx.escrow.connect(ctx.renter).declareReturn(ID);
    await ctx.escrow.openClaim(ID, CLAIM, "Subraižyta");
    return ctx;
  }

  const passDeadline = async (escrow, extra = 0n) =>
    time.increaseTo((await escrow.getRental(ID)).deadline + extra + 1n);

  async function claimAfterGrace({ escrow }, extraDays = 0n) {
    await passDeadline(escrow, (2n + extraDays) * DAY);
    await escrow.claimNotReturned(ID, "Negrąžinta");
  }

  describe("1. Mokestis už vėlavimą, kai daiktas negrąžintas", function () {
    it("negrąžinęs daikto nuomininkas neišvengia mokesčio, jei arbitras tyli", async function () {
      const ctx = await loadFixture(active);
      await claimAfterGrace(ctx);
      await ctx.escrow.connect(ctx.renter).disputeClaim(ID, "Nesutinku");
      await passDeadline(ctx.escrow);
      await ctx.escrow.connect(ctx.renter).finalizeExpired(ID);
      expect(await ctx.escrow.pendingWithdrawals(ctx.owner.address)).to.equal(RENT + 2n * PRICE);
      expect(await ctx.escrow.pendingWithdrawals(ctx.renter.address)).to.equal(DEPOSIT - 2n * PRICE);
    });

    it("savininkas delsdamas šio mokesčio nepadidina", async function () {
      const ctx = await loadFixture(active);
      await claimAfterGrace(ctx, 30n);
      const { lateFee, claimAmount } = await ctx.escrow.getRental(ID);
      expect(lateFee).to.equal(2n * PRICE);
      expect(claimAmount).to.equal(DEPOSIT - 2n * PRICE);
    });

    it("kai mokestis suvalgo visą užstatą, nuoma užbaigiama iškart", async function () {
      const { escrow, owner, renter, arbiter } = await loadFixture(active);
      await escrow.listItem("Dronas", PRICE, PRICE, 5, arbiter.address);
      await escrow.connect(renter).requestRental(2, 1, { value: 2n * PRICE });
      await escrow.approveRequest(2);
      await escrow.connect(renter).confirmPickup(2);
      await time.increase(4n * DAY);
      await escrow.claimNotReturned(2, "Negrąžinta");
      expect((await escrow.getRental(2)).state).to.equal(7n);
      expect(await escrow.pendingWithdrawals(owner.address)).to.equal(2n * PRICE);
    });
  });

  describe("2. Pretenzijos atšaukimas", function () {
    it("savininkas atšaukia pretenziją, kol nuomininkas neatsakė", async function () {
      const { escrow, owner, renter } = await loadFixture(claimed);
      await expect(escrow.cancelClaim(ID)).to.emit(escrow, "ClaimCancelled").withArgs(ID);
      expect(await escrow.pendingWithdrawals(owner.address)).to.equal(RENT);
      expect(await escrow.pendingWithdrawals(renter.address)).to.equal(DEPOSIT);
      expect(await escrow.totalLocked()).to.equal(0n);
    });

    it("savininkas atšaukia pretenziją ir per ginčą, o mokestis už vėlavimą lieka", async function () {
      const ctx = await loadFixture(active);
      await claimAfterGrace(ctx);
      await ctx.escrow.connect(ctx.renter).disputeClaim(ID, "Grąžinau šiandien");
      await ctx.escrow.cancelClaim(ID);
      expect(await ctx.escrow.pendingWithdrawals(ctx.renter.address)).to.equal(DEPOSIT - 2n * PRICE);
    });

    it("kiti dalyviai pretenzijos atšaukti negali, o be pretenzijos nėra ką atšaukti", async function () {
      const { escrow, owner, renter, arbiter, stranger } = await loadFixture(claimed);
      for (const signer of [renter, arbiter, stranger]) {
        await expect(escrow.connect(signer).cancelClaim(ID))
          .to.be.revertedWithCustomError(escrow, "NotAuthorized");
      }
      await escrow.cancelClaim(ID);
      await expect(escrow.connect(owner).cancelClaim(ID))
        .to.be.revertedWithCustomError(escrow, "InvalidState");
    });
  });

  describe("3. Sąsaja parodo, kieno dabar eilė", function () {
    it("kiekvienoje būsenoje nurodytas dalyvis tikrai turi leistiną veiksmą", function () {
      const item = { owner: "0xA", arbiter: "0xC" };
      const accounts = { owner: "0xA", renter: "0xB", arbiter: "0xC" };
      const expected = { 1: "owner", 2: "renter", 3: "renter", 4: "owner", 5: "renter", 6: "arbiter" };
      for (const [state, role] of Object.entries(expected)) {
        const rental = { renter: "0xB", state: Number(state), deadline: 100n, deposit: 5n, lateFee: 0n };
        expect(rules.waitingRole(rental, 50n)).to.equal(role);
        const actions = rules.availableActions(item, rental, accounts[role], 50n);
        expect(actions.some(({ optional }) => !optional)).to.equal(true);
      }
    });

    it("pasibaigus terminui ar užbaigus nuomą, vieno atsakingo dalyvio nebėra", function () {
      expect(rules.waitingRole({ state: 6, deadline: 100n }, 101n)).to.equal(null);
      expect(rules.waitingRole({ state: 7, deadline: 0n }, 101n)).to.equal(null);
    });
  });
});
