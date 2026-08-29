export function safeLine(value: string): string {
  return value.replace(/[\r\n]/g, '');
}
