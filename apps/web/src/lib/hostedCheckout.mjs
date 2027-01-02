// Keep provider-owned data within PayPal. Only the aggregate validity flag
// and render status cross the checkout UI boundary.
export function allRequiredFieldsRendered(results) {
  return results.length === 3 && results.every(result => result.status === "fulfilled");
}

export function providerFormValid(state) {
  return state?.isFormValid === true;
}

// A disconnected mobile frame can leave provider promises pending indefinitely.
export function withCheckoutTimeout(operation, timeoutMs = 15000) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Secure checkout timed out.")), timeoutMs);
  });
  return Promise.race([Promise.resolve().then(operation), deadline])
    .finally(() => clearTimeout(timer));
}
