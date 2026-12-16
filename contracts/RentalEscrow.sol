// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title Įrangos nuoma su užstatu
/// @notice Sutartis saugo nuomos mokestį ir užstatą, kol nuoma užbaigiama,
///         atšaukiama arba išsprendžiamas ginčas dėl žalos.
/// @dev Lėšos dalyviams ne siunčiamos, o įrašomos į `pendingWithdrawals`;
///      kiekvienas savo dalį pasiima pats, kviesdamas `withdraw`.
contract RentalEscrow {
    // ---------------------------------------------------------------- Tipai

    enum RentalState {
        None, //           0: tokios nuomos nėra
        Requested, //      1: nuomininkas sumokėjo, laukiama savininko sprendimo
        Approved, //       2: savininkas patvirtino, laukiama daikto perdavimo
        Active, //         3: nuomininkas patvirtino, kad daiktą gavo
        ReturnDeclared, // 4: nuomininkas pažymėjo, kad daiktą grąžino
        ClaimOpened, //    5: savininkas pareiškė pretenziją į užstatą
        Disputed, //       6: nuomininkas pretenziją užginčijo, sprendžia arbitras
        Completed, //      7: galutinė: lėšos paskirstytos
        Cancelled //       8: galutinė: visa suma grąžinta nuomininkui
    }

    struct Item {
        address owner;
        address arbiter;
        bool listed;
        uint16 maxDays;
        uint256 pricePerDay;
        uint256 deposit;
        uint256 activeRentalId; // 0, kai daiktas laisvas
        string title;
    }

    struct Rental {
        uint256 itemId;
        address renter;
        RentalState state;
        uint16 rentalDays;
        uint64 deadline; // dabartinio etapo terminas; 0, kai etapas termino neturi
        uint256 rent;
        uint256 deposit;
        uint256 lateFee; // užstato dalis už vėlavimą
        uint256 claimAmount; // savininko prašoma papildoma užstato dalis
    }

    // ------------------------------------------------------------ Konstantos

    uint64 public constant HANDOVER_PERIOD = 2 days;
    uint64 public constant RETURN_GRACE_PERIOD = 2 days;
    uint64 public constant INSPECTION_PERIOD = 2 days;
    uint64 public constant RESPONSE_PERIOD = 3 days;
    uint64 public constant ARBITRATION_PERIOD = 7 days;

    uint16 public constant MAX_RENTAL_DAYS = 365;
    uint256 public constant MAX_TITLE_LENGTH = 100; // baitais
    uint256 public constant MAX_NOTE_LENGTH = 500; // baitais

    // --------------------------------------------------------------- Duomenys

    uint256 public itemCount;
    uint256 public rentalCount;

    mapping(uint256 itemId => Item) private _items;
    mapping(uint256 rentalId => Rental) private _rentals;

    /// @notice Suma, kurią adresas gali atsiimti su `withdraw`.
    mapping(address account => uint256) public pendingWithdrawals;

    /// @notice Nebaigtose nuomose užrakinta suma.
    uint256 public totalLocked;
    /// @notice Dalyviams jau priskirta, bet dar neatsiimta suma.
    uint256 public totalPending;

    // ---------------------------------------------------------------- Įvykiai

    event ItemListed(
        uint256 indexed itemId,
        address indexed owner,
        address indexed arbiter,
        string title,
        uint256 pricePerDay,
        uint256 deposit,
        uint16 maxDays
    );
    event ItemListingChanged(uint256 indexed itemId, bool listed);

    event RentalRequested(
        uint256 indexed rentalId,
        uint256 indexed itemId,
        address indexed renter,
        uint16 rentalDays,
        uint256 rent,
        uint256 deposit
    );
    event RentalApproved(uint256 indexed rentalId, uint64 handoverDeadline);
    event PickupConfirmed(uint256 indexed rentalId, uint64 dueAt);
    event ReturnDeclared(uint256 indexed rentalId, uint256 lateFee, uint64 inspectionDeadline);
    event ClaimOpened(uint256 indexed rentalId, uint256 amount, string reason, uint64 responseDeadline);
    event ClaimDisputed(uint256 indexed rentalId, string response, uint64 arbitrationDeadline);
    event DisputeResolved(uint256 indexed rentalId, address indexed arbiter, uint256 awardedToOwner);
    event RentalCompleted(uint256 indexed rentalId, uint256 ownerAmount, uint256 renterAmount);
    event RentalCancelled(uint256 indexed rentalId, address indexed by, uint256 refund);
    event Withdrawn(address indexed account, uint256 amount);

    // ---------------------------------------------------------------- Klaidos

    error ItemNotFound(uint256 itemId);
    error RentalNotFound(uint256 rentalId);
    error NotAuthorized(address caller);
    error InvalidState(RentalState current);
    error InvalidInput(string field);
    error ItemUnavailable(uint256 itemId);
    error WrongPayment(uint256 expected, uint256 received);
    error DeadlinePassed(uint64 deadline);
    error DeadlineNotReached(uint64 deadline);
    error NothingToWithdraw();
    error TransferFailed();

    // --------------------------------------------------------------- Daiktai

    /// @notice Paskelbia daiktą. Kvietėjas tampa jo savininku.
    /// @dev Paskelbtos sąlygos nekeičiamos, kad nuomininkas mokėtų tiksliai
    ///      už tai, ką matė. Norint kitų sąlygų, daiktas skelbiamas iš naujo.
    function listItem(
        string calldata title,
        uint256 pricePerDay,
        uint256 deposit,
        uint16 maxDays,
        address arbiter
    ) external returns (uint256 itemId) {
        uint256 titleLength = bytes(title).length;
        if (titleLength == 0 || titleLength > MAX_TITLE_LENGTH) revert InvalidInput("title");
        if (pricePerDay == 0) revert InvalidInput("pricePerDay");
        if (deposit == 0) revert InvalidInput("deposit");
        if (maxDays == 0 || maxDays > MAX_RENTAL_DAYS) revert InvalidInput("maxDays");
        if (arbiter == address(0) || arbiter == msg.sender) revert InvalidInput("arbiter");

        itemId = ++itemCount;
        _items[itemId] = Item({
            owner: msg.sender,
            arbiter: arbiter,
            listed: true,
            maxDays: maxDays,
            pricePerDay: pricePerDay,
            deposit: deposit,
            activeRentalId: 0,
            title: title
        });

        emit ItemListed(itemId, msg.sender, arbiter, title, pricePerDay, deposit, maxDays);
    }

    /// @notice Savininkas įjungia arba išjungia naujų užklausų priėmimą.
    ///         Jau pradėtai nuomai tai įtakos neturi.
    function setItemListed(uint256 itemId, bool listed) external {
        Item storage item = _existingItem(itemId);
        if (msg.sender != item.owner) revert NotAuthorized(msg.sender);
        if (item.listed == listed) revert InvalidInput("listed");

        item.listed = listed;
        emit ItemListingChanged(itemId, listed);
    }

    // ------------------------------------------------- Pagrindinė nuomos eiga

    /// @notice Nuomininkas pateikia užklausą ir sumoka tiksliai nuomą + užstatą.
    function requestRental(uint256 itemId, uint16 rentalDays)
        external
        payable
        returns (uint256 rentalId)
    {
        Item storage item = _existingItem(itemId);
        if (msg.sender == item.owner || msg.sender == item.arbiter) revert NotAuthorized(msg.sender);
        if (!item.listed || item.activeRentalId != 0) revert ItemUnavailable(itemId);
        if (rentalDays == 0 || rentalDays > item.maxDays) revert InvalidInput("rentalDays");

        uint256 rent = item.pricePerDay * rentalDays;
        uint256 deposit = item.deposit;
        if (msg.value != rent + deposit) revert WrongPayment(rent + deposit, msg.value);

        rentalId = ++rentalCount;
        _rentals[rentalId] = Rental({
            itemId: itemId,
            renter: msg.sender,
            state: RentalState.Requested,
            rentalDays: rentalDays,
            deadline: 0,
            rent: rent,
            deposit: deposit,
            lateFee: 0,
            claimAmount: 0
        });
        item.activeRentalId = rentalId;
        totalLocked += msg.value;

        emit RentalRequested(rentalId, itemId, msg.sender, rentalDays, rent, deposit);
    }

    /// @notice Nuomininkas atšaukia užklausą, kol savininkas jos nepatvirtino.
    function cancelRequest(uint256 rentalId) external {
        Rental storage rental = _existingRental(rentalId);
        _onlyRenter(rental);
        _inState(rental, RentalState.Requested);
        _cancel(rentalId, rental);
    }

    /// @notice Savininkas atmeta užklausą.
    function rejectRequest(uint256 rentalId) external {
        Rental storage rental = _existingRental(rentalId);
        _onlyOwner(rental);
        _inState(rental, RentalState.Requested);
        _cancel(rentalId, rental);
    }

    /// @notice Savininkas patvirtina užklausą ir įsipareigoja perduoti daiktą.
    function approveRequest(uint256 rentalId) external {
        Rental storage rental = _existingRental(rentalId);
        _onlyOwner(rental);
        _inState(rental, RentalState.Requested);

        rental.state = RentalState.Approved;
        rental.deadline = _deadlineIn(HANDOVER_PERIOD);
        emit RentalApproved(rentalId, rental.deadline);
    }

    /// @notice Nuomininkas patvirtina, kad daiktą gavo. Nuo čia skaičiuojamas nuomos laikas.
    function confirmPickup(uint256 rentalId) external {
        Rental storage rental = _existingRental(rentalId);
        _onlyRenter(rental);
        _inState(rental, RentalState.Approved);
        _beforeDeadline(rental);

        rental.state = RentalState.Active;
        rental.deadline = _deadlineIn(uint64(rental.rentalDays) * 1 days);
        emit PickupConfirmed(rentalId, rental.deadline);
    }

    /// @notice Nuomininkas pažymi, kad daiktą grąžino. Čia užfiksuojamas
    ///         mokestis už vėlavimą, tad savininkas delsdamas jo nepadidins.
    function declareReturn(uint256 rentalId) external {
        Rental storage rental = _existingRental(rentalId);
        _onlyRenter(rental);
        _inState(rental, RentalState.Active);

        rental.lateFee = _lateFee(rental);
        rental.state = RentalState.ReturnDeclared;
        rental.deadline = _deadlineIn(INSPECTION_PERIOD);
        emit ReturnDeclared(rentalId, rental.lateFee, rental.deadline);
    }

    /// @notice Savininkas patvirtina, kad daiktą atgavo tvarkingą, ir užbaigia nuomą.
    /// @dev Leidžiama ir iš `Active`, jei nuomininkas pamiršo pažymėti grąžinimą.
    ///      Tada mokestis už vėlavimą netaikomas, nes jo laiką pasirinktų savininkas.
    function confirmReturn(uint256 rentalId) external {
        Rental storage rental = _existingRental(rentalId);
        _onlyOwner(rental);
        if (rental.state != RentalState.Active && rental.state != RentalState.ReturnDeclared) {
            revert InvalidState(rental.state);
        }
        _complete(rentalId, rental, rental.lateFee);
    }

    // --------------------------------------------------- Pretenzijos ir ginčai

    /// @notice Savininkas per apžiūros laiką pareiškia pretenziją dėl žalos.
    /// @param amount Prašoma užstato dalis, neįskaitant mokesčio už vėlavimą.
    function openClaim(uint256 rentalId, uint256 amount, string calldata reason) external {
        Rental storage rental = _existingRental(rentalId);
        _onlyOwner(rental);
        _inState(rental, RentalState.ReturnDeclared);
        _beforeDeadline(rental);
        if (amount == 0 || amount > rental.deposit - rental.lateFee) revert InvalidInput("amount");

        _openClaim(rentalId, rental, amount, reason);
    }

    /// @notice Savininkas pareiškia pretenziją į visą užstatą, kai daiktas
    ///         negrąžintas praėjus nuomos terminui ir papildomoms dienoms.
    function claimNotReturned(uint256 rentalId, string calldata reason) external {
        Rental storage rental = _existingRental(rentalId);
        _onlyOwner(rental);
        _inState(rental, RentalState.Active);
        uint64 graceEnd = rental.deadline + RETURN_GRACE_PERIOD;
        if (block.timestamp <= graceEnd) revert DeadlineNotReached(graceEnd);

        _openClaim(rentalId, rental, rental.deposit, reason);
    }

    /// @notice Nuomininkas sutinka su pretenzija.
    function acceptClaim(uint256 rentalId) external {
        Rental storage rental = _existingRental(rentalId);
        _onlyRenter(rental);
        _inState(rental, RentalState.ClaimOpened);
        _complete(rentalId, rental, rental.lateFee + rental.claimAmount);
    }

    /// @notice Nuomininkas ginčija pretenziją; sprendimą priims arbitras.
    function disputeClaim(uint256 rentalId, string calldata response) external {
        Rental storage rental = _existingRental(rentalId);
        _onlyRenter(rental);
        _inState(rental, RentalState.ClaimOpened);
        _beforeDeadline(rental);
        _checkNote(response, "response");

        rental.state = RentalState.Disputed;
        rental.deadline = _deadlineIn(ARBITRATION_PERIOD);
        emit ClaimDisputed(rentalId, response, rental.deadline);
    }

    /// @notice Arbitras nustato, kiek iš prašomos sumos atitenka savininkui.
    function resolveDispute(uint256 rentalId, uint256 awardedToOwner) external {
        Rental storage rental = _existingRental(rentalId);
        if (msg.sender != _items[rental.itemId].arbiter) revert NotAuthorized(msg.sender);
        _inState(rental, RentalState.Disputed);
        _beforeDeadline(rental);
        if (awardedToOwner > rental.claimAmount) revert InvalidInput("awardedToOwner");

        emit DisputeResolved(rentalId, msg.sender, awardedToOwner);
        _complete(rentalId, rental, rental.lateFee + awardedToOwner);
    }

    /// @notice Pasibaigus etapo terminui, savininkas arba nuomininkas užbaigia
    ///         procesą, jei kita šalis arba arbitras nieko nedarė.
    /// @dev Approved       -> daiktas neperduotas: visa suma nuomininkui;
    ///      ReturnDeclared -> pretenzijos nėra: įprastas užbaigimas;
    ///      ClaimOpened    -> nuomininkas neatsakė: pretenzija patenkinama;
    ///      Disputed       -> arbitras nesprendė: pretenzija laikoma neįrodyta.
    function finalizeExpired(uint256 rentalId) external {
        Rental storage rental = _existingRental(rentalId);
        if (msg.sender != rental.renter && msg.sender != _items[rental.itemId].owner) {
            revert NotAuthorized(msg.sender);
        }

        RentalState state = rental.state;
        if (
            state != RentalState.Approved && state != RentalState.ReturnDeclared
                && state != RentalState.ClaimOpened && state != RentalState.Disputed
        ) revert InvalidState(state);
        if (block.timestamp <= rental.deadline) revert DeadlineNotReached(rental.deadline);

        if (state == RentalState.Approved) {
            _cancel(rentalId, rental);
        } else if (state == RentalState.ClaimOpened) {
            _complete(rentalId, rental, rental.lateFee + rental.claimAmount);
        } else {
            _complete(rentalId, rental, rental.lateFee);
        }
    }

    // ------------------------------------------------------------------ Lėšos

    /// @notice Išmoka kvietėjui visą jam priskirtą sumą.
    /// @dev Likutis nunulinamas prieš pervedimą, todėl pakartotinis įėjimas
    ///      (reentrancy) antrą kartą nieko negaus.
    function withdraw() external {
        uint256 amount = pendingWithdrawals[msg.sender];
        if (amount == 0) revert NothingToWithdraw();

        pendingWithdrawals[msg.sender] = 0;
        totalPending -= amount;
        emit Withdrawn(msg.sender, amount);

        (bool success,) = msg.sender.call{value: amount}("");
        if (!success) revert TransferFailed();
    }

    // -------------------------------------------------------------- Skaitymas

    function getItem(uint256 itemId) external view returns (Item memory) {
        return _existingItem(itemId);
    }

    function getRental(uint256 rentalId) external view returns (Rental memory) {
        return _existingRental(rentalId);
    }

    /// @notice Kiek wei reikia siųsti su `requestRental`.
    function quote(uint256 itemId, uint16 rentalDays) external view returns (uint256) {
        Item storage item = _existingItem(itemId);
        if (rentalDays == 0 || rentalDays > item.maxDays) revert InvalidInput("rentalDays");
        return item.pricePerDay * rentalDays + item.deposit;
    }

    // ------------------------------------------------------ Vidinės funkcijos

    function _existingItem(uint256 itemId) private view returns (Item storage item) {
        item = _items[itemId];
        if (item.owner == address(0)) revert ItemNotFound(itemId);
    }

    function _existingRental(uint256 rentalId) private view returns (Rental storage rental) {
        rental = _rentals[rentalId];
        if (rental.state == RentalState.None) revert RentalNotFound(rentalId);
    }

    function _onlyOwner(Rental storage rental) private view {
        if (msg.sender != _items[rental.itemId].owner) revert NotAuthorized(msg.sender);
    }

    function _onlyRenter(Rental storage rental) private view {
        if (msg.sender != rental.renter) revert NotAuthorized(msg.sender);
    }

    function _inState(Rental storage rental, RentalState expected) private view {
        if (rental.state != expected) revert InvalidState(rental.state);
    }

    function _beforeDeadline(Rental storage rental) private view {
        if (block.timestamp > rental.deadline) revert DeadlinePassed(rental.deadline);
    }

    function _checkNote(string calldata note, string memory field) private pure {
        uint256 length = bytes(note).length;
        if (length == 0 || length > MAX_NOTE_LENGTH) revert InvalidInput(field);
    }

    function _deadlineIn(uint64 period) private view returns (uint64) {
        return uint64(block.timestamp) + period;
    }

    /// @dev Kiekviena pradėta vėlavimo diena kainuoja dienos nuomos kainą,
    ///      bet iš viso ne daugiau nei užstatas.
    function _lateFee(Rental storage rental) private view returns (uint256) {
        if (block.timestamp <= rental.deadline) return 0;
        uint256 lateDays = (block.timestamp - rental.deadline + 1 days - 1) / 1 days;
        uint256 fee = lateDays * _items[rental.itemId].pricePerDay;
        return fee > rental.deposit ? rental.deposit : fee;
    }

    function _openClaim(
        uint256 rentalId,
        Rental storage rental,
        uint256 amount,
        string calldata reason
    ) private {
        _checkNote(reason, "reason");
        rental.claimAmount = amount;
        rental.state = RentalState.ClaimOpened;
        rental.deadline = _deadlineIn(RESPONSE_PERIOD);
        emit ClaimOpened(rentalId, amount, reason, rental.deadline);
    }

    /// @dev Nuomos mokestis visada tenka savininkui, dalijamas tik užstatas.
    function _complete(uint256 rentalId, Rental storage rental, uint256 depositToOwner) private {
        uint256 ownerAmount = rental.rent + depositToOwner;
        uint256 renterAmount = rental.deposit - depositToOwner;

        _close(rental, RentalState.Completed);
        _credit(_items[rental.itemId].owner, ownerAmount);
        _credit(rental.renter, renterAmount);
        emit RentalCompleted(rentalId, ownerAmount, renterAmount);
    }

    function _cancel(uint256 rentalId, Rental storage rental) private {
        uint256 refund = rental.rent + rental.deposit;

        _close(rental, RentalState.Cancelled);
        _credit(rental.renter, refund);
        emit RentalCancelled(rentalId, msg.sender, refund);
    }

    function _close(Rental storage rental, RentalState finalState) private {
        rental.state = finalState;
        rental.deadline = 0;
        _items[rental.itemId].activeRentalId = 0;
        totalLocked -= rental.rent + rental.deposit;
    }

    function _credit(address account, uint256 amount) private {
        pendingWithdrawals[account] += amount;
        totalPending += amount;
    }
}
