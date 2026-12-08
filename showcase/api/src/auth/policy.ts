import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './password.js';

/**
 * A small embedded denylist of very common passwords that are LONG enough to pass the length rule (the usual
 * "123456" style ones are already rejected by the 12 character minimum). Compared lowercased. A real service
 * would use a bigger list or the Pwned Passwords k-anonymity API.
 */
const COMMON_PASSWORDS = new Set(
  `password1234 password12345 password123456 passwordpassword password!234 p@ssword1234 p@ssw0rd1234
  passw0rd1234 letmein12345 letmein123456 welcome12345 welcome123456 welcome1234! iloveyou1234 iloveyou12345
  iloveyou123456 qwertyuiop12 qwertyuiop123 qwertyuiop1234 qwerty123456 qwerty1234567 qwertyuiopasdfgh
  1qaz2wsx3edc 1q2w3e4r5t6y 1q2w3e4r5t6y7u asdfghjkl123 asdfghjkl1234 zxcvbnm12345 zxcvbnm123456 123456789012
  1234567890123 12345678901234 123456789abc 123456123456 111111111111 000000000000 aaaaaaaaaaaa abcdefghijkl
  abcdefghijklm abcd12345678 abc123456789 abcabcabcabc administrator1 administrator123 admin1234567
  admin12345678 admin123456789 adminadmin123 changeme1234 changeme12345 changemenow12 trustno1trustno1
  monkey123456 monkey1234567 dragon123456 dragon1234567 football1234 football12345 baseball1234 baseball12345
  basketball123 superman1234 superman12345 batman123456 spiderman123 starwars1234 starwars12345 pokemon12345
  princess1234 princess12345 sunshine1234 sunshine12345 master123456 shadow123456 michael12345 jennifer1234
  charlie12345 iloveyou2000 mypassword123 mypassword1234 mypassword12345 thepassword12 newpassword12 newpassword123
  testtest1234 test12345678 test123456789 testing12345 guest1234567 guestguest123 default12345 secret123456
  secretsecret1 qazwsxedc1234 qazwsxedcrfv zaq12wsxcde3 loveyou12345 freedom12345 whatever12345 computer1234
  internet1234 mustang12345 access123456 hello1234567 hellohello123 helloworld123 helloworld1234 pa55word1234
  production123 readyforproduction`
    .split(/\s+/)
    .filter(Boolean)
);

/** Returns human readable problems; empty means the password is acceptable. */
export function passwordProblems(password: string, username: string): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH)
    problems.push(`Use at least ${PASSWORD_MIN_LENGTH} characters`);
  if (password.length > PASSWORD_MAX_LENGTH)
    problems.push(`Use at most ${PASSWORD_MAX_LENGTH} characters`);
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) problems.push('This password is too common');
  if (new Set(lower).size <= 2) problems.push('Do not repeat one or two characters');
  if (username.length >= 3 && lower.includes(username.toLowerCase()))
    problems.push('The password must not contain your username');
  return problems;
}
