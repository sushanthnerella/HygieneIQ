export interface NavItem { href: string; label: string; roles: string[]; feature?: string; }
const manage = ['owner', 'manager'];
export const NAV: { group: string; items: NavItem[] }[] = [
  { group: 'Service', items: [
    { href: '/app', label: 'Today', roles: ['owner', 'manager', 'cashier'] },
    { href: '/app/floor', label: 'Tables', roles: ['owner', 'manager', 'cashier'] },
    { href: '/app/bills', label: 'Bills', roles: ['owner', 'manager', 'cashier'] },
    { href: '/app/closing', label: 'Daily closing', roles: ['owner', 'manager', 'cashier'] },
    { href: '/app/feedback', label: 'Feedback', roles: manage },
    { href: '/app/menu', label: 'Menu', roles: ['owner', 'manager', 'cashier'] },
  ] },
  { group: 'Back of house', items: [
    { href: '/app/inventory', label: 'Stock', roles: manage, feature: 'inventory' },
    { href: '/app/compliance', label: 'Food safety', roles: [...manage, 'consultant'], feature: 'compliance' },
    { href: '/app/cameras', label: 'Cameras', roles: [...manage, 'consultant'], feature: 'cameras' },
    { href: '/app/staff', label: 'Staff', roles: manage, feature: 'staff' },
  ] },
  { group: 'Grow', items: [
    { href: '/app/insights', label: 'Insights', roles: manage, feature: 'ai' },
    { href: '/app/marketing', label: 'Marketing', roles: manage, feature: 'marketing' },
    { href: '/app/reports', label: 'Reports', roles: manage },
  ] },
  { group: 'Manage', items: [
    { href: '/app/setup', label: 'Tables and QR codes', roles: manage },
    { href: '/app/messages', label: 'Messages', roles: ['owner', 'manager', 'cashier'] },
    { href: '/app/audit', label: 'Audit log', roles: manage },
    { href: '/app/move', label: 'Move to a local PC', roles: ['owner'] },
    { href: '/app/settings', label: 'Settings', roles: manage },
  ] },
];
