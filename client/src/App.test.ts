import { describe, expect, it } from 'vitest';

describe('client smoke check', () => {
  it('supports basic assertions', () => {
    expect('PayLedger').toBe('PayLedger');
  });
});
