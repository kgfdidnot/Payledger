import { describe, expect, it } from 'vitest';
import {
  calculatePayrollTotals,
  canTransitionPayrollStatus,
  escapeCsvCell,
} from './payrollMath.js';

describe('calculatePayrollTotals', () => {
  it('computes exact decimal totals without float drift', () => {
    const result = calculatePayrollTotals({
      basic: '1000.10',
      allowances: ['0.20', '50.00'],
      bonuses: ['25.05'],
      deductions: ['75.35'],
    });

    expect(result.gross).toBe('1075.35');
    expect(result.net).toBe('1000.00');
  });

  it('rejects negative net salary', () => {
    expect(() =>
      calculatePayrollTotals({
        basic: '1000',
        allowances: [],
        bonuses: [],
        deductions: ['1500'],
      })
    ).toThrow('Net salary cannot be negative');
  });
});

describe('canTransitionPayrollStatus', () => {
  it('allows only Pending -> Paid or Cancelled', () => {
    expect(canTransitionPayrollStatus('Pending', 'Paid')).toBe(true);
    expect(canTransitionPayrollStatus('Pending', 'Cancelled')).toBe(true);
    expect(canTransitionPayrollStatus('Paid', 'Cancelled')).toBe(false);
    expect(canTransitionPayrollStatus('Cancelled', 'Paid')).toBe(false);
    expect(canTransitionPayrollStatus('Paid', 'Pending')).toBe(false);
  });
});

describe('escapeCsvCell', () => {
  it('escapes formula injection payloads while keeping numbers numeric', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+1+1')).toBe("'+1+1");
    expect(escapeCsvCell('@cmd')).toBe("'@cmd");
    expect(escapeCsvCell('-100')).toBe('-100');
    expect(escapeCsvCell(1234.56)).toBe('1234.56');
  });
});
