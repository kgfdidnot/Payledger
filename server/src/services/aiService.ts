import { Decimal } from 'decimal.js';

export interface DepartmentEmployeeInput {
  department: string;
  basicSalary: string | number;
  netSalary?: string | number;
}

export interface AggregatedDepartmentSummary {
  department: string;
  employeeCount: number;
  totalBasicSalary: string;
  averageBasicSalary: string;
}

export interface AggregatedPayrollContext {
  month: string;
  currency: string;
  totalActiveEmployees: number;
  totalPayrollNet: string;
  totalBasicSalary: string;
  totalBonuses: string;
  totalDeductions: string;
  paidAmount: string;
  pendingAmount: string;
  departments: AggregatedDepartmentSummary[];
}

/**
 * Redacts email addresses and phone numbers from user questions before sending to the AI provider.
 */
export function redactPII(input: string): string {
  return input
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/(?:\+?\d[\d\s\-()]{6,}\d)/g, '[REDACTED_PHONE]');
}

/**
 * Groups departments with fewer than 3 employees into "Other" so individual salaries are never exposed.
 */
export function buildAggregatedDepartmentSummary(
  rows: DepartmentEmployeeInput[]
): AggregatedDepartmentSummary[] {
  const buckets = new Map<string, { count: number; totalBasic: Decimal }>();

  for (const row of rows) {
    const key = row.department.trim() || 'Other';
    const current = buckets.get(key) ?? { count: 0, totalBasic: new Decimal(0) };
    current.count += 1;
    current.totalBasic = current.totalBasic.plus(new Decimal(row.basicSalary));
    buckets.set(key, current);
  }

  const result: AggregatedDepartmentSummary[] = [];
  let otherCount = 0;
  let otherTotal = new Decimal(0);

  for (const [dept, data] of buckets.entries()) {
    if (data.count < 3) {
      otherCount += data.count;
      otherTotal = otherTotal.plus(data.totalBasic);
    } else {
      result.push({
        department: dept,
        employeeCount: data.count,
        totalBasicSalary: data.totalBasic.toFixed(2),
        averageBasicSalary: data.totalBasic.div(data.count).toFixed(2),
      });
    }
  }

  if (otherCount > 0) {
    result.push({
      department: 'Other',
      employeeCount: otherCount,
      totalBasicSalary: otherTotal.toFixed(2),
      averageBasicSalary: otherTotal.div(otherCount).toFixed(2),
    });
  }

  return result.sort((a, b) => Number(b.totalBasicSalary) - Number(a.totalBasicSalary));
}

export function buildSystemPrompt(context: AggregatedPayrollContext): string {
  return [
    'You are the PayLedger AI Payroll Assistant.',
    'Answer strictly using the aggregated organization metrics provided below.',
    'Never invent numbers. If data is missing for the question, state that clearly.',
    'Never ask for or output personal information such as names, emails, phone numbers, or employee IDs.',
    'Explain formulas clearly: Gross = Basic + Allowances + Bonuses; Net = Gross - Deductions.',
    '',
    'Aggregated Payroll Context (JSON, no personal data):',
    JSON.stringify(context),
  ].join('\n');
}

export async function askOpenRouter(params: {
  question: string;
  context: AggregatedPayrollContext;
  apiKey?: string;
  model?: string;
}): Promise<{ reply: string; model: string }> {
  const apiKey = params.apiKey ?? process.env.OPENROUTER_API_KEY;
  const model = params.model ?? process.env.OPENROUTER_MODEL ?? 'nvidia/nemotron-3-ultra-550b-a55b:free';

  if (!apiKey) {
    throw new Error('OPENROUTER_API_KEY is not configured on the server');
  }

  const sanitizedQuestion = redactPII(params.question);
  const systemPrompt = buildSystemPrompt(params.context);

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
      'X-Title': 'PayLedger',
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: sanitizedQuestion },
      ],
      stream: false,
    }),
  });

  if (!response.ok) {
    let detail = `OpenRouter request failed with status ${response.status}`;
    try {
      const errJson = (await response.json()) as { error?: { message?: string } };
      if (errJson.error?.message) {
        detail = `OpenRouter (${response.status}): ${errJson.error.message}`;
      }
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const reply = data.choices?.[0]?.message?.content?.trim();
  if (!reply) {
    throw new Error('OpenRouter returned an empty response');
  }

  return { reply, model };
}
