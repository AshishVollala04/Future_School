/**
 * Teacher sign-in PIN rule (the server enforces the same rule).
 * Refused: not 4 digits, one digit four times (1111), digits in a row (1234, 4321),
 * and the first or last 4 digits of the teacher's mobile.
 */
export type PinWeaknessReason = 'digits' | 'same' | 'sequence' | 'mobile';

const WEAKNESS_MESSAGES: Record<PinWeaknessReason, string> = {
  digits: 'Enter exactly 4 digits.',
  same: 'Do not use the same digit four times.',
  sequence: 'Do not use digits in a row (like 1234 or 4321).',
  mobile: 'Do not use part of your mobile number.'
};

export function pinWeaknessReason(pin: string, mobile?: string): PinWeaknessReason | null {
  if (!/^\d{4}$/.test(pin)) return 'digits';
  if (new Set(pin).size === 1) return 'same';
  let up = true;
  let down = true;
  for (let i = 1; i < 4; i++) {
    const d = pin.charCodeAt(i) - pin.charCodeAt(i - 1);
    up = up && d === 1;
    down = down && d === -1;
  }
  if (up || down) return 'sequence';
  if (mobile && mobile.length >= 4 && (mobile.endsWith(pin) || mobile.startsWith(pin))) return 'mobile';
  return null;
}

export function pinWeakness(pin: string, mobile?: string): string | null {
  const reason = pinWeaknessReason(pin, mobile);
  return reason ? WEAKNESS_MESSAGES[reason] : null;
}

export const PIN_MAX_FAILS = 5;
