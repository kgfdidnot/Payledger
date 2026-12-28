import { Decimal } from 'decimal.js';

export interface PayrollTotals {
  basic: string;
  allowances: string;
  bonuses: string;
  deductions: string;
  gross: string;
  net: string;
}

/**
 * Computes payroll totals using exact decimal arithmetic (never JS floats).
 * Throws if net salary would be negative.
 */
export function calculatePayrollTotals(input: {
  basic: string | number;
  allowances: Array<string | number>;
  bonuses: Array<string | number>;
  deductions: Array<string | number>;
}): PayrollTotals {
  const basic = new Decimal(input.basic);
  if (basic.isNegative()) {
    throw new Error('Basic salary cannot be negative');
  }

  const sumList = (items: Array<string | number>) =>
    items.reduce((acc, v) => acc.plus(new Decimal(v)), new Decimal(0));

  const allowances = sumList(input.allowances);
  const bonuses = sumList(input.bonuses);
  const deductions = sumList(input.deductions);

  const gross = basic.plus(allowances).plus(bonuses);
  const net = gross.minus(deductions);

  if (net.isNegative()) {
    throw new Error('Net salary cannot be negative');
  }

  return {
    basic: basic.toFixed(2),
    allowances: allowances.toFixed(2),
    bonuses: bonuses.toFixed(2),
    deductions: deductions.toFixed(2),
    gross: gross.toFixed(2),
    net: net.toFixed(2),
  };
}

export type PayrollStatus = 'Pending' | 'Paid' | 'Cancelled';

export function canTransitionPayrollStatus(
  from: PayrollStatus,
  to: PayrollStatus
): boolean {
  return from === 'Pending' && (to === 'Paid' || to === 'Cancelled');
}

/**
 * Escapes CSV cells starting with =, +, -, or @ to prevent spreadsheet formula injection.
 * Keeps real numeric values unescaped as numbers.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  const str = String(value);
  const isPureNumber = /^-?\d+(\.\d+)?$/.test(str.trim());
  const needsFormulaGuard = !isPureNumber && /^[=+\-@\t\r]/.test(str);
  const safe = needsFormulaGuard ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
