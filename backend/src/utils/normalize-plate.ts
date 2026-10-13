const PLATE_PATTERN = /^(\d{2})([A-Z]{1,3})(\d{2,4})$/;

export function normalizePlate(value: string): string {
  const compact = value.toLocaleUpperCase("en-US").replace(/\s+/g, "");
  const match = PLATE_PATTERN.exec(compact);

  if (!match) {
    return value.trim().replace(/\s+/g, " ").toLocaleUpperCase("en-US");
  }

  return `${match[1]} ${match[2]} ${match[3]}`;
}

export function isValidPlate(value: string): boolean {
  return /^\d{2} [A-Z]{1,3} \d{2,4}$/.test(value);
}
