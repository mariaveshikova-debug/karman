export function readRublesToKopecks(amount: string) {
  const value = amount.trim();
  if (!/^(?:\d{1,9}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,2})(?:[,.]\d{1,2})?$/.test(value)) return null;
  const [rubles, kopecks = ""] = value.replace(/[ \u00a0\u202f]/g, "").split(/[,.]/);
  return Number(rubles) * 100 + Number(kopecks.padEnd(2, "0"));
}

export function parseRublesToKopecks(amount: string) {
  return readRublesToKopecks(amount) ?? 0;
}
