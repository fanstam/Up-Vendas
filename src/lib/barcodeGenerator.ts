export function computeEan13CheckDigit(first12: string): string {
  const digits = first12.replace(/\D/g, '').slice(0, 12).padStart(12, '0');
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const num = Number(digits[i]);
    sum += i % 2 === 0 ? num : num * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return String(check);
}

export function isValidEan13(code: string): boolean {
  const trimmed = code.trim();
  if (!/^\d{13}$/.test(trimmed)) return false;
  return trimmed[12] === computeEan13CheckDigit(trimmed.slice(0, 12));
}

export function generateInternalEan13(existingCodes?: Set<string>): string {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    // Prefix 200 (GS1 internal/in-store identification range 200-299)
    const timePart = String(Date.now()).slice(-5);
    const randomPart = String(Math.floor(1000 + Math.random() * 9000));
    const base12 = `200${timePart}${randomPart}`;
    const candidate = `${base12}${computeEan13CheckDigit(base12)}`;
    if (!existingCodes || !existingCodes.has(candidate)) {
      return candidate;
    }
  }
  const fallbackBase = `200${String(Math.floor(100000000 + Math.random() * 899999999))}`;
  return `${fallbackBase}${computeEan13CheckDigit(fallbackBase)}`;
}
