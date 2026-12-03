// The finite logarithmic scale ends one tick below exact agreement (zero error).
export function similarityScale(scores) {
  let smallestError = 0.01
  for (const score of scores) {
    const error = 100 - score
    if (error > 0) smallestError = Math.min(smallestError, error)
  }
  // Decimal scores just above or below a power of ten can pick up round-off
  // when subtracted from 100. Snap the exponent only when choosing ticks.
  const topExponent = Math.floor(Math.log10(smallestError) + 1e-8)
  const steps = 3 - topExponent
  const position = score => score >= 100 ? 0 :
    100 * (1 + Math.log10(100 - Math.max(0, score)) - topExponent) / steps
  const ticks = [{score: 100, top: 0}]
  const stride = Math.ceil(steps / 8)
  for (let exponent = topExponent; exponent <= 2; exponent++) {
    if ((exponent - topExponent) % stride === 0 || exponent === 2) {
      ticks.push({score: 100 - 10 ** exponent, top: 100 * (1 + exponent - topExponent) / steps})
    }
  }
  return {position, ticks}
}
