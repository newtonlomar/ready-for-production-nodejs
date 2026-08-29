export function requireArgument(value: string | undefined, name: string): string {
  if (!value || value.startsWith('-')) throw new Error(`Missing ${name}`);
  return value;
}
