export function sessionCookie(name: string, value: string, production = false): string {
  if (!/^[A-Za-z0-9_-]+$/.test(name) || /[;\r\n]/.test(value)) throw new Error('Invalid cookie');
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax;${production ? ' Secure;' : ''}`;
}
