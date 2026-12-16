/** Informational withdrawal fee estimate (Free 7%, Premium 3%, Unlimited 1%); never mutates a payout. */
export function quoteWithdrawalFee(input, rateBps = 700) {
  const text=String(input ?? "").trim();
  if(!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(text))return null;
  const [dollars,cents=""]=text.split(".");
  const gross=BigInt(dollars)*100n+BigInt(cents.padEnd(2,"0"));
  if(gross<1n||gross>100000000000n)return null;
  const bps = rateBps === 100 ? 100n : rateBps === 300 ? 300n : 700n;
  // Matches round(gross_cents * bps / 10000), half-up for nonnegative amounts.
  const fee=(gross*bps+5000n)/10000n;
  const net=gross-fee;
  return {gross_cents:Number(gross),platform_fee_cents:Number(fee),estimated_owner_cents:Number(net),rate_bps:Number(bps)};
}
