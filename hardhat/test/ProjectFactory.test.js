import { expect } from 'chai';
import hardhat from 'hardhat';

const { ethers } = hardhat;

import { deployProjectFactory, defaultProjectParams } from './helpers/projectFactory.js';

describe('ProjectFactory', function () {
  it('creates isolated receipt-token clones and initializes each exactly once', async function () {
    const [owner, other] = await ethers.getSigners();
    const factory = await ethers.deployContract('PremintingERC1155Factory');
    const implementation = await factory.implementation();
    const firstTx = await factory.createPremintingERC1155(owner.address, 'ipfs://first/{id}', 'ipfs://first-contract');
    const secondTx = await factory.createPremintingERC1155(other.address, 'ipfs://second/{id}', 'ipfs://second-contract');
    const created = async (tx) => {
      const receipt = await tx.wait();
      const event = receipt.logs.map(log => { try { return factory.interface.parseLog(log); } catch { return null; } })
        .find(log => log?.name === 'LazyGivingERC1155ContractCreated');
      return ethers.getContractAt('PremintingERC1155Clone', event.args.erc1155);
    };
    const first = await created(firstTx);
    const second = await created(secondTx);

    expect(first.target).to.not.equal(second.target);
    expect(await ethers.provider.getCode(first.target)).to.contain(implementation.slice(2).toLowerCase());
    expect(await first.owner()).to.equal(owner.address);
    expect(await first.uri(1n)).to.equal('ipfs://first/{id}');
    expect(await first.contractURI()).to.equal('ipfs://first-contract');
    expect(await second.owner()).to.equal(other.address);
    expect(await second.uri(1n)).to.equal('ipfs://second/{id}');
    await first.connect(owner).mintBatch(owner.address, [1n], [2n]);
    expect(await second.balanceOf(owner.address, 1n)).to.equal(0n);
    await expect(first.initialize(other.address, 'evil', 'evil')).to.be.revertedWithCustomError(first, 'AlreadyInitialized');
    await expect(second.initialize(owner.address, 'evil', 'evil')).to.be.revertedWithCustomError(second, 'AlreadyInitialized');
    await first.connect(owner).renounceOwnership();
    await expect(first.initialize(other.address, 'evil', 'evil')).to.be.revertedWithCustomError(first, 'AlreadyInitialized');
    const implementationToken = await ethers.getContractAt('PremintingERC1155Clone', implementation);
    await expect(implementationToken.initialize(owner.address, 'evil', 'evil'))
      .to.be.revertedWithCustomError(implementationToken, 'AlreadyInitialized');
    await expect(factory.createPremintingERC1155(ethers.ZeroAddress, '', '')).to.be.reverted;

    const direct = await created(await factory.createPremintingERC1155Direct(
      owner.address, 'ipfs://direct/{id}', 'ipfs://direct-contract',
    ));
    expect(await direct.owner()).to.equal(owner.address);
    expect(await direct.uri(1n)).to.equal('ipfs://direct/{id}');
    expect(await direct.contractURI()).to.equal('ipfs://direct-contract');
    expect(await ethers.provider.getCode(direct.target)).to.not.contain(implementation.slice(2).toLowerCase());
  });

  it('rejects a third-party project whose end date is more than a year out', async function () {
    const [creator, owner, recipient] = await ethers.getSigners();
    const { projectFactory, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const tooFar = BigInt((await ethers.provider.getBlock('latest')).timestamp) + 366n * 24n * 60n * 60n;
    await expect(projectFactory.connect(creator).createERC1155AndAssuranceContract(
      ...defaultProjectParams(owner.address, recipient.address, paymentToken.target, tooFar),
    )).to.be.revertedWithCustomError(projectFactory, 'ThirdPartyDeadlineTooFar');

    const ownDeadline = tooFar;
    await projectFactory.connect(recipient).createERC1155AndAssuranceContract(
      ...defaultProjectParams(owner.address, recipient.address, paymentToken.target, ownDeadline),
    );
  });

  it('creates and fully wires a threshold project', async function () {
    const [creator, owner, recipient] = await ethers.getSigners();
    const { projectFactory, conditionFactory, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 3600);

    const tx = await projectFactory
      .connect(creator)
      .createERC1155AndAssuranceContract(
        ...defaultProjectParams(owner.address, recipient.address, paymentToken.target, deadline),
      );
    const receipt = await tx.wait();
    const event = receipt.logs
      .map((log) => {
        try {
          return projectFactory.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((log) => log?.name === 'ProjectCreated');

    expect(event.args.deployer).to.equal(creator.address);
    const token = await ethers.getContractAt('PremintingERC1155', event.args.token);
    const assurance = await ethers.getContractAt(
      'FixedControllerAssuranceContract',
      event.args.assuranceContract,
    );
    const condition = await ethers.getContractAt('WorkFundingCondition', event.args.condition);

    expect(await assurance.owner()).to.equal(owner.address);
    expect(await assurance.paymentToken()).to.equal(paymentToken.target);
    expect(await token.balanceOf(assurance.target, 1n)).to.equal(10n);
    expect(await token.balanceOf(assurance.target, 2n)).to.equal(20n);
    expect(await token.owner()).to.equal(ethers.ZeroAddress);
    expect(await token.isReceiptTransferBridge(assurance.target)).to.equal(true);
    expect(await assurance.recipient()).to.equal(recipient.address);
    expect(await assurance.unclaimedProceedsWindow()).to.equal(90n * 24n * 60n * 60n);
    expect(await conditionFactory.isDeployedCondition(await condition.baseCondition())).to.equal(true);
  });

  it('enrolls the factory caller, not the project owner, when a gas tank is configured', async function () {
    const [deployer, owner, recipient, attacker] = await ethers.getSigners();
    const { projectFactory, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const gasTank = await ethers.deployContract('DeployerGasTank', [paymentToken.target, 1n, 3600, 0n]);
    await gasTank.connect(deployer).setProjectFactory(projectFactory.target, true);
    await projectFactory.connect(deployer).setDeployerGasTank(gasTank.target);
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 3600);

    const receipt = await (await projectFactory.connect(attacker).createERC1155AndAssuranceContract(
      ...defaultProjectParams(owner.address, recipient.address, paymentToken.target, deadline),
    )).wait();
    const event = receipt.logs
      .map((log) => { try { return projectFactory.interface.parseLog(log); } catch { return null; } })
      .find((log) => log?.name === 'ProjectCreated');

    expect(await gasTank.deployerOf(event.args.assuranceContract)).to.equal(attacker.address);
    expect(await gasTank.deployerOf(event.args.assuranceContract)).to.not.equal(owner.address);
  });

  it('lets a fixed recipient claim proceeds without a beneficiary registry', async function () {
    const [contributor, owner, recipient] = await ethers.getSigners();
    const { projectFactory, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 3600);
    const args = defaultProjectParams(owner.address, recipient.address, paymentToken.target, deadline);
    args[5] = 5n;
    const receipt = await (await projectFactory.connect(recipient).createERC1155AndAssuranceContract(...args)).wait();
    const event = receipt.logs.map(log => { try { return projectFactory.interface.parseLog(log); } catch { return null; } })
      .find(log => log?.name === 'ProjectCreated');
    const assurance = await ethers.getContractAt('FixedControllerAssuranceContract', event.args.assuranceContract);
    const token = await ethers.getContractAt('PremintingERC1155', event.args.token);
    await paymentToken.mint(5n);
    await paymentToken.approve(assurance.target, 5n);
    await assurance.buyERC1155(contributor.address, token.target, [1n], [1n], '0x');
    await expect(assurance.connect(recipient).claim()).to.emit(assurance, 'ProceedsClaimed');
    expect(await paymentToken.balanceOf(recipient.address)).to.equal(5n);
    expect(await paymentToken.balanceOf(assurance.target)).to.equal(0n);
  });

  it('lets a fixed recipient refuse and contributors reclaim immediately after success', async function () {
    const [contributor, owner, recipient, other] = await ethers.getSigners();
    const { projectFactory, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 3600);
    const args = defaultProjectParams(owner.address, recipient.address, paymentToken.target, deadline);
    args[5] = 5n;
    const tx = await projectFactory.connect(recipient).createERC1155AndAssuranceContract(...args);
    const receipt = await tx.wait();
    const event = receipt.logs.map(log => { try { return projectFactory.interface.parseLog(log); } catch { return null; } })
      .find(log => log?.name === 'ProjectCreated');
    const assurance = await ethers.getContractAt('FixedControllerAssuranceContract', event.args.assuranceContract);
    const token = await ethers.getContractAt('PremintingERC1155', event.args.token);
    await paymentToken.mint(5n);
    await paymentToken.approve(assurance.target, 5n);
    await assurance.buyERC1155(contributor.address, token.target, [1n], [1n], '0x');
    await expect(assurance.connect(other).refuse()).to.be.revertedWithCustomError(assurance, 'NotPayoutAddress');
    await expect(assurance.connect(recipient).withdraw()).to.be.revertedWithCustomError(assurance, 'UseClaim');
    await assurance.connect(recipient).refuse();
    await assurance.connect(contributor).reclaimUnclaimedShare();
    expect(await paymentToken.balanceOf(contributor.address)).to.equal(5n);
  });

  it('returns a refused project to each payer, not to the scout who kept a claim', async function () {
    const [scout, owner, recipient, donor] = await ethers.getSigners();
    const { projectFactory, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 3600);
    const args = defaultProjectParams(owner.address, recipient.address, paymentToken.target, deadline);
    args[5] = 12n;
    const receipt = await (await projectFactory.connect(recipient).createERC1155AndAssuranceContract(...args)).wait();
    const event = receipt.logs.map(log => { try { return projectFactory.interface.parseLog(log); } catch { return null; } })
      .find(log => log?.name === 'ProjectCreated');
    const assurance = await ethers.getContractAt('FixedControllerAssuranceContract', event.args.assuranceContract);
    const token = await ethers.getContractAt('PremintingERC1155', event.args.token);

    await paymentToken.connect(scout).mint(5n);
    await paymentToken.connect(scout).approve(assurance.target, 5n);
    await assurance.connect(scout).buyERC1155(scout.address, token.target, [1n], [1n], '0x');
    await paymentToken.connect(donor).mint(7n);
    await paymentToken.connect(donor).approve(assurance.target, 7n);
    await assurance.connect(donor).donateNormallyERC1155(donor.address, token.target, [2n], [1n], '0x');

    await assurance.connect(recipient).refuse();
    await assurance.connect(scout).reclaimUnclaimedShare();
    await assurance.connect(donor).reclaimUnclaimedShare();

    expect(await paymentToken.balanceOf(scout.address)).to.equal(5n);
    expect(await paymentToken.balanceOf(donor.address)).to.equal(7n);
    await expect(assurance.connect(scout).reimburse(scout.address, 1n, true)).to.be.revertedWithCustomError(assurance, 'PoolClosed');
    expect(await assurance.futureReimbursementClaims(scout.address)).to.equal(0n);
  });

  it('opens unclaimed fixed-recipient funds 90 days after success is noted', async function () {
    const [contributor, owner, recipient] = await ethers.getSigners();
    const { projectFactory, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 3600);
    const args = defaultProjectParams(owner.address, recipient.address, paymentToken.target, deadline);
    args[5] = 5n;
    const receipt = await (await projectFactory.connect(recipient).createERC1155AndAssuranceContract(...args)).wait();
    const event = receipt.logs.map(log => { try { return projectFactory.interface.parseLog(log); } catch { return null; } })
      .find(log => log?.name === 'ProjectCreated');
    const assurance = await ethers.getContractAt('FixedControllerAssuranceContract', event.args.assuranceContract);
    const token = await ethers.getContractAt('PremintingERC1155', event.args.token);
    await paymentToken.mint(5n);
    await paymentToken.approve(assurance.target, 5n);
    await assurance.buyERC1155(contributor.address, token.target, [1n], [1n], '0x');
    await assurance.noteSuccess();
    await expect(assurance.reclaimUnclaimedShare()).to.be.revertedWithCustomError(assurance, 'ClaimWindowStillOpen');
    await ethers.provider.send('evm_increaseTime', [90 * 24 * 60 * 60]);
    await ethers.provider.send('evm_mine', []);
    await expect(assurance.connect(recipient).claim()).to.be.revertedWithCustomError(assurance, 'PoolClosed');
    await assurance.reclaimUnclaimedShare();
    expect(await paymentToken.balanceOf(contributor.address)).to.equal(5n);
  });

  it('rejects unsafe project parameters before deployment', async function () {
    const [, owner, recipient] = await ethers.getSigners();
    const { projectFactory, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 3600);
    const valid = defaultProjectParams(owner.address, recipient.address, paymentToken.target, deadline);

    await expect(
      projectFactory.createERC1155AndAssuranceContract(...valid.toSpliced(2, 1, ethers.ZeroAddress)),
    ).to.be.revertedWithCustomError(projectFactory, 'InvalidOwnerAddress');
    await expect(
      projectFactory.createERC1155AndAssuranceContract(...valid.toSpliced(5, 1, 0n)),
    ).to.be.revertedWithCustomError(projectFactory, 'InvalidThreshold');
    await expect(
      projectFactory.createERC1155AndAssuranceContract(...valid.toSpliced(8, 1, [])),
    ).to.be.revertedWithCustomError(projectFactory, 'EmptyTokenList');
    await expect(
      projectFactory.createERC1155AndAssuranceContract(...valid.toSpliced(10, 1, [5n, 0n])),
    ).to.be.revertedWithCustomError(projectFactory, 'ZeroPrice');
  });

  it('rejects zero factory dependencies', async function () {
    const factory = await ethers.getContractFactory('ProjectFactory');
    const dependency = await ethers.deployContract('PremintingERC1155Factory');

    await expect(
      factory.deploy(ethers.ZeroAddress, dependency.target, dependency.target, dependency.target, dependency.target, dependency.target, dependency.target, dependency.target),
    ).to.be.revertedWithCustomError(factory, 'InvalidFactoryAddress');
  });

  it('keeps beneficiary proceeds in the project until that payout address claims', async function () {
    const [creator, owner, other] = await ethers.getSigners();
    const { projectFactory, beneficiaryRegistry, beneficiaryEscrow, verifier, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 30 * 24 * 60 * 60);
    const beneficiaryId = ethers.keccak256(ethers.toUtf8Bytes('dns:example.org'));

    const args = defaultProjectParams(owner.address, ethers.ZeroAddress, paymentToken.target, deadline);
    const tx = await projectFactory.connect(creator).createERC1155AndAssuranceContractForBeneficiary(
      args[0], args[1], args[2], beneficiaryId, ...args.slice(4),
    );
    const receipt = await tx.wait();
    const event = receipt.logs.map(log => { try { return projectFactory.interface.parseLog(log); } catch { return null; } })
      .find(log => log?.name === 'ProjectCreated');
    const assurance = await ethers.getContractAt('BeneficiaryAssuranceContract', event.args.assuranceContract);

    expect(await assurance.beneficiaryId()).to.equal(beneficiaryId);
    expect(await assurance.recipient()).to.equal(assurance.target);
    expect(await beneficiaryEscrow.balance(beneficiaryId, paymentToken.target)).to.equal(0n);

    const token = await ethers.getContractAt('PremintingERC1155', event.args.token);
    await paymentToken.connect(creator).mint(105n);
    await paymentToken.connect(creator).approve(assurance.target, 105n);
    await assurance.connect(creator).buyERC1155(creator.address, token.target, [2n], [15n], '0x');
    await expect(assurance.withdraw()).to.be.revertedWithCustomError(assurance, 'UseClaim');
    await expect(assurance.connect(other).claim()).to.be.revertedWithCustomError(assurance, 'NotPayoutAddress');

    await verifier.setValid(true);
    const nonce = ethers.keccak256(ethers.toUtf8Bytes('project-factory-beneficiary-claim'));
    const proofHash = ethers.keccak256(ethers.toUtf8Bytes('https://example.org/.well-known/commonality-claim.json'));
    await beneficiaryRegistry.verifyBeneficiary(beneficiaryId, owner.address, nonce, deadline, proofHash, '0x');
    await projectFactory.connect(owner).acceptWorkProject(assurance.target);
    await ethers.provider.send('evm_increaseTime', [7 * 24 * 60 * 60 + 1]);
    await ethers.provider.send('evm_mine', []);
    await assurance.connect(owner).claim();
    expect(await paymentToken.balanceOf(owner.address)).to.equal(105n);
    expect(await beneficiaryEscrow.balance(beneficiaryId, paymentToken.target)).to.equal(0n);
  });

  it('blocks a rotated registry payout from refusing during the claim waiting period', async function () {
    const [creator, owner, rotated] = await ethers.getSigners();
    const { projectFactory, beneficiaryRegistry, verifier, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const waitingPeriod = 7 * 24 * 60 * 60;
    await beneficiaryRegistry.setNamespaceClaimWaitingPeriod(ethers.keccak256(ethers.toUtf8Bytes('dns')), waitingPeriod);
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 30 * 24 * 60 * 60);
    const beneficiaryId = ethers.keccak256(ethers.toUtf8Bytes('dns:example.org'));
    const args = defaultProjectParams(owner.address, ethers.ZeroAddress, paymentToken.target, deadline);
    const tx = await projectFactory.connect(creator).createERC1155AndAssuranceContractForBeneficiary(
      args[0], args[1], args[2], beneficiaryId, ...args.slice(4),
    );
    const receipt = await tx.wait();
    const event = receipt.logs.map(log => { try { return projectFactory.interface.parseLog(log); } catch { return null; } })
      .find(log => log?.name === 'ProjectCreated');
    const assurance = await ethers.getContractAt('BeneficiaryAssuranceContract', event.args.assuranceContract);
    const token = await ethers.getContractAt('PremintingERC1155', event.args.token);
    await paymentToken.connect(creator).mint(105n);
    await paymentToken.connect(creator).approve(assurance.target, 105n);
    await assurance.connect(creator).buyERC1155(creator.address, token.target, [2n], [15n], '0x');

    await verifier.setValid(true);
    await beneficiaryRegistry.verifyNamespacedBeneficiary(
      'dns', 'example.org', owner.address,
      ethers.keccak256(ethers.toUtf8Bytes('refuse-wait')),
      deadline,
      ethers.keccak256(ethers.toUtf8Bytes('https://example.org/.well-known/commonality-claim.json')),
      '0x',
    );
    await beneficiaryRegistry.connect(owner).rotatePayoutAddress(beneficiaryId, rotated.address);
    await projectFactory.connect(rotated).acceptWorkProject(assurance.target);
    const withdrawableAt = await beneficiaryRegistry.claimWithdrawableAt(beneficiaryId);
    await expect(assurance.connect(rotated).refuse())
      .to.be.revertedWithCustomError(assurance, 'ClaimWaitingPeriodNotElapsed')
      .withArgs(withdrawableAt);
    await expect(assurance.connect(rotated).claim())
      .to.be.revertedWithCustomError(assurance, 'ClaimWaitingPeriodNotElapsed')
      .withArgs(withdrawableAt);

    await ethers.provider.send('evm_increaseTime', [waitingPeriod + 1]);
    await ethers.provider.send('evm_mine', []);
    await expect(assurance.connect(rotated).refuse()).to.emit(assurance, 'ProceedsRefused');
    expect(await assurance.stage()).to.equal(3n);
  });

  it('accepts a beneficiary project in a token other than the legacy escrow token', async function () {
    const [, owner] = await ethers.getSigners();
    const otherToken = await ethers.deployContract('FreeERC20', ['Other', 'OTHER', 6]);
    const { projectFactory, paymentTokenRegistry } = await deployProjectFactory();
    await paymentTokenRegistry.allow(otherToken.target);
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 3600);
    const args = defaultProjectParams(owner.address, ethers.ZeroAddress, otherToken.target, deadline);

    await expect(projectFactory.createERC1155AndAssuranceContractForBeneficiary(
      args[0], args[1], args[2], ethers.keccak256(ethers.toUtf8Bytes('dns:example.org')), ...args.slice(4),
    )).to.emit(projectFactory, 'ProjectCreated');
  });

  it('lets anyone create for a verified but not-controlled beneficiary', async function () {
    const [creator, owner] = await ethers.getSigners();
    const { projectFactory, beneficiaryRegistry, verifier, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 3600);
    const beneficiaryId = ethers.keccak256(ethers.toUtf8Bytes('dns:example.org'));
    await verifier.setValid(true);
    await beneficiaryRegistry.verifyBeneficiary(
      beneficiaryId,
      owner.address,
      ethers.keccak256(ethers.toUtf8Bytes('verified-not-controlled')),
      deadline,
      ethers.keccak256(ethers.toUtf8Bytes('https://example.org/.well-known/commonality-claim.json')),
      '0x',
    );

    const args = defaultProjectParams(owner.address, ethers.ZeroAddress, paymentToken.target, deadline);
    const tx = await projectFactory.connect(creator).createERC1155AndAssuranceContractForBeneficiary(
      args[0], args[1], args[2], beneficiaryId, ...args.slice(4),
    );
    await expect(tx).to.emit(projectFactory, 'ProjectCreated');
    const receipt = await tx.wait();
    const event = receipt.logs.map(log => { try { return projectFactory.interface.parseLog(log); } catch { return null; } })
      .find(log => log?.name === 'ProjectCreated');
    const project = await ethers.getContractAt('BeneficiaryAssuranceContract', event.args.assuranceContract);
    expect(await project.beneficiaryId()).to.equal(beneficiaryId);
    // The payout address is not frozen at creation; claim reads the registry (ADR 0015).
    expect(await project.recipient()).to.equal(project.target);
  });

  it('blocks third-party creation once the beneficiary has taken control', async function () {
    const [creator, owner] = await ethers.getSigners();
    const { projectFactory, beneficiaryRegistry, verifier, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 3600);
    const beneficiaryId = ethers.keccak256(ethers.toUtf8Bytes('dns:example.org'));
    await verifier.setValid(true);
    await beneficiaryRegistry.verifyBeneficiary(
      beneficiaryId,
      owner.address,
      ethers.keccak256(ethers.toUtf8Bytes('controlled-claim')),
      deadline,
      ethers.keccak256(ethers.toUtf8Bytes('https://example.org/.well-known/commonality-claim.json')),
      '0x',
    );
    await beneficiaryRegistry.connect(owner).takeBeneficiaryControl(beneficiaryId);

    const args = defaultProjectParams(owner.address, ethers.ZeroAddress, paymentToken.target, deadline);
    await expect(projectFactory.connect(creator).createERC1155AndAssuranceContractForBeneficiary(
      args[0], args[1], args[2], beneficiaryId, ...args.slice(4),
    )).to.be.revertedWithCustomError(projectFactory, 'OnlyPayoutAddressCanCreateForControlledBeneficiary');

    await expect(projectFactory.connect(owner).createERC1155AndAssuranceContractForBeneficiary(
      args[0], args[1], args[2], beneficiaryId, ...args.slice(4),
    )).to.emit(projectFactory, 'ProjectCreated');
  });

  it('lets the payout wallet disavow and later withdraw disavowal of a beneficiary project', async function () {
    const [creator, owner, other] = await ethers.getSigners();
    const { projectFactory, beneficiaryRegistry, verifier, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 3600);
    const beneficiaryId = ethers.keccak256(ethers.toUtf8Bytes('dns:example.org'));
    await verifier.setValid(true);
    await beneficiaryRegistry.verifyBeneficiary(
      beneficiaryId,
      owner.address,
      ethers.keccak256(ethers.toUtf8Bytes('disavow-claim')),
      deadline,
      ethers.keccak256(ethers.toUtf8Bytes('https://example.org/.well-known/commonality-claim.json')),
      '0x',
    );

    const args = defaultProjectParams(owner.address, ethers.ZeroAddress, paymentToken.target, deadline);
    const tx = await projectFactory.connect(creator).createERC1155AndAssuranceContractForBeneficiary(
      args[0], args[1], args[2], beneficiaryId, ...args.slice(4),
    );
    const receipt = await tx.wait();
    const event = receipt.logs.map(log => { try { return projectFactory.interface.parseLog(log); } catch { return null; } })
      .find(log => log?.name === 'ProjectCreated');
    const project = event.args.assuranceContract;

    await expect(beneficiaryRegistry.connect(other).disavowProject(beneficiaryId, project))
      .to.be.revertedWithCustomError(beneficiaryRegistry, 'OnlyPayoutAddressCanDisavowProject');
    await expect(beneficiaryRegistry.connect(owner).disavowProject(beneficiaryId, ethers.ZeroAddress))
      .to.be.revertedWithCustomError(beneficiaryRegistry, 'InvalidProjectAddress');
    await expect(beneficiaryRegistry.connect(owner).disavowProject(beneficiaryId, paymentToken.target))
      .to.be.revertedWithCustomError(beneficiaryRegistry, 'ProjectNotForBeneficiary')
      .withArgs(beneficiaryId, paymentToken.target);

    await expect(beneficiaryRegistry.connect(owner).disavowProject(beneficiaryId, project))
      .to.emit(beneficiaryRegistry, 'ProjectDisavowed')
      .withArgs(beneficiaryId, project, owner.address);
    expect(await beneficiaryRegistry.isProjectDisavowed(beneficiaryId, project)).to.equal(true);

    await expect(beneficiaryRegistry.connect(owner).disavowProject(beneficiaryId, project))
      .to.be.revertedWithCustomError(beneficiaryRegistry, 'ProjectAlreadyDisavowed')
      .withArgs(beneficiaryId, project);

    await expect(beneficiaryRegistry.connect(owner).withdrawProjectDisavowal(beneficiaryId, project))
      .to.emit(beneficiaryRegistry, 'ProjectDisavowalWithdrawn')
      .withArgs(beneficiaryId, project, owner.address);
    expect(await beneficiaryRegistry.isProjectDisavowed(beneficiaryId, project)).to.equal(false);
  });

  it('assigns one default work id and lets a failed request be retried once', async function () {
    const [creator, owner, recipient] = await ethers.getSigners();
    const { projectFactory, beneficiaryPaymentToken: paymentToken } = await deployProjectFactory();
    const registry = await ethers.getContractAt('ContentRegistry', await projectFactory.workRegistry());
    const deadline = BigInt((await ethers.provider.getBlock('latest')).timestamp + 10);
    const create = () => projectFactory.connect(creator).createERC1155AndAssuranceContract(
      ...defaultProjectParams(owner.address, recipient.address, paymentToken.target, deadline),
    );
    const first = await (await create()).wait();
    const project = first.logs.map((log) => {
      try { return projectFactory.interface.parseLog(log); } catch { return null; }
    }).find((log) => log?.name === 'ProjectCreated').args.assuranceContract;
    const workId = `project:${project.toLowerCase()}`;
    expect(await projectFactory.workIdsOf(project)).to.deep.equal([workId]);
    expect(await registry.projectFor(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(['bytes32', 'bytes32'], [await projectFactory.workBeneficiaryOf(project), ethers.keccak256(ethers.toUtf8Bytes(workId))])))).to.equal(project);

    await ethers.provider.send('evm_increaseTime', [30]);
    await ethers.provider.send('evm_mine', []);
    await projectFactory.releaseWorkOnFailure(project);
    expect(await registry.projectFor(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(['bytes32', 'bytes32'], [await projectFactory.workBeneficiaryOf(project), ethers.keccak256(ethers.toUtf8Bytes(workId))])))).to.equal(ethers.ZeroAddress);

    const explicit = 'maintenance:example-repo:2026-10';
    const later = BigInt((await ethers.provider.getBlock('latest')).timestamp + 3600);
    const args = defaultProjectParams(owner.address, recipient.address, paymentToken.target, later);
    await projectFactory.connect(creator).createERC1155AndAssuranceContractWithWorkItems(...args, [explicit]);
    await expect(projectFactory.connect(creator).createERC1155AndAssuranceContractWithWorkItems(
      ...args, [explicit],
    )).to.be.revertedWithCustomError(registry, 'ContentAlreadyRegistered');
  });
});
