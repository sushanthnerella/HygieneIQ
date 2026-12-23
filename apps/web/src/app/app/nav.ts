export interface NavItem { href: string; label: string; roles: string[]; feature?: string; }
const manage = ['owner', 'manager'];
export const NAV: { group: string; items: NavItem[] }[] = [
  { group: 'Service', items: [
    { href: '/app/floor', label: 'Tables', roles: ['owner', 'manager', 'cashier'] },
    { href: '/app/menu', label: 'Menu', roles: ['owner', 'manager', 'cashier'] },
  ] },
  { group: 'Back of house', items: [
    { href: '/app/staff', label: 'Staff', roles: manage, feature: 'staff' },
  ] },
  { group: 'Manage', items: [
    { href: '/app/setup', label: 'Tables and QR codes', roles: manage },
    { href: '/app/messages', label: 'Messages', roles: ['owner', 'manager', 'cashier'] },
    { href: '/app/audit', label: 'Audit log', roles: manage },
    { href: '/app/settings', label: 'Settings', roles: manage },
  ] },
];
