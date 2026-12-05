import type { Permission, Role } from './types.js';

export const ALL_PERMISSIONS: Permission[] = [
  'pos.sell',
  'pos.discount.item',
  'pos.discount.bill',
  'pos.discount.override',
  'pos.hold_resume',
  'pos.invoice.generate',
  'pos.return.process',
  'pos.history.view',
  'inventory.view',
  'inventory.manage',
  'inventory.adjust',
  'inventory.approve',
  'inventory.stock_count',
  'inventory.labels',
  'services.manage',
  'customers.manage',
  'suppliers.manage',
  'cash.shift',
  'cash.expenses',
  'reports.view',
  'reports.export',
  'users.manage',
  'settings.manage',
  'backup.manage',
  'sync.manage',
  'audit.view',
];

export const DEFAULT_ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  SUPER_ADMIN: [...ALL_PERMISSIONS],
  SUPERVISOR: [
    'pos.sell',
    'pos.discount.item',
    'pos.discount.bill',
    'pos.discount.override',
    'pos.hold_resume',
    'pos.invoice.generate',
    'pos.return.process',
    'pos.history.view',
    'inventory.view',
    'inventory.manage',
    'inventory.adjust',
    'inventory.approve',
    'inventory.stock_count',
    'inventory.labels',
    'services.manage',
    'customers.manage',
    'suppliers.manage',
    'cash.shift',
    'cash.expenses',
    'reports.view',
    'reports.export',
  ],
  CASHIER: [
    'pos.sell',
    'pos.discount.item',
    'pos.discount.bill',
    'pos.hold_resume',
    'pos.invoice.generate',
    'pos.history.view',
    'inventory.view',
    'cash.shift',
  ],
};

export function hasPermission(
  role: Role,
  grantedPermissions: Permission[],
  required: Permission
): boolean {
  if (role === 'SUPER_ADMIN') return true;
  return grantedPermissions.includes(required);
}

export function requiresDiscountApproval(
  role: Role,
  effectiveDiscountPercent: number,
  cashierMaxDiscountPercent: number
): boolean {
  if (role === 'SUPER_ADMIN' || role === 'SUPERVISOR') return false;
  return effectiveDiscountPercent > cashierMaxDiscountPercent;
}
