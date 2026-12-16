import { expect } from "chai";
import { network } from "hardhat";
import { ACTIONS, availableActions, canRequest } from "../app/src/rules.js";

const { ethers, networkHelpers } = await network.create();
const { time, loadFixture } = networkHelpers;

const DAY = 24n * 60n * 60n;
const State = {
  Requested: 1n,
  Approved: 2n,
  Active: 3n,
  ReturnDeclared: 4n,
  ClaimOpened: 5n,
  Disputed: 6n,
  Completed: 7n,
  Cancelled: 8n,
};

const PRICE = ethers.parseEther("0.05");
const DEPOSIT = ethers.parseEther("0.5");
const DAYS = 3n;
const RENT = PRICE * DAYS;
const TOTAL = RENT + DEPOSIT;
const CLAIM = ethers.parseEther("0.2");
const ID = 1n;

describe("RentalEscrow", function () {
  async function listed() {
    const [owner, renter, arbiter, stranger] = await ethers.getSigners();
    const escrow = await ethers.deployContract("RentalEscrow", [], owner);
    await escrow.listItem("Fotoaparatas", PRICE, DEPOSIT, 14, arbiter.address);
    return { escrow, owner, renter, arbiter, stranger };
  }
  async function requested() {
    const ctx = await listed();
    await ctx.escrow.connect(ctx.renter).requestRental(ID, DAYS, { value: TOTAL });
    return ctx;
  }
  async function approved() {
    const ctx = await requested();
    await ctx.escrow.connect(ctx.owner).approveRequest(ID);
    return ctx;
  }
  async function active() {
    const ctx = await approved();
    await ctx.escrow.connect(ctx.renter).confirmPickup(ID);
    return ctx;
  }
  async function returned() {
    const ctx = await active();
    await ctx.escrow.connect(ctx.renter).declareReturn(ID);
    return ctx;
  }
  async function claimed() {
    const ctx = await returned();
    await ctx.escrow.connect(ctx.owner).openClaim(ID, CLAIM, "Subraižytas objektyvas");
    return ctx;
  }
  async function disputed() {
    const ctx = await claimed();
    await ctx.escrow.connect(ctx.renter).disputeClaim(ID, "Įbrėžimas jau buvo");
    return ctx;
  }

  const stateOf = async (escrow) => (await escrow.getRental(ID)).state;
  const passDeadline = async (escrow, extra = 0n) =>
    time.increaseTo((await escrow.getRental(ID)).deadline + extra + 1n);

  async function expectSolvent(escrow) {
    const balance = await ethers.provider.getBalance(await escrow.getAddress());
    expect(balance).to.equal((await escrow.totalLocked()) + (await escrow.totalPending()));
  }
  async function expectPayout({ escrow, owner, renter }, ownerAmount, renterAmount) {
    expect(await escrow.pendingWithdrawals(owner.address)).to.equal(ownerAmount);
    expect(await escrow.pendingWithdrawals(renter.address)).to.equal(renterAmount);
    expect(await escrow.totalLocked()).to.equal(0n);
    expect((await escrow.getItem(ID)).activeRentalId).to.equal(0n);
    await expectSolvent(escrow);
  }

  describe("Daikto skelbimas", function () {
    it("išsaugo daikto duomenis ir praneša įvykiu", async function () {
      const { escrow, owner, arbiter } = await loadFixture(listed);
      const item = await escrow.getItem(ID);
      expect(item.owner).to.equal(owner.address);
      expect(item.arbiter).to.equal(arbiter.address);
      expect(item.title).to.equal("Fotoaparatas");
      expect(item.listed).to.equal(true);
      await expect(escrow.listItem("Dronas", 1n, 2n, 5, arbiter.address))
        .to.emit(escrow, "ItemListed")
        .withArgs(2n, owner.address, arbiter.address, "Dronas", 1n, 2n, 5n);
    });

    it("atmeta netinkamus duomenis", async function () {
      const { escrow, owner, arbiter } = await loadFixture(listed);
      const cases = [
        ["title", ["", PRICE, DEPOSIT, 14, arbiter.address]],
        ["title", ["a".repeat(101), PRICE, DEPOSIT, 14, arbiter.address]],
        ["pricePerDay", ["X", 0n, DEPOSIT, 14, arbiter.address]],
        ["deposit", ["X", PRICE, 0n, 14, arbiter.address]],
        ["maxDays", ["X", PRICE, DEPOSIT, 0, arbiter.address]],
        ["maxDays", ["X", PRICE, DEPOSIT, 366, arbiter.address]],
        ["arbiter", ["X", PRICE, DEPOSIT, 14, ethers.ZeroAddress]],
        ["arbiter", ["X", PRICE, DEPOSIT, 14, owner.address]],
      ];
      for (const [field, args] of cases) {
        await expect(escrow.listItem(...args))
          .to.be.revertedWithCustomError(escrow, "InvalidInput")
          .withArgs(field);
      }
      expect(await escrow.itemCount()).to.equal(1n);
    });

    it("tik savininkas gali sustabdyti skelbimą, o tada užsakyti nebegalima", async function () {
      const { escrow, owner, renter, stranger } = await loadFixture(listed);
      await expect(escrow.connect(stranger).setItemListed(ID, false))
        .to.be.revertedWithCustomError(escrow, "NotAuthorized");
      await escrow.connect(owner).setItemListed(ID, false);
      await expect(escrow.connect(renter).requestRental(ID, DAYS, { value: TOTAL }))
        .to.be.revertedWithCustomError(escrow, "ItemUnavailable");
    });
  });

  describe("Sėkminga eiga", function () {
    it("nuo užklausos iki lėšų atsiėmimo", async function () {
      const ctx = await loadFixture(listed);
      const { escrow, owner, renter } = ctx;

      expect(await escrow.quote(ID, DAYS)).to.equal(TOTAL);
      await expect(escrow.connect(renter).requestRental(ID, DAYS, { value: TOTAL }))
        .to.emit(escrow, "RentalRequested")
        .withArgs(ID, ID, renter.address, DAYS, RENT, DEPOSIT);
      expect(await stateOf(escrow)).to.equal(State.Requested);
      expect(await escrow.totalLocked()).to.equal(TOTAL);

      await expect(escrow.connect(owner).approveRequest(ID)).to.emit(escrow, "RentalApproved");
      expect(await stateOf(escrow)).to.equal(State.Approved);

      await expect(escrow.connect(renter).confirmPickup(ID)).to.emit(escrow, "PickupConfirmed");
      expect(await stateOf(escrow)).to.equal(State.Active);
      expect((await escrow.getRental(ID)).deadline).to.equal(
        BigInt(await time.latest()) + DAYS * DAY,
      );

      await expect(escrow.connect(renter).declareReturn(ID)).to.emit(escrow, "ReturnDeclared");
      expect(await stateOf(escrow)).to.equal(State.ReturnDeclared);

      await expect(escrow.connect(owner).confirmReturn(ID))
        .to.emit(escrow, "RentalCompleted")
        .withArgs(ID, RENT, DEPOSIT);
      expect(await stateOf(escrow)).to.equal(State.Completed);
      await expectPayout(ctx, RENT, DEPOSIT);

      await expect(escrow.connect(owner).withdraw()).to.changeEtherBalances(
        ethers, [escrow, owner], [-RENT, RENT],
      );
      await expect(escrow.connect(renter).withdraw()).to.changeEtherBalances(
        ethers, [escrow, renter], [-DEPOSIT, DEPOSIT],
      );
      await expectSolvent(escrow);
    });

    it("užbaigus nuomą, tą patį daiktą galima nuomoti vėl", async function () {
      const { escrow, owner, stranger } = await loadFixture(returned);
      await escrow.connect(owner).confirmReturn(ID);
      await escrow.connect(stranger).requestRental(ID, 1, { value: PRICE + DEPOSIT });
      expect((await escrow.getItem(ID)).activeRentalId).to.equal(2n);
    });

    it("savininkas gali patvirtinti grąžinimą, jei nuomininkas pamiršo jį pažymėti", async function () {
      const ctx = await loadFixture(active);
      await passDeadline(ctx.escrow, 5n * DAY);
      await ctx.escrow.connect(ctx.owner).confirmReturn(ID);
      await expectPayout(ctx, RENT, DEPOSIT);
    });
  });

  describe("Užklausos taisyklės", function () {
    it("reikalauja tikslios sumos", async function () {
      const { escrow, renter } = await loadFixture(listed);
      for (const value of [0n, TOTAL - 1n, TOTAL + 1n]) {
        await expect(escrow.connect(renter).requestRental(ID, DAYS, { value }))
          .to.be.revertedWithCustomError(escrow, "WrongPayment")
          .withArgs(TOTAL, value);
      }
      expect(await escrow.rentalCount()).to.equal(0n);
    });

    it("atmeta netinkamą trukmę ir neegzistuojantį daiktą", async function () {
      const { escrow, renter } = await loadFixture(listed);
      for (const days of [0, 15]) {
        await expect(escrow.connect(renter).requestRental(ID, days, { value: TOTAL }))
          .to.be.revertedWithCustomError(escrow, "InvalidInput");
      }
      await expect(escrow.connect(renter).requestRental(99, DAYS, { value: TOTAL }))
        .to.be.revertedWithCustomError(escrow, "ItemNotFound");
    });

    it("savininkas ir arbitras negali nuomotis to paties daikto", async function () {
      const { escrow, owner, arbiter } = await loadFixture(listed);
      for (const signer of [owner, arbiter]) {
        await expect(escrow.connect(signer).requestRental(ID, DAYS, { value: TOTAL }))
          .to.be.revertedWithCustomError(escrow, "NotAuthorized");
      }
    });

    it("užimto daikto antrą kartą užsakyti negalima", async function () {
      const { escrow, stranger } = await loadFixture(requested);
      await expect(escrow.connect(stranger).requestRental(ID, DAYS, { value: TOTAL }))
        .to.be.revertedWithCustomError(escrow, "ItemUnavailable");
    });
  });

  describe("Atšaukimas", function () {
    it("nuomininkas atšaukia nepatvirtintą užklausą ir atgauna viską", async function () {
      const ctx = await loadFixture(requested);
      await ctx.escrow.connect(ctx.renter).cancelRequest(ID);
      expect(await stateOf(ctx.escrow)).to.equal(State.Cancelled);
      await expectPayout(ctx, 0n, TOTAL);
    });

    it("savininkas atmeta užklausą, nuomininkas atgauna viską", async function () {
      const ctx = await loadFixture(requested);
      await ctx.escrow.connect(ctx.owner).rejectRequest(ID);
      await expectPayout(ctx, 0n, TOTAL);
    });

    it("po patvirtinimo atšaukti nebegalima", async function () {
      const { escrow, renter } = await loadFixture(approved);
      await expect(escrow.connect(renter).cancelRequest(ID))
        .to.be.revertedWithCustomError(escrow, "InvalidState")
        .withArgs(State.Approved);
    });

    it("laiku neperdavus daikto, visa suma grąžinama nuomininkui", async function () {
      const ctx = await loadFixture(approved);
      const { escrow, renter } = ctx;
      await expect(escrow.connect(renter).finalizeExpired(ID))
        .to.be.revertedWithCustomError(escrow, "DeadlineNotReached");
      await passDeadline(escrow);
      await expect(escrow.connect(renter).confirmPickup(ID))
        .to.be.revertedWithCustomError(escrow, "DeadlinePassed");
      await escrow.connect(renter).finalizeExpired(ID);
      expect(await stateOf(escrow)).to.equal(State.Cancelled);
      await expectPayout(ctx, 0n, TOTAL);
    });
  });

  describe("Vėlavimas", function () {
    it("skaičiuoja kiekvieną pradėtą dieną", async function () {
      const ctx = await loadFixture(active);
      const { escrow, owner, renter } = ctx;
      const dueAt = (await escrow.getRental(ID)).deadline;
      await time.setNextBlockTimestamp(dueAt + DAY + 1n);
      await escrow.connect(renter).declareReturn(ID);
      await escrow.connect(owner).confirmReturn(ID);
      await expectPayout(ctx, RENT + 2n * PRICE, DEPOSIT - 2n * PRICE);
    });

    it("grąžinus paskutinę termino sekundę mokesčio nėra", async function () {
      const { escrow, renter } = await loadFixture(active);
      await time.setNextBlockTimestamp((await escrow.getRental(ID)).deadline);
      await escrow.connect(renter).declareReturn(ID);
      expect((await escrow.getRental(ID)).lateFee).to.equal(0n);
    });

    it("mokestis neviršija užstato", async function () {
      const ctx = await loadFixture(active);
      await passDeadline(ctx.escrow, 100n * DAY);
      await ctx.escrow.connect(ctx.renter).declareReturn(ID);
      await ctx.escrow.connect(ctx.owner).confirmReturn(ID);
      await expectPayout(ctx, TOTAL, 0n);
    });

    it("negrąžinus daikto, savininkas gali pretenduoti į visą užstatą", async function () {
      const ctx = await loadFixture(active);
      const { escrow, owner } = ctx;
      await passDeadline(escrow);
      await expect(escrow.connect(owner).claimNotReturned(ID, "Negrąžinta"))
        .to.be.revertedWithCustomError(escrow, "DeadlineNotReached");
      await passDeadline(escrow, 2n * DAY);
      await escrow.connect(owner).claimNotReturned(ID, "Negrąžinta");
      await passDeadline(escrow);
      await escrow.connect(owner).finalizeExpired(ID);
      await expectPayout(ctx, TOTAL, 0n);
    });
  });

  describe("Pretenzijos ir ginčai", function () {
    it("nuomininkui sutikus, savininkas gauna prašomą dalį", async function () {
      const ctx = await loadFixture(claimed);
      await ctx.escrow.connect(ctx.renter).acceptClaim(ID);
      await expectPayout(ctx, RENT + CLAIM, DEPOSIT - CLAIM);
    });

    it("nuomininkui neatsakius, pretenzija patenkinama", async function () {
      const ctx = await loadFixture(claimed);
      await passDeadline(ctx.escrow);
      await expect(ctx.escrow.connect(ctx.renter).disputeClaim(ID, "Per vėlu"))
        .to.be.revertedWithCustomError(ctx.escrow, "DeadlinePassed");
      await ctx.escrow.connect(ctx.owner).finalizeExpired(ID);
      await expectPayout(ctx, RENT + CLAIM, DEPOSIT - CLAIM);
    });

    it("arbitras gali skirti dalį prašomos sumos", async function () {
      const ctx = await loadFixture(disputed);
      const award = CLAIM / 4n;
      await expect(ctx.escrow.connect(ctx.arbiter).resolveDispute(ID, award))
        .to.emit(ctx.escrow, "DisputeResolved")
        .withArgs(ID, ctx.arbiter.address, award);
      await expectPayout(ctx, RENT + award, DEPOSIT - award);
    });

    it("arbitras negali skirti daugiau, nei prašoma", async function () {
      const { escrow, arbiter } = await loadFixture(disputed);
      await expect(escrow.connect(arbiter).resolveDispute(ID, CLAIM + 1n))
        .to.be.revertedWithCustomError(escrow, "InvalidInput");
      expect(await stateOf(escrow)).to.equal(State.Disputed);
    });

    it("arbitrui nieko nesprendus, užstatas grąžinamas nuomininkui", async function () {
      const ctx = await loadFixture(disputed);
      await passDeadline(ctx.escrow);
      await expect(ctx.escrow.connect(ctx.arbiter).resolveDispute(ID, CLAIM))
        .to.be.revertedWithCustomError(ctx.escrow, "DeadlinePassed");
      await ctx.escrow.connect(ctx.renter).finalizeExpired(ID);
      await expectPayout(ctx, RENT, DEPOSIT);
    });

    it("pretenzija negali viršyti užstato, būti nulinė, be priežasties ar pavėluota", async function () {
      const { escrow, owner } = await loadFixture(returned);
      const asOwner = escrow.connect(owner);
      for (const [amount, reason] of [[0n, "X"], [DEPOSIT + 1n, "X"], [CLAIM, ""], [CLAIM, "x".repeat(501)]]) {
        await expect(asOwner.openClaim(ID, amount, reason))
          .to.be.revertedWithCustomError(escrow, "InvalidInput");
      }
      await passDeadline(escrow);
      await expect(asOwner.openClaim(ID, CLAIM, "Pavėluota"))
        .to.be.revertedWithCustomError(escrow, "DeadlinePassed");
    });

    it("pretenzija kartu su mokesčiu už vėlavimą neviršija užstato", async function () {
      const ctx = await loadFixture(active);
      const { escrow, owner, renter } = ctx;
      await passDeadline(escrow);
      await escrow.connect(renter).declareReturn(ID);
      await expect(escrow.connect(owner).openClaim(ID, DEPOSIT - PRICE + 1n, "Sugadinta"))
        .to.be.revertedWithCustomError(escrow, "InvalidInput");
      await escrow.connect(owner).openClaim(ID, DEPOSIT - PRICE, "Sugadinta");
      await escrow.connect(renter).acceptClaim(ID);
      await expectPayout(ctx, TOTAL, 0n);
    });

    it("savininkui nereaguojant, nuomininkas pats užbaigia nuomą", async function () {
      const ctx = await loadFixture(returned);
      await passDeadline(ctx.escrow);
      await ctx.escrow.connect(ctx.renter).finalizeExpired(ID);
      await expectPayout(ctx, RENT, DEPOSIT);
    });
  });

  describe("Teisės ir veiksmų tvarka", function () {
    const permissions = [
      [requested, "cancelRequest", [], ["renter"]],
      [requested, "rejectRequest", [], ["owner"]],
      [requested, "approveRequest", [], ["owner"]],
      [approved, "confirmPickup", [], ["renter"]],
      [active, "declareReturn", [], ["renter"]],
      [returned, "confirmReturn", [], ["owner"]],
      [returned, "openClaim", [CLAIM, "X"], ["owner"]],
      [active, "claimNotReturned", ["X"], ["owner"]],
      [claimed, "acceptClaim", [], ["renter"]],
      [claimed, "disputeClaim", ["X"], ["renter"]],
      [disputed, "resolveDispute", [0n], ["arbiter"]],
      [disputed, "finalizeExpired", [], ["owner", "renter"]],
    ];
    for (const [fixture, fn, args, allowed] of permissions) {
      it(`${fn}: leidžiama tik ${allowed.join(" / ")}`, async function () {
        const ctx = await loadFixture(fixture);
        const before = await ctx.escrow.getRental(ID);
        for (const role of ["owner", "renter", "arbiter", "stranger"]) {
          if (allowed.includes(role)) continue;
          await expect(ctx.escrow.connect(ctx[role])[fn](ID, ...args))
            .to.be.revertedWithCustomError(ctx.escrow, "NotAuthorized")
            .withArgs(ctx[role].address);
        }
        expect(await ctx.escrow.getRental(ID)).to.deep.equal(before);
      });
    }

    it("užbaigtoje nuomoje joks veiksmas nebegalimas", async function () {
      const ctx = await loadFixture(returned);
      await ctx.escrow.connect(ctx.owner).confirmReturn(ID);
      for (const [, fn, args, [role]] of permissions) {
        await expect(ctx.escrow.connect(ctx[role])[fn](ID, ...args))
          .to.be.revertedWithCustomError(ctx.escrow, "InvalidState")
          .withArgs(State.Completed);
      }
      await expectPayout(ctx, RENT, DEPOSIT);
    });

    it("etapų praleisti negalima", async function () {
      const { escrow, owner, renter } = await loadFixture(requested);
      for (const tx of [
        () => escrow.connect(renter).confirmPickup(ID),
        () => escrow.connect(renter).declareReturn(ID),
        () => escrow.connect(owner).confirmReturn(ID),
        () => escrow.connect(owner).openClaim(ID, CLAIM, "X"),
      ]) {
        await expect(tx()).to.be.revertedWithCustomError(escrow, "InvalidState");
      }
    });

    it("neegzistuojanti nuoma atmetama", async function () {
      const { escrow, owner } = await loadFixture(listed);
      await expect(escrow.connect(owner).approveRequest(5))
        .to.be.revertedWithCustomError(escrow, "RentalNotFound");
    });
  });

  describe("Lėšų apskaita", function () {
    it("tų pačių lėšų negalima atsiimti du kartus, o svetimų – išvis", async function () {
      const { escrow, owner, stranger } = await loadFixture(returned);
      await escrow.connect(owner).confirmReturn(ID);
      await escrow.connect(owner).withdraw();
      for (const signer of [owner, stranger]) {
        await expect(escrow.connect(signer).withdraw())
          .to.be.revertedWithCustomError(escrow, "NothingToWithdraw");
      }
      expect(await escrow.totalPending()).to.equal(DEPOSIT);
      await expectSolvent(escrow);
    });

    it("dviejų daiktų nuomų lėšos nesusimaišo", async function () {
      const { escrow, owner, renter, arbiter, stranger } = await loadFixture(requested);
      await escrow.connect(owner).listItem("Dronas", PRICE, DEPOSIT, 5, arbiter.address);
      await escrow.connect(stranger).requestRental(2, 1, { value: PRICE + DEPOSIT });
      await escrow.connect(renter).cancelRequest(1);
      expect(await escrow.totalLocked()).to.equal(PRICE + DEPOSIT);
      expect(await escrow.pendingWithdrawals(renter.address)).to.equal(TOTAL);
      await expectSolvent(escrow);
    });

    it("tiesiogiai atsiųstas ETH atmetamas", async function () {
      const { escrow, renter } = await loadFixture(listed);
      await expect(renter.sendTransaction({ to: await escrow.getAddress(), value: 1n }))
        .to.revert(ethers);
    });
  });

  describe("Kenkėjiškas gavėjas", function () {
    async function attacked() {
      const ctx = await requested();
      const attacker = await ethers.deployContract("ReentrantRenter", [await ctx.escrow.getAddress()]);
      await ctx.escrow.connect(ctx.owner).listItem("Dronas", PRICE, DEPOSIT, 5, ctx.arbiter.address);
      await attacker.requestAndCancel(2, 1, { value: PRICE + DEPOSIT });
      return { ...ctx, attacker };
    }

    it("pakartotinis įėjimas per withdraw svetimų lėšų nepaima", async function () {
      const { escrow, attacker } = await loadFixture(attacked);
      await attacker.withdraw();
      expect(await attacker.attempts()).to.equal(1n);
      expect(await attacker.reentrySucceeded()).to.equal(false);
      expect(await ethers.provider.getBalance(await attacker.getAddress())).to.equal(PRICE + DEPOSIT);
      expect(await escrow.totalLocked()).to.equal(TOTAL);
      await expectSolvent(escrow);
    });

    it("gavėjui nepriėmus ETH, jo likutis išlieka, o kiti atsiima savo", async function () {
      const { escrow, renter, attacker } = await loadFixture(attacked);
      await attacker.setAcceptsEther(false);
      await expect(attacker.withdraw()).to.be.revertedWithCustomError(escrow, "TransferFailed");
      expect(await escrow.pendingWithdrawals(await attacker.getAddress())).to.equal(PRICE + DEPOSIT);
      await escrow.connect(renter).cancelRequest(1);
      await escrow.connect(renter).withdraw();
      await expectSolvent(escrow);
    });
  });

  describe("DApp rodomi veiksmai sutampa su sutarties taisyklėmis", function () {
    const fixtures = { requested, approved, active, returned, claimed, disputed };
    const extraArgs = {
      openClaim: [CLAIM, "X"],
      claimNotReturned: ["X"],
      disputeClaim: ["X"],
      resolveDispute: [0n],
    };

    async function expectSameRules(ctx) {
      const rental = { ...(await ctx.escrow.getRental(ID)).toObject() };
      rental.state = Number(rental.state);
      const item = (await ctx.escrow.getItem(ID)).toObject();
      const { timestamp } = await ethers.provider.send("eth_getBlockByNumber", ["pending", false]);
      const now = BigInt(timestamp);
      for (const role of ["owner", "renter", "arbiter", "stranger"]) {
        const shown = availableActions(item, rental, ctx[role].address, now).map(({ name }) => name);
        for (const { name } of ACTIONS) {
          const accepted = await ctx.escrow
            .connect(ctx[role])[name].staticCall(ID, ...(extraArgs[name] ?? []))
            .then(() => true, () => false);
          expect(shown.includes(name), `${role}: ${name}`).to.equal(accepted);
        }
      }
    }

    for (const [name, fixture] of Object.entries(fixtures)) {
      it(`būsena „${name}“: iki termino, po jo ir gerokai vėliau`, async function () {
        const ctx = await loadFixture(fixture);
        await expectSameRules(ctx);
        if (name === "requested") return;
        await passDeadline(ctx.escrow);
        await expectSameRules(ctx);
        await time.increase(3n * DAY);
        await expectSameRules(ctx);
      });
    }

    it("užbaigta ir atšaukta nuoma veiksmų nebeturi", async function () {
      const completed = await loadFixture(returned);
      await completed.escrow.connect(completed.owner).confirmReturn(ID);
      await expectSameRules(completed);
      const cancelled = await loadFixture(requested);
      await cancelled.escrow.connect(cancelled.renter).cancelRequest(ID);
      await expectSameRules(cancelled);
    });

    it("mygtukas „Nuomotis“ rodomas tik tam, kas gali nuomotis", async function () {
      for (const fixture of [listed, requested]) {
        const ctx = await loadFixture(fixture);
        const item = (await ctx.escrow.getItem(ID)).toObject();
        for (const role of ["owner", "renter", "arbiter", "stranger"]) {
          const accepted = await ctx.escrow
            .connect(ctx[role]).requestRental.staticCall(ID, DAYS, { value: TOTAL })
            .then(() => true, () => false);
          expect(canRequest(item, ctx[role].address), role).to.equal(accepted);
        }
      }
    });
  });
});
