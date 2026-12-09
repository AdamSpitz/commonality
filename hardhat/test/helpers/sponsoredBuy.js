export async function deploySponsoredBuyMarket(ethers, token, account) {
  const market = await ethers.deployContract("MockPrimaryMarket");
  await market.setPaymentToken(token.target);
  const approve = token.interface.encodeFunctionData("approve", [market.target, 100]);
  await account.execute(token.target, 0, approve);
  return market.target;
}
