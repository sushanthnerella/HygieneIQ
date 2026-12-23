/** All money is integer paise. */
export function formatPaise(paise: number): string {
  const whole = paise % 100 === 0;
  return `${paise < 0 ? '-' : ''}₹${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}
export const fixed2 = (paise: number) => (paise / 100).toFixed(2);
export const rupees = (v: string | number) => Math.round(Number(v) * 100);
export const bp = (amount: number, basisPoints: number) => Math.round((amount * basisPoints) / 10_000);
