export function similarityScale(scores) {
  const logError = score => Math.log10(100 - Math.max(0, score))
  const errors = scores.filter(score => score < 100).map(logError)
  const exact = scores.includes(100)
  if (!errors.length) {
    return { position: score => score === 100 ? 50 : Infinity, ticks: [{score: 100, top: 50}] }
  }

  const min = Math.min(...errors)
  const max = Math.max(...errors)
  const padding = Math.max(0.005, (max - min) * 0.07)
  const start = min - padding
  const end = Math.min(2, max + padding)
  // Zero error has no logarithm. Give exact results their own line only when present.
  const top = exact ? 14 : 0
  const position = score => score === 100 ? (exact ? 0 : -Infinity) :
    top + (100 - top) * (logError(score) - start) / (end - start)
  const ticks = exact ? [{score: 100, top: 0}] : []
  for (let exponent = Math.floor(start); exponent <= Math.floor(end); exponent++) {
    for (const mantissa of [1, 2, 5]) {
      const score = 100 - mantissa * 10 ** exponent
      const y = position(score)
      if (score < 100 && y >= top && y <= 100 && y - (ticks.at(-1)?.top ?? -Infinity) >= 13) {
        ticks.push({score, top: y})
      }
    }
  }
  if (ticks.length - Number(exact) < 3) {
    // Inside a fraction of a decade, choose readable marks within the actual span.
    ticks.length = Number(exact)
    const tickStep = (10 ** end - 10 ** start) / 4
    const digits = Math.min(14, Math.max(0, Math.ceil(-Math.log10(tickStep))))
    for (const fraction of [0.2, 0.5, 0.8]) {
      const raw = 100 - 10 ** (start + (end - start) * fraction)
      const score = Number(raw.toFixed(digits))
      const y = position(score)
      if (score < 100 && y >= top && y <= 100 && y - (ticks.at(-1)?.top ?? -Infinity) >= 13) {
        ticks.push({score, top: y, digits})
      }
    }
  }
  return {position, ticks}
}
