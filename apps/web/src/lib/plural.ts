/** "1 days" reads badly. Covers the counted words this app uses in English. */
export const singular = (s: string) => s.replace(/\b1 (day|bill|guest|waiter|check|table|rating|seat|request|checklist|task|item|customer|coupon|order|correction|call)s\b/g, '1 $1');
