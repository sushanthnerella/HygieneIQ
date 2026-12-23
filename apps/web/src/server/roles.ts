import type { Role } from './ctx';
export const OWNER: readonly Role[] = ['owner'];
export const MANAGE: readonly Role[] = ['owner', 'manager'];
export const CASH: readonly Role[] = ['owner', 'manager', 'cashier'];
export const FLOOR: readonly Role[] = ['owner', 'manager', 'cashier', 'waiter'];
export const KITCHEN: readonly Role[] = ['owner', 'manager', 'kitchen'];
export const COMPLY: readonly Role[] = ['owner', 'manager', 'consultant'];
export const ANY: readonly Role[] = ['owner', 'manager', 'cashier', 'waiter', 'kitchen', 'consultant'];
