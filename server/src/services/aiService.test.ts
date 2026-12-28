import { describe, expect, it } from 'vitest';
import {
  buildAggregatedDepartmentSummary,
  buildSystemPrompt,
  redactPII,
} from './aiService.js';

describe('aiService privacy controls', () => {
  it('redacts emails and phone numbers', () => {
    const out = redactPII('Check salary for john.doe@example.com or +92 300 1234567');
    expect(out).not.toContain('john.doe@example.com');
    expect(out).not.toContain('1234567');
    expect(out).toContain('[REDACTED_EMAIL]');
    expect(out).toContain('[REDACTED_PHONE]');
  });

  it('groups departments with fewer than 3 employees into Other', () => {
    const summary = buildAggregatedDepartmentSummary([
      { department: 'Engineering', basicSalary: 100000 },
      { department: 'Engineering', basicSalary: 120000 },
      { department: 'Engineering', basicSalary: 110000 },
      { department: 'Legal', basicSalary: 200000 },
      { department: 'HR', basicSalary: 90000 },
    ]);

    expect(summary).toHaveLength(2);
    expect(summary.find((d) => d.department === 'Engineering')?.employeeCount).toBe(3);
    expect(summary.find((d) => d.department === 'Other')?.employeeCount).toBe(2);
    expect(summary.find((d) => d.department === 'Legal')).toBeUndefined();
  });

  it('builds a system prompt with no personal data fields', () => {
    const prompt = buildSystemPrompt({
      month: '2026-12',
      currency: 'PKR',
      totalActiveEmployees: 5,
      totalPayrollNet: '500000.00',
      totalBasicSalary: '450000.00',
      totalBonuses: '60000.00',
      totalDeductions: '10000.00',
      paidAmount: '200000.00',
      pendingAmount: '300000.00',
      departments: [],
    });
    expect(prompt).toContain('no personal data');
    expect(prompt).toContain('500000.00');
  });
});
