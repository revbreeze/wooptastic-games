// Zahlenformat am UI-Rand. Milli-Einheiten (BigInt) werden abgerundet angezeigt.
export function fmt(milli, decimals = 1) {
  const neg = milli < 0n;
  const a = neg ? -milli : milli;
  const whole = (a / 1000n).toLocaleString("de-DE");
  const frac = decimals > 0 ? "," + String(a % 1000n).padStart(3, "0").slice(0, decimals) : "";
  return (neg ? "\u2212" : "") + whole + frac;
}

export function fmtSigned(milli, decimals = 1) {
  return (milli > 0n ? "+" : "") + fmt(milli, decimals);
}

export function fmtDuration(ms) {
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return h + (h === 1 ? " Stunde " : " Stunden ") + m + (m === 1 ? " Minute" : " Minuten");
  if (totalMin > 0) return totalMin + (totalMin === 1 ? " Minute" : " Minuten");
  const s = Math.floor(ms / 1000);
  return s + (s === 1 ? " Sekunde" : " Sekunden");
}
