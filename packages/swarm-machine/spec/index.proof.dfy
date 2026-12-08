lemma initialHolds_ensures()
  ensures inv(initialHolds())
{
  var s := initialHolds();
  assert alwaysQuietClean(s);
  assert alwaysPnLGatedWallets(s);
  assert alwaysClusterCountersConsistent(s);
  assert alwaysProofWallIndexConsistent(s);
  assert alwaysProofWallLiquidityAndToken2022(s);
  assert alwaysOutcomeConsistency(s);
  assert alwaysClockAndWindowValid(s);
}
