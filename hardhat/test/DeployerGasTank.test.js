import { expect } from "chai";
import hre from "hardhat";
import { impersonateAccount, setBalance } from "@nomicfoundation/hardhat-network-helpers";
const { ethers } = hre;

const ZERO_BYTES32 = "0x" + "00".repeat(32);

function paymasterData(paymaster, project) {
  return ethers.solidityPacked(
    ["address", "uint128", "uint128", "address"],
    [paymaster, 0, 80000, project],
  );
}

function userOp(sender, callData, paymasterAndData) {
  return {
    sender,
    nonce: 0,
    initCode: "0x",
    callData,
    accountGasLimits: ZERO_BYTES32,
    preVerificationGas: 0,
    gasFees: ZERO_BYTES32,
    paymasterAndData,
    signature: "0x",
  };
}

describe("DeployerGasTank", function () {
  let deployer, creator, wallet, attacker, project, settlementToken, entryPoint, gasTank, paymaster, mockMarket, sponsoredAccount;
  let accountInterface, coinbaseInterface, kernelInterface, marketInterface, erc20Interface, erc1155Interface;

  beforeEach(async function () {
    [deployer, creator, wallet, attacker] = await ethers.getSigners();

    const MockEntryPoint = await ethers.getContractFactory("MockEntryPoint");
    entryPoint = await MockEntryPoint.deploy();

    const MockPrimaryMarket = await ethers.getContractFactory("MockPrimaryMarket");
    mockMarket = await MockPrimaryMarket.deploy();
    project = await MockPrimaryMarket.deploy();
    settlementToken = await ethers.deployContract("MockWETH");

    const DeployerGasTank = await ethers.getContractFactory("DeployerGasTank");
    gasTank = await DeployerGasTank.deploy(
      settlementToken.target,
      ethers.parseEther("0.01"),
      3600,
      0,
    );
    const DeployerGasTankPaymaster = await ethers.getContractFactory("DeployerGasTankPaymaster");
    paymaster = await DeployerGasTankPaymaster.deploy(await entryPoint.getAddress(), await gasTank.getAddress());
    await gasTank.addPaymasterFace(await paymaster.getAddress());
    const stub = await (await ethers.getContractFactory("SponsoredAccountStub")).deploy();
    sponsoredAccount = await stub.getAddress();
    await settlementToken.mint(sponsoredAccount, 100);
    await impersonateAccount(sponsoredAccount);
    await setBalance(sponsoredAccount, ethers.parseEther("1"));
    const payer = await ethers.getSigner(sponsoredAccount);
    for (const market of [project, mockMarket]) {
      await market.setPaymentToken(settlementToken.target);
      await settlementToken.connect(payer).approve(market.target, 100);
    }
    await gasTank.setAllowedAccountCodehash(ethers.keccak256(await ethers.provider.getCode(sponsoredAccount)), true);

    accountInterface = new ethers.Interface([
      "function execute(address dest,uint256 value,bytes func)",
      "function executeBatch(address[] dest,uint256[] value,bytes[] func)",
    ]);
    // Kernel v3 (ERC-7579) routes every execution through execute(bytes32 mode, bytes executionCalldata).
    coinbaseInterface = new ethers.Interface([
      "function executeBatch((address dest,uint256 value,bytes data)[] calls)",
    ]);
    kernelInterface = new ethers.Interface([
      "function execute(bytes32 mode, bytes executionCalldata)",
    ]);
    marketInterface = new ethers.Interface([
      "function buyERC1155(address buyer,address erc1155Addr,uint256[] ids,uint256[] counts,bytes data)",
      "function refundERC1155(address holder,address erc1155Addr,uint256[] ids,uint256[] counts,bytes data)",
    ]);
    erc20Interface = new ethers.Interface(["function approve(address spender,uint256 amount)"]);
    erc1155Interface = new ethers.Interface(["function setApprovalForAll(address operator,bool approved)"]);
  });

  async function fundAndEnroll(amount = ethers.parseEther("0.02")) {
    await gasTank.connect(creator).enroll(project.target);
    await gasTank.connect(deployer).fundTank(creator.address, { value: amount });
  }

  // ERC-7579 single execution: mode 0x00 (single call type) + packed target(20)||value(32)||callData.
  function kernelV3Single(target, value, callData) {
    const executionCalldata = ethers.concat([
      ethers.getAddress(target),
      ethers.zeroPadValue(ethers.toBeHex(value), 32),
      callData,
    ]);
    return kernelInterface.encodeFunctionData("execute", [ethers.ZeroHash, executionCalldata]);
  }

  // ERC-7579 batch execution: mode with CallType byte 0x01 + abi.encode(Execution[]).
  function kernelV3Batch(executions) {
    const mode = "0x0100000000000000000000000000000000000000000000000000000000000000";
    const executionCalldata = ethers.AbiCoder.defaultAbiCoder().encode(
      ["tuple(address target,uint256 value,bytes callData)[]"],
      [executions.map((e) => [e.target, e.value, e.callData])],
    );
    return kernelInterface.encodeFunctionData("execute", [mode, executionCalldata]);
  }

  function buyExecuteCall() {
    const buyCall = marketInterface.encodeFunctionData("buyERC1155", [
      wallet.address,
      attacker.address,
      [1],
      [2],
      "0x",
    ]);
    return accountInterface.encodeFunctionData("execute", [project.target, 0, buyCall]);
  }

  it("funds a creator tank and tops the paymaster face up to the deposit floor", async function () {
    const amount = ethers.parseEther("0.005");
    const floor = await gasTank.faceDepositFloor();

    await expect(gasTank.connect(attacker).fundTank(creator.address, { value: amount }))
      .to.emit(gasTank, "TankFunded")
      .withArgs(attacker.address, creator.address, amount);

    expect(await gasTank.tankBalance(creator.address)).to.equal(amount);
    expect(await entryPoint.balanceOf(await paymaster.getAddress())).to.equal(floor);
    expect(await ethers.provider.getBalance(await gasTank.getAddress())).to.equal(amount - floor);
  });

  it("lets a creator self-enroll a project once", async function () {
    const projectAddress = wallet.address;
    await expect(gasTank.connect(creator).enroll(projectAddress))
      .to.emit(gasTank, "ProjectEnrolled")
      .withArgs(creator.address, projectAddress);

    expect(await gasTank.deployerOf(projectAddress)).to.equal(creator.address);
    await expect(gasTank.connect(attacker).enroll(projectAddress))
      .to.be.revertedWithCustomError(gasTank, "ProjectAlreadyEnrolled")
      .withArgs(creator.address);
  });

  it("lets the project owner replace a squatted enrollment", async function () {
    const owned = await ethers.deployContract("PaymentTokenRegistry", [creator.address]);
    await gasTank.connect(attacker).enroll(owned.target);
    expect(await gasTank.deployerOf(owned.target)).to.equal(attacker.address);

    await expect(gasTank.connect(wallet).enroll(owned.target))
      .to.be.revertedWithCustomError(gasTank, "ProjectAlreadyEnrolled")
      .withArgs(attacker.address);
    await expect(gasTank.connect(creator).enroll(owned.target))
      .to.emit(gasTank, "ProjectEnrolled")
      .withArgs(creator.address, owned.target);
    expect(await gasTank.deployerOf(owned.target)).to.equal(creator.address);
  });

  it("lets an authorized factory overwrite a predicted-address squat", async function () {
    const owned = await ethers.deployContract("PaymentTokenRegistry", [creator.address]);
    await gasTank.connect(attacker).enroll(owned.target);
    await gasTank.setProjectFactory(deployer.address, true);

    await expect(gasTank.connect(attacker).enrollFor(creator.address, owned.target))
      .to.be.revertedWithCustomError(gasTank, "NotProjectFactory");
    await expect(gasTank.enrollFor(ethers.ZeroAddress, owned.target))
      .to.be.revertedWithCustomError(gasTank, "InvalidDeployer");
    await expect(gasTank.enrollFor(wallet.address, owned.target))
      .to.emit(gasTank, "ProjectEnrolled")
      .withArgs(wallet.address, owned.target);
    expect(await gasTank.deployerOf(owned.target)).to.equal(wallet.address);
  });

  it("validates a sponsored SimpleAccount buy call for an enrolled project", async function () {
    await fundAndEnroll();
    const op = userOp(sponsoredAccount, buyExecuteCall(), paymasterData(await paymaster.getAddress(), project.target));

    const result = await entryPoint.validatePaymasterUserOp.staticCall(paymaster, op, ethers.parseEther("0.001"));
    expect(result.validationData).to.equal(0);
    const [quote] = ethers.AbiCoder.defaultAbiCoder().decode(["bytes", "uint256"], result.context);
    expect(quote).to.equal(ethers.AbiCoder.defaultAbiCoder().encode(["uint256"], [1]));
  });

  it("rejects sponsored calls that target an unenrolled project", async function () {
    const op = userOp(sponsoredAccount, buyExecuteCall(), paymasterData(await paymaster.getAddress(), project.target));

    await expect(entryPoint.validatePaymasterUserOp(paymaster, op, ethers.parseEther("0.001")))
      .to.be.revertedWithCustomError(gasTank, "ProjectNotEnrolled")
      .withArgs(project.target);
  });

  it("rejects malformed account or inner sponsored call calldata explicitly", async function () {
    await fundAndEnroll();

    const malformedAccountOp = userOp(sponsoredAccount, "0x123456", paymasterData(await paymaster.getAddress(), project.target));
    await expect(entryPoint.validatePaymasterUserOp(paymaster, malformedAccountOp, ethers.parseEther("0.001")))
      .to.be.revertedWithCustomError(gasTank, "InvalidAccountCallDataLength")
      .withArgs(3);

    const malformedInnerCall = "0x123456";
    const accountCall = accountInterface.encodeFunctionData("execute", [project.target, 0, malformedInnerCall]);
    const malformedInnerOp = userOp(sponsoredAccount, accountCall, paymasterData(await paymaster.getAddress(), project.target));
    await expect(entryPoint.validatePaymasterUserOp(paymaster, malformedInnerOp, ethers.parseEther("0.001")))
      .to.be.revertedWithCustomError(gasTank, "InvalidSponsoredCallDataLength")
      .withArgs(3);
  });

  it("rejects calls outside the contribution/refund approval surface", async function () {
    await fundAndEnroll();
    const badInnerCall = erc20Interface.encodeFunctionData("approve", [attacker.address, 1]);
    const badAccountCall = accountInterface.encodeFunctionData("execute", [settlementToken.target, 0, badInnerCall]);
    const op = userOp(sponsoredAccount, badAccountCall, paymasterData(await paymaster.getAddress(), project.target));

    await expect(entryPoint.validatePaymasterUserOp(paymaster, op, ethers.parseEther("0.001")))
      .to.be.revertedWithCustomError(gasTank, "UnsupportedSponsoredCall");
  });

  it("allows approval calls only when batched with a buy/refund primary action", async function () {
    await fundAndEnroll();
    const approveCall = erc20Interface.encodeFunctionData("approve", [project.target, 123]);
    const setApprovalCall = erc1155Interface.encodeFunctionData("setApprovalForAll", [project.target, true]);
    const buyCall = marketInterface.encodeFunctionData("buyERC1155", [
      wallet.address,
      attacker.address,
      [1],
      [2],
      "0x",
    ]);
    const approvalOnlyAccountCall = accountInterface.encodeFunctionData("executeBatch", [
      [settlementToken.target, attacker.address],
      [],
      [approveCall, setApprovalCall],
    ]);
    const approvalOnlyOp = userOp(sponsoredAccount, approvalOnlyAccountCall, paymasterData(await paymaster.getAddress(), project.target));
    await expect(entryPoint.validatePaymasterUserOp(paymaster, approvalOnlyOp, ethers.parseEther("0.001")))
      .to.be.revertedWithCustomError(gasTank, "MissingSponsoredPrimaryAction");

    const accountCall = accountInterface.encodeFunctionData("executeBatch", [
      [settlementToken.target, attacker.address, project.target],
      [],
      [approveCall, setApprovalCall, buyCall],
    ]);
    const op = userOp(sponsoredAccount, accountCall, paymasterData(await paymaster.getAddress(), project.target));

    const result = await entryPoint.validatePaymasterUserOp.staticCall(paymaster, op, ethers.parseEther("0.001"));
    expect(result.validationData).to.equal(0);
  });

  it("validates Kernel v3 (ERC-7579) single and batch execute account calls", async function () {
    await fundAndEnroll();
    const buyCall = marketInterface.encodeFunctionData("buyERC1155", [
      wallet.address,
      attacker.address,
      [1],
      [2],
      "0x",
    ]);
    const approveCall = erc20Interface.encodeFunctionData("approve", [project.target, 123]);

    const executeCall = kernelV3Single(project.target, 0, buyCall);
    const executeOp = userOp(sponsoredAccount, executeCall, paymasterData(await paymaster.getAddress(), project.target));
    expect((await entryPoint.validatePaymasterUserOp.staticCall(paymaster, executeOp, ethers.parseEther("0.001"))).validationData)
      .to.equal(0);

    const batchCall = kernelV3Batch([
      { target: settlementToken.target, value: 0, callData: approveCall },
      { target: project.target, value: 0, callData: buyCall },
    ]);
    const batchOp = userOp(sponsoredAccount, batchCall, paymasterData(await paymaster.getAddress(), project.target));
    expect((await entryPoint.validatePaymasterUserOp.staticCall(paymaster, batchOp, ethers.parseEther("0.001"))).validationData)
      .to.equal(0);
  });

  it("rejects a Kernel mode that is not the canonical single or batch word", async function () {
    await fundAndEnroll();
    const buyCall = marketInterface.encodeFunctionData("buyERC1155", [
      wallet.address,
      attacker.address,
      [1],
      [2],
      "0x",
    ]);
    const executionCalldata = ethers.concat([
      ethers.getAddress(project.target),
      ethers.zeroPadValue("0x00", 32),
      buyCall,
    ]);
    // Same call-type byte as single (0x00), but execType is TRY (0x01). The old check accepted this.
    const tryMode = "0x0001000000000000000000000000000000000000000000000000000000000000";
    const accountCall = kernelInterface.encodeFunctionData("execute", [tryMode, executionCalldata]);
    const op = userOp(sponsoredAccount, accountCall, paymasterData(await paymaster.getAddress(), project.target));

    await expect(entryPoint.validatePaymasterUserOp(paymaster, op, ethers.parseEther("0.001")))
      .to.be.revertedWithCustomError(gasTank, "UnsupportedExecutionMode")
      .withArgs(tryMode);
  });

  it("validates Coinbase Smart Wallet executeBatch((address,uint256,bytes)[])", async function () {
    await fundAndEnroll();
    const approveCall = erc20Interface.encodeFunctionData("approve", [project.target, 123]);
    const buyCall = marketInterface.encodeFunctionData("buyERC1155", [
      wallet.address,
      attacker.address,
      [1],
      [2],
      "0x",
    ]);
    const accountCall = coinbaseInterface.encodeFunctionData("executeBatch", [[
      [settlementToken.target, 0, approveCall],
      [project.target, 0, buyCall],
    ]]);
    const op = userOp(sponsoredAccount, accountCall, paymasterData(await paymaster.getAddress(), project.target));
    expect((await entryPoint.validatePaymasterUserOp.staticCall(paymaster, op, ethers.parseEther("0.001"))).validationData)
      .to.equal(0);
  });

  it("rejects a Kernel v3 execute whose inner call is not a sponsored action", async function () {
    await fundAndEnroll();
    const badInnerCall = erc20Interface.encodeFunctionData("approve", [attacker.address, 1]);
    const executeCall = kernelV3Single(settlementToken.target, 0, badInnerCall);
    const op = userOp(sponsoredAccount, executeCall, paymasterData(await paymaster.getAddress(), project.target));
    await expect(entryPoint.validatePaymasterUserOp.staticCall(paymaster, op, ethers.parseEther("0.001")))
      .to.be.reverted;
  });

  it("enforces the minimum contribution amount for sponsored buys", async function () {
    await gasTank.connect(creator).enroll(await mockMarket.getAddress());
    await gasTank.connect(deployer).fundTank(creator.address, { value: ethers.parseEther("0.02") });
    await gasTank.connect(deployer).setMinSponsoredContributionAmount(3);

    const buyCall = marketInterface.encodeFunctionData("buyERC1155", [
      wallet.address,
      attacker.address,
      [1],
      [2],
      "0x",
    ]);
    const accountCall = accountInterface.encodeFunctionData("execute", [await mockMarket.getAddress(), 0, buyCall]);
    const op = userOp(sponsoredAccount, accountCall, paymasterData(await paymaster.getAddress(), await mockMarket.getAddress()));

    await expect(entryPoint.validatePaymasterUserOp(paymaster, op, ethers.parseEther("0.001")))
      .to.be.revertedWithCustomError(gasTank, "SponsoredContributionBelowMinimum")
      .withArgs(2, 3);

    await mockMarket.setPrice(2);
    const result = await entryPoint.validatePaymasterUserOp.staticCall(paymaster, op, ethers.parseEther("0.001"));
    expect(result.validationData).to.equal(0);
  });

  it("requires enough payment tokens and applies approvals and buys in batch order", async function () {
    await fundAndEnroll();
    const payer = await ethers.getSigner(sponsoredAccount);
    const maxCost = ethers.parseEther("0.001");
    const data = paymasterData(paymaster.target, project.target);
    const buy = marketInterface.encodeFunctionData("buyERC1155", [
      wallet.address, attacker.address, [1], [2], "0x",
    ]);
    const approval = erc20Interface.encodeFunctionData("approve", [project.target, 2]);
    const batch = (calls) => userOp(sponsoredAccount, coinbaseInterface.encodeFunctionData("executeBatch", [calls]), data);
    const buyStep = [project.target, 0, buy];
    const approveStep = [settlementToken.target, 0, approval];

    await settlementToken.connect(payer).transfer(wallet.address, 97);
    await expect(entryPoint.validatePaymasterUserOp(paymaster, batch([buyStep, buyStep]), maxCost))
      .to.be.revertedWithCustomError(gasTank, "InsufficientSponsoredBuyBalance").withArgs(1, 2);

    await settlementToken.connect(payer).approve(project.target, 0);
    await expect(entryPoint.validatePaymasterUserOp(paymaster, batch([buyStep, approveStep]), maxCost))
      .to.be.revertedWithCustomError(gasTank, "InsufficientSponsoredBuyAllowance").withArgs(0, 2);

    await settlementToken.mint(sponsoredAccount, 1);
    await expect(entryPoint.validatePaymasterUserOp(paymaster, batch([approveStep, buyStep, buyStep]), maxCost))
      .to.be.revertedWithCustomError(gasTank, "InsufficientSponsoredBuyAllowance").withArgs(0, 2);
    expect(await gasTank.tankBalance(creator.address)).to.equal(ethers.parseEther("0.02"));
    expect((await gasTank.walletUsage(creator.address, sponsoredAccount)).sponsoredWei).to.equal(0);

    const validBatch = batch([approveStep, buyStep, approveStep, buyStep]);
    expect((await entryPoint.validatePaymasterUserOp.staticCall(paymaster, validBatch, maxCost)).validationData).to.equal(0);
  });

  it("sponsors only failed-project refunds with nonzero value and sufficient receipts", async function () {
    await gasTank.connect(creator).enroll(mockMarket.target);
    await gasTank.fundTank(creator.address, { value: ethers.parseEther("0.02") });
    const receipts = await ethers.deployContract("PremintingERC1155", [deployer.address, "ipfs://tokens", "ipfs://contract"]);
    await receipts.mintBatch(sponsoredAccount, [1], [2]);
    const payer = await ethers.getSigner(sponsoredAccount);
    const refundCall = (counts, holder = sponsoredAccount) =>
      marketInterface.encodeFunctionData("refundERC1155", [holder, receipts.target, [1], counts, "0x"]);
    const op = (callData) => userOp(sponsoredAccount, callData, paymasterData(paymaster.target, mockMarket.target));
    const single = (counts, holder) =>
      op(accountInterface.encodeFunctionData("execute", [mockMarket.target, 0, refundCall(counts, holder)]));
    const approval = erc1155Interface.encodeFunctionData("setApprovalForAll", [mockMarket.target, true]);
    const approvalThenRefund = op(accountInterface.encodeFunctionData("executeBatch", [
      [receipts.target, mockMarket.target], [0, 0], [approval, refundCall([1])],
    ]));
    const refundThenApproval = op(accountInterface.encodeFunctionData("executeBatch", [
      [mockMarket.target, receipts.target], [0, 0], [refundCall([1]), approval],
    ]));
    await expect(entryPoint.validatePaymasterUserOp(paymaster, approvalThenRefund, 1000))
      .to.be.revertedWithCustomError(gasTank, "UnsupportedSponsoredCall");
    await mockMarket.setFailed(true);
    for (const unapproved of [single([1]), refundThenApproval]) {
      await expect(entryPoint.validatePaymasterUserOp(paymaster, unapproved, 1000))
        .to.be.revertedWithCustomError(gasTank, "UnsupportedSponsoredCall");
    }
    expect((await entryPoint.validatePaymasterUserOp.staticCall(paymaster, approvalThenRefund, 1000)).validationData).to.equal(0);
    await receipts.mintBatch(attacker.address, [1], [2]);
    await receipts.connect(attacker).setApprovalForAll(mockMarket.target, true);
    await expect(entryPoint.validatePaymasterUserOp(paymaster, single([1], attacker.address), 1000))
      .to.be.revertedWithCustomError(gasTank, "UnsupportedSponsoredCall");
    await receipts.connect(payer).setApprovalForAll(mockMarket.target, true);
    for (const counts of [[0], [3]]) {
      await expect(entryPoint.validatePaymasterUserOp(paymaster, single(counts), 1000))
        .to.be.revertedWithCustomError(gasTank, "UnsupportedSponsoredCall");
    }
    await mockMarket.setPrice(0);
    await expect(entryPoint.validatePaymasterUserOp(paymaster, single([1]), 1000))
      .to.be.revertedWithCustomError(gasTank, "UnsupportedSponsoredCall");
    await mockMarket.setPrice(1);
    expect((await entryPoint.validatePaymasterUserOp.staticCall(paymaster, single([1]), 1000)).validationData).to.equal(0);
  });

  it("reserves the maximum cost during validation and does not debit again in postOp", async function () {
    await fundAndEnroll();
    await gasTank.connect(deployer).setSponsorshipConfig(ethers.parseEther("0.001"), 3600);
    const op = userOp(sponsoredAccount, buyExecuteCall(), paymasterData(await paymaster.getAddress(), project.target));
    const maxCost = ethers.parseEther("0.001");

    const { context } = await entryPoint.validatePaymasterUserOp.staticCall(paymaster, op, maxCost);
    await expect(entryPoint.validatePaymasterUserOp(paymaster, op, maxCost))
      .to.emit(gasTank, "TankDebited")
      .withArgs(creator.address, sponsoredAccount, maxCost);
    expect(await gasTank.tankBalance(creator.address)).to.equal(ethers.parseEther("0.019"));

    await entryPoint.postOp(paymaster, 0, context, ethers.parseEther("0.0015"));
    expect(await gasTank.tankBalance(creator.address)).to.equal(ethers.parseEther("0.019"));
    await expect(entryPoint.validatePaymasterUserOp(paymaster, op, maxCost))
      .to.be.revertedWithCustomError(gasTank, "WalletCapExceeded");
  });

  it("returns the unused quote from the EntryPoint cost, not from a later deposit", async function () {
    await fundAndEnroll();
    const op = userOp(sponsoredAccount, buyExecuteCall(), paymasterData(await paymaster.getAddress(), project.target));
    const maxCost = ethers.parseEther("0.001");
    const face = await paymaster.getAddress();
    const refund = ethers.parseEther("0.0004");
    const context = (await entryPoint.validatePaymasterUserOp.staticCall(paymaster, op, maxCost)).context;
    await entryPoint.validatePaymasterUserOp(paymaster, op, maxCost);
    await gasTank.replenishFaceDeposits();

    await entryPoint.depositTo(face, { value: ethers.parseEther("1") });
    await expect(gasTank.withdrawQuotedGasSurplus(deployer.address))
      .to.emit(gasTank, "SurplusWithdrawn")
      .withArgs(deployer.address, ethers.parseEther("1"));
    await expect(entryPoint.postOp(paymaster, 0, context, maxCost - refund))
      .to.emit(gasTank, "TankRefunded")
      .withArgs(creator.address, refund);
    expect(await gasTank.tankBalance(creator.address)).to.equal(ethers.parseEther("0.02") - maxCost + refund);
    await gasTank.withdrawQuotedGasSurplus(deployer.address);
    expect(await gasTank.tankBalance(creator.address)).to.equal(ethers.parseEther("0.02") - maxCost + refund);
  });

  it("credits each funder their own unused quote across bundles", async function () {
    const otherProject = mockMarket.target;
    await gasTank.connect(creator).enroll(project.target);
    await gasTank.connect(wallet).enroll(otherProject);
    await gasTank.fundTank(creator.address, { value: ethers.parseEther("0.02") });
    await gasTank.fundTank(wallet.address, { value: ethers.parseEther("0.03") });
    const face = await paymaster.getAddress();
    const secondBuy = accountInterface.encodeFunctionData("execute", [otherProject, 0, marketInterface.encodeFunctionData("buyERC1155", [wallet.address, attacker.address, [1], [2], "0x"])]);
    const firstOp = userOp(sponsoredAccount, buyExecuteCall(), paymasterData(face, project.target));
    const secondOp = userOp(sponsoredAccount, secondBuy, paymasterData(face, otherProject));
    const firstQuote = ethers.parseEther("0.001");
    const secondQuote = ethers.parseEther("0.002");
    const firstRefund = ethers.parseEther("0.0003");
    const secondRefund = ethers.parseEther("0.0005");

    const first = (await entryPoint.validatePaymasterUserOp.staticCall(paymaster, firstOp, firstQuote)).context;
    await entryPoint.validatePaymasterUserOp(paymaster, firstOp, firstQuote);
    await entryPoint.depositTo(face, { value: ethers.parseEther("0.5") });
    await expect(entryPoint.postOp(paymaster, 0, first, firstQuote - firstRefund))
      .to.emit(gasTank, "TankRefunded")
      .withArgs(creator.address, firstRefund);

    const second = (await entryPoint.validatePaymasterUserOp.staticCall(paymaster, secondOp, secondQuote)).context;
    await entryPoint.validatePaymasterUserOp(paymaster, secondOp, secondQuote);
    await entryPoint.depositTo(face, { value: ethers.parseEther("0.25") });
    await expect(entryPoint.postOp(paymaster, 0, second, secondQuote - secondRefund))
      .to.emit(gasTank, "TankRefunded")
      .withArgs(wallet.address, secondRefund);

    expect(await gasTank.tankBalance(creator.address)).to.equal(ethers.parseEther("0.02") - firstQuote + firstRefund);
    expect(await gasTank.tankBalance(wallet.address)).to.equal(ethers.parseEther("0.03") - secondQuote + secondRefund);
  });

  it("splits the deposit floor across v0.6 and v0.7 faces on fund, without moving ETH in validation", async function () {
    const MockEntryPoint = await ethers.getContractFactory("MockEntryPoint");
    const entryPointV06 = await MockEntryPoint.deploy();
    const DeployerGasTankPaymasterV06 = await ethers.getContractFactory("DeployerGasTankPaymasterV06");
    const paymasterV06 = await DeployerGasTankPaymasterV06.deploy(
      await entryPointV06.getAddress(),
      await gasTank.getAddress(),
    );
    await gasTank.addPaymasterFace(await paymasterV06.getAddress());
    await fundAndEnroll();
    const amount = ethers.parseEther("0.02");
    const floor = await gasTank.faceDepositFloor();
    expect(await entryPoint.balanceOf(await paymaster.getAddress())).to.equal(floor);
    expect(await entryPointV06.balanceOf(await paymasterV06.getAddress())).to.equal(floor);
    expect(await ethers.provider.getBalance(await gasTank.getAddress())).to.equal(amount - floor - floor);

    const paymasterAndData = ethers.solidityPacked(
      ["address", "address"],
      [await paymasterV06.getAddress(), project.target],
    );
    const opV06 = {
      sender: sponsoredAccount,
      nonce: 0,
      initCode: "0x",
      callData: buyExecuteCall(),
      callGasLimit: 0,
      verificationGasLimit: 0,
      preVerificationGas: 0,
      maxFeePerGas: 0,
      maxPriorityFeePerGas: 0,
      paymasterAndData,
      signature: "0x",
    };
    const maxCost = ethers.parseEther("0.001");
    const result = await entryPointV06.validatePaymasterUserOpV06.staticCall(paymasterV06, opV06, maxCost);
    expect(result.validationData).to.equal(0);
    await entryPointV06.validatePaymasterUserOpV06(paymasterV06, opV06, maxCost);
    expect(await entryPointV06.balanceOf(await paymasterV06.getAddress())).to.equal(floor);
    expect(await ethers.provider.getBalance(await gasTank.getAddress())).to.equal(amount - floor - floor);
  });

  describe("adversarial sponsorship rejections", function () {
    async function unchanged(sponsor, wallet) {
      const face = await paymaster.getAddress();
      return {
        tank: await gasTank.tankBalance(sponsor),
        face: await entryPoint.balanceOf(face),
        usage: (await gasTank.walletUsage(sponsor, wallet)).sponsoredWei,
      };
    }

    async function expectUnchanged(before, sponsor, wallet) {
      const after = await unchanged(sponsor, wallet);
      expect(after.tank).to.equal(before.tank);
      expect(after.face).to.equal(before.face);
      expect(after.usage).to.equal(before.usage);
    }

    it("accepts a charge equal to the wallet cap and rejects cap plus one", async function () {
      await fundAndEnroll();
      const cap = 1000n;
      await gasTank.setSponsorshipConfig(cap, 3600);
      const op = userOp(sponsoredAccount, buyExecuteCall(), paymasterData(await paymaster.getAddress(), project.target));
      const before = await unchanged(creator.address, sponsoredAccount);

      await expect(entryPoint.validatePaymasterUserOp(paymaster, op, cap + 1n))
        .to.be.revertedWithCustomError(gasTank, "WalletCapExceeded")
        .withArgs(0, cap + 1n, cap);
      await expectUnchanged(before, creator.address, sponsoredAccount);

      await entryPoint.validatePaymasterUserOp(paymaster, op, cap);
      expect(await gasTank.tankBalance(creator.address)).to.equal(before.tank - cap);
      expect((await gasTank.walletUsage(creator.address, sponsoredAccount)).sponsoredWei).to.equal(cap);
      expect(await entryPoint.balanceOf(await paymaster.getAddress())).to.equal(before.face);

      const beforeSecond = await unchanged(creator.address, sponsoredAccount);
      await expect(entryPoint.validatePaymasterUserOp(paymaster, op, 1n))
        .to.be.revertedWithCustomError(gasTank, "WalletCapExceeded")
        .withArgs(cap, 1, cap);
      await expectUnchanged(beforeSecond, creator.address, sponsoredAccount);
    });

    it("allows a second UserOp in the same window only up to the remaining cap", async function () {
      await fundAndEnroll();
      await gasTank.setSponsorshipConfig(1000, 3600);
      const op = userOp(sponsoredAccount, buyExecuteCall(), paymasterData(await paymaster.getAddress(), project.target));
      await entryPoint.validatePaymasterUserOp(paymaster, op, 400);
      await entryPoint.validatePaymasterUserOp(paymaster, op, 600);
      const before = await unchanged(creator.address, sponsoredAccount);
      await expect(entryPoint.validatePaymasterUserOp(paymaster, op, 1))
        .to.be.revertedWithCustomError(gasTank, "WalletCapExceeded");
      await expectUnchanged(before, creator.address, sponsoredAccount);
    });

    it("rejects malformed calldata, attached value, and a batch with no primary action", async function () {
      await fundAndEnroll();
      const faceData = paymasterData(await paymaster.getAddress(), project.target);
      const before = await unchanged(creator.address, sponsoredAccount);
      const cases = [
        userOp(sponsoredAccount, "0x1234", faceData),
        userOp(
          sponsoredAccount,
          accountInterface.encodeFunctionData("execute", [project.target, 1, marketInterface.encodeFunctionData("buyERC1155", [wallet.address, attacker.address, [1], [1], "0x"])]),
          faceData,
        ),
        userOp(
          sponsoredAccount,
          accountInterface.encodeFunctionData("execute", [settlementToken.target, 0, erc20Interface.encodeFunctionData("approve", [project.target, 1])]),
          faceData,
        ),
      ];
      const errors = ["InvalidAccountCallDataLength", "SponsoredCallValueNotAllowed", "MissingSponsoredPrimaryAction"];
      for (let i = 0; i < cases.length; i++) {
        await expect(entryPoint.validatePaymasterUserOp(paymaster, cases[i], 1000))
          .to.be.revertedWithCustomError(gasTank, errors[i]);
        await expectUnchanged(before, creator.address, sponsoredAccount);
      }
    });

    it("rejects a contribution below the minimum without moving funds", async function () {
      await gasTank.connect(creator).enroll(await mockMarket.getAddress());
      await gasTank.fundTank(creator.address, { value: ethers.parseEther("0.02") });
      await gasTank.setMinSponsoredContributionAmount(3);
      await mockMarket.setPrice(1);
      const buyCall = marketInterface.encodeFunctionData("buyERC1155", [wallet.address, attacker.address, [1], [2], "0x"]);
      const op = userOp(
        sponsoredAccount,
        accountInterface.encodeFunctionData("execute", [await mockMarket.getAddress(), 0, buyCall]),
        paymasterData(await paymaster.getAddress(), await mockMarket.getAddress()),
      );
      const before = await unchanged(creator.address, sponsoredAccount);
      await expect(entryPoint.validatePaymasterUserOp(paymaster, op, 1000))
        .to.be.revertedWithCustomError(gasTank, "SponsoredContributionBelowMinimum")
        .withArgs(2, 3);
      await expectUnchanged(before, creator.address, sponsoredAccount);
    });

    it("rejects a caller that is not a registered paymaster face", async function () {
      await fundAndEnroll();
      const before = await unchanged(creator.address, sponsoredAccount);
      await expect(gasTank.connect(attacker).validateDeployerUserOp(project.target, sponsoredAccount, buyExecuteCall(), 1000))
        .to.be.revertedWithCustomError(gasTank, "NotPaymasterFace");
      await expectUnchanged(before, creator.address, sponsoredAccount);
    });

    it("rejects a refund whose ids the named holder does not own", async function () {
      await gasTank.connect(creator).enroll(mockMarket.target);
      await gasTank.fundTank(creator.address, { value: ethers.parseEther("0.02") });
      await mockMarket.setFailed(true);
      await mockMarket.setPrice(1);
      const receipts = await ethers.deployContract("PremintingERC1155", [deployer.address, "ipfs://tokens", "ipfs://contract"]);
      await receipts.mintBatch(sponsoredAccount, [1], [2]);
      await receipts.connect(await ethers.getSigner(sponsoredAccount)).setApprovalForAll(mockMarket.target, true);
      const refund = (holder, ids, counts) => userOp(
        sponsoredAccount,
        accountInterface.encodeFunctionData("execute", [
          mockMarket.target,
          0,
          marketInterface.encodeFunctionData("refundERC1155", [holder, receipts.target, ids, counts, "0x"]),
        ]),
        paymasterData(paymaster.target, mockMarket.target),
      );
      const before = await unchanged(creator.address, sponsoredAccount);
      await expect(entryPoint.validatePaymasterUserOp(paymaster, refund(wallet.address, [1], [1]), 1000))
        .to.be.revertedWithCustomError(gasTank, "UnsupportedSponsoredCall");
      await expect(entryPoint.validatePaymasterUserOp(paymaster, refund(sponsoredAccount, [9], [1]), 1000))
        .to.be.revertedWithCustomError(gasTank, "UnsupportedSponsoredCall");
      await expectUnchanged(before, creator.address, sponsoredAccount);
    });

    it("rejects duplicate refund ids without moving funds", async function () {
      await gasTank.connect(creator).enroll(mockMarket.target);
      await gasTank.fundTank(creator.address, { value: ethers.parseEther("0.02") });
      await mockMarket.setFailed(true);
      await mockMarket.setPrice(1);
      const receipts = await ethers.deployContract("PremintingERC1155", [deployer.address, "ipfs://dup", "ipfs://contract"]);
      await receipts.mintBatch(sponsoredAccount, [1], [2]);
      await receipts.connect(await ethers.getSigner(sponsoredAccount)).setApprovalForAll(mockMarket.target, true);
      const refund = userOp(
        sponsoredAccount,
        accountInterface.encodeFunctionData("execute", [
          mockMarket.target,
          0,
          marketInterface.encodeFunctionData("refundERC1155", [sponsoredAccount, receipts.target, [1, 1], [1, 1], "0x"]),
        ]),
        paymasterData(paymaster.target, mockMarket.target),
      );
      const before = await unchanged(creator.address, sponsoredAccount);
      await expect(entryPoint.validatePaymasterUserOp(paymaster, refund, 1000))
        .to.be.revertedWithCustomError(gasTank, "UnsupportedSponsoredCall");
      await expectUnchanged(before, creator.address, sponsoredAccount);
    });

    it("rejects setApprovalForAll aimed at a token other than the sponsored receipt", async function () {
      await fundAndEnroll();
      const otherReceipt = await ethers.deployContract("PremintingERC1155", [deployer.address, "ipfs://other", "ipfs://contract"]);
      const buyCall = marketInterface.encodeFunctionData("buyERC1155", [wallet.address, attacker.address, [1], [1], "0x"]);
      const approval = erc1155Interface.encodeFunctionData("setApprovalForAll", [project.target, true]);
      const op = userOp(
        sponsoredAccount,
        accountInterface.encodeFunctionData("executeBatch", [
          [project.target, otherReceipt.target],
          [0, 0],
          [buyCall, approval],
        ]),
        paymasterData(await paymaster.getAddress(), project.target),
      );
      const before = await unchanged(creator.address, sponsoredAccount);
      await expect(entryPoint.validatePaymasterUserOp(paymaster, op, 1000))
        .to.be.revertedWithCustomError(gasTank, "UnsupportedSponsoredCall")
        .withArgs(otherReceipt.target, erc1155Interface.getFunction("setApprovalForAll").selector);
      await expectUnchanged(before, creator.address, sponsoredAccount);
    });
  });
});
