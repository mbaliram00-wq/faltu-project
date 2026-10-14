export function isValidEmail(value: string): boolean {
  return value === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);
}
