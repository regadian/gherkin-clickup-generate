import { GoogleGenAI, Type } from '@google/genai';
import { TestCase, AutomationCode, Attachment, AIConfig, QAPersona } from '../types';

const testCaseSchema = {
  type: Type.OBJECT,
  properties: {
    test_cases: {
      type: Type.ARRAY,
      description: 'An array of test case objects.',
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'A concise, descriptive title for the test case. Do NOT add any prefix like "TC-XXX".'
          },
          description: {
            type: Type.STRING,
            description: "The full test case in Gherkin format. IMPORTANT: You MUST use an explicit newline character ('\\n') to separate each keyword (Feature:, Scenario:, Given, When, Then, And).",
          },
          priority: {
            type: Type.STRING,
            description: 'The priority of the test case. Must be one of: "Urgent", "High", "Medium", "Low".',
          },
        },
        required: ['title', 'description', 'priority'],
      },
    },
  },
  required: ['test_cases'],
};

export const QA_PERSONA_DESCRIPTIONS: Record<QAPersona, { title: string; hint: string; instruction: string }> = {
  'comprehensive': {
    title: 'Standard Senior QA (Balanced)',
    hint: 'Covers positive, negative, validation, edge cases, and permission matrix.',
    instruction: `Focus on comprehensive coverage:
- Positive happy paths
- Negative & invalid inputs
- Edge cases and boundary values
- Permission & role-based access checks
- Meaningful business coverage with zero redundant scenarios.`
  },
  'bdd-outline': {
    title: 'BDD Scenario Outline Specialist',
    hint: 'Heavily optimizes repeated flows into Cucumber Scenario Outlines with Examples tables.',
    instruction: `Focus on BDD & Parameterization:
- Group similar validation cases into "Scenario Outline" with rich "| Examples |" data tables.
- Keep Given/When/Then crisp, reusable, and ready for Cucumber/Playwright test step definitions.
- Eliminate duplicated step wording.`
  },
  'edge-cases-security': {
    title: 'Edge Case & Security/Resilience QA',
    hint: 'Deep focus on boundary limits, race conditions, timeout, injection, and security.',
    instruction: `Focus deeply on Security & Edge Cases:
- Extreme inputs, boundary values, SQL/XSS injection attempts, session timeouts.
- Network disconnection, concurrency, idempotency, and unexpected payload structures.
- Strict error message and status code verifications.`
  },
  'api-backend': {
    title: 'API & Backend Integration QA',
    hint: 'Tests endpoints, headers, status codes, schema contracts, and database states.',
    instruction: `Focus on API and Backend Verification:
- REST/GraphQL request payloads, query parameters, authorization headers.
- HTTP Status code mappings (200, 201, 400, 401, 403, 404, 422, 500).
- Data persistence, idempotency, and asynchronous event handling.`
  },
  'mobile-ui': {
    title: 'Mobile & UI/UX Experience QA',
    hint: 'Focus on touch gestures, screen orientations, network throttling, and UX feedback.',
    instruction: `Focus on Mobile and Responsive UI:
- Multi-viewport layout (Desktop, Tablet, Mobile), orientation changes.
- Loading states, spinners, skeleton loaders, tactile feedback, empty states.
- Offline behavior, slow 3G network simulation, and interruption handling.`
  }
};

function getSystemInstruction(persona: QAPersona = 'comprehensive', customInstructions?: string): string {
  const personaConfig = QA_PERSONA_DESCRIPTIONS[persona] || QA_PERSONA_DESCRIPTIONS.comprehensive;
  
  return `Act as a Senior QA Automation Architect.

Your task is to generate clean, highly organized, and non-redundant Gherkin test cases.

${personaConfig.instruction}

General QA Rules:
- Avoid redundant scenarios.
- Do not repeat identical Given or Preconditions unless necessary.
- Focus on meaningful business coverage, not trivial UI noise.
- Use concise and professional QA language.
- Format:
  Feature: [Feature Name]
  Background: (optional, only if reusable preconditions exist)
  Scenario: [Scenario Title]
  Scenario Outline: (if parameterized)
    Given ...
    When ...
    Then ...
    And ...
    Examples:
      | param | expected |

Tags to include where appropriate:
@positive, @negative, @validation, @edgecase, @security, @smoke, @regression

JSON Output Requirement:
You MUST respond with a JSON object strictly conforming to this schema:
{
  "test_cases": [
    {
      "title": "Concise Descriptive Title (Without TC- prefix)",
      "description": "Full Gherkin text with explicit \\n newlines between Feature, Scenario, Given, When, Then, And",
      "priority": "High" | "Medium" | "Low" | "Urgent"
    }
  ]
}

${customInstructions ? `Additional User Instructions:\n${customInstructions}` : ''}`;
}

/**
 * Generate test cases via DeepSeek API
 */
async function generateViaDeepSeek(
  featureDescription: string,
  config: AIConfig,
  attachments: Attachment[]
): Promise<TestCase[]> {
  const apiKey = config.deepseekApiKey?.trim();
  if (!apiKey) {
    throw new Error('DeepSeek API Key is required. Please provide it in the API Key input.');
  }

  const model = config.deepseekModel || 'deepseek-chat';
  const baseUrl = config.deepseekBaseUrl || 'https://api.deepseek.com';
  const systemPrompt = getSystemInstruction(config.qaPersona, config.customInstructions);

  let userPrompt = `Feature Requirement / Description:\n${featureDescription || 'Generate standard QA test cases based on typical industry best practices for this module.'}`;

  if (attachments && attachments.length > 0) {
    const attachmentSummary = attachments.map((a, idx) => `Attachment #${idx + 1}: ${a.name} (${a.mimeType})`).join('\n');
    userPrompt += `\n\nAttachments Reference:\n${attachmentSummary}\n(Note: Extract test scenarios considering the attached screenshots / specification context).`;
  }

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ];

  // Call through backend proxy /api/ai/deepseek to guarantee CORS compliance
  let rawResponse: any;
  try {
    const response = await fetch('/api/ai/deepseek', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey,
        baseUrl,
        model,
        messages,
        responseFormat: model.includes('reasoner') ? undefined : { type: 'json_object' },
        temperature: model.includes('reasoner') ? undefined : 0.2
      })
    });

    const resJson = await response.json();
    if (!response.ok || !resJson.success) {
      throw new Error(resJson.error || `DeepSeek API returned HTTP ${response.status}`);
    }
    rawResponse = resJson.data;
  } catch (proxyErr: any) {
    // If backend proxy fails or not running, try direct fetch fallback
    console.warn('Backend DeepSeek proxy failed, trying direct endpoint:', proxyErr.message);
    const host = baseUrl.replace(/\/+$/, '');
    const directResp = await fetch(`${host}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages,
        response_format: model.includes('reasoner') ? undefined : { type: 'json_object' },
        temperature: model.includes('reasoner') ? undefined : 0.2
      })
    });
    if (!directResp.ok) {
      const errBody = await directResp.json().catch(() => ({}));
      throw new Error(errBody?.error?.message || `DeepSeek API call failed: HTTP ${directResp.status}`);
    }
    rawResponse = await directResp.json();
  }

  const choice = rawResponse?.choices?.[0];
  const content = choice?.message?.content || '';

  if (!content) {
    throw new Error('DeepSeek returned an empty response. Please check your prompt or API key permissions.');
  }

  return parseTestCasesJson(content);
}

/**
 * Generate test cases via Google Gemini
 */
async function generateViaGemini(
  featureDescription: string,
  config: AIConfig,
  attachments: Attachment[]
): Promise<TestCase[]> {
  const apiKey = config.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('Gemini API Key is required. Please provide it in the API Key input.');
  }

  const ai = new GoogleGenAI({ apiKey });
  const contentParts: any[] = [];
  const systemPrompt = getSystemInstruction(config.qaPersona, config.customInstructions);

  if (featureDescription) {
    contentParts.push({ text: `Feature Details & Specifications:\n${featureDescription}` });
  } else {
    contentParts.push({ text: 'Generate test cases based on the provided attachments and specifications.' });
  }

  // Add all attachments to prompt
  if (attachments && attachments.length > 0) {
    attachments.forEach(att => {
      contentParts.push({
        inlineData: {
          mimeType: att.mimeType,
          data: att.data,
        }
      });
    });
  }

  const modelName = config.geminiModel || 'gemini-2.5-flash';

  const response = await ai.models.generateContent({
    model: modelName,
    contents: { parts: contentParts },
    config: {
      systemInstruction: systemPrompt,
      responseMimeType: 'application/json',
      responseSchema: testCaseSchema,
    },
  });

  const rawText = response.text?.trim() || '';
  return parseTestCasesJson(rawText);
}

/**
 * Generate test cases via Anthropic Claude API
 */
async function generateViaClaude(
  featureDescription: string,
  config: AIConfig,
  attachments: Attachment[]
): Promise<TestCase[]> {
  const apiKey = config.claudeApiKey?.trim();
  if (!apiKey) {
    throw new Error('Claude API Key is required. Please provide it in the API Key input.');
  }

  const model = config.claudeModel || 'claude-sonnet-4-20250514';
  const baseUrl = config.claudeBaseUrl || 'https://api.anthropic.com';
  const systemPrompt = `${getSystemInstruction(config.qaPersona, config.customInstructions)}

IMPORTANT: Return ONLY raw valid JSON without any introductory text, explanation, or markdown fences.`;

  const contentBlocks: any[] = [];
  const supportedImageTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
  const nonImageSummaries: string[] = [];

  if (attachments && attachments.length > 0) {
    attachments.forEach((att, idx) => {
      if (supportedImageTypes.has(att.mimeType)) {
        contentBlocks.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: att.mimeType,
            data: att.data
          }
        });
      } else {
        nonImageSummaries.push(`Attachment #${idx + 1}: ${att.name} (${att.mimeType})`);
      }
    });
  }

  let textPrompt = `Feature Requirement / Description:\n${featureDescription || 'Generate standard QA test cases based on the provided screenshots and typical industry best practices.'}`;
  if (nonImageSummaries.length > 0) {
    textPrompt += `\n\nAdditional Attachments:\n${nonImageSummaries.join('\n')}`;
  }
  contentBlocks.push({ type: 'text', text: textPrompt });

  const response = await fetch('/api/ai/claude', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      apiKey,
      baseUrl,
      model,
      system: systemPrompt,
      messages: [{ role: 'user', content: contentBlocks }],
      maxTokens: 8192,
      temperature: 0.2
    })
  });

  const resJson = await response.json();
  if (!response.ok || !resJson.success) {
    throw new Error(resJson.error || `Claude API returned HTTP ${response.status}`);
  }

  const blocks = resJson.data?.content;
  const content = Array.isArray(blocks)
    ? blocks.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n')
    : '';

  if (!content) {
    throw new Error('Claude returned an empty response. Please check your prompt or API key permissions.');
  }

  return parseTestCasesJson(content);
}

/**
 * Unified Parser for Test Cases JSON
 */
function parseTestCasesJson(jsonString: string): TestCase[] {
  let cleaned = jsonString.trim();

  // Strip markdown code fences if model returned ```json ... ```
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  }

  // Fallback: extract outermost JSON object if model prepended/appended text
  if (!cleaned.startsWith('{') && !cleaned.startsWith('[')) {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1);
    }
  }

  try {
    const parsed = JSON.parse(cleaned);
    const list = parsed.test_cases || parsed.testCases || (Array.isArray(parsed) ? parsed : []);

    if (!Array.isArray(list) || list.length === 0) {
      throw new Error('Invalid JSON structure: missing "test_cases" array.');
    }

    return list
      .filter((tc: any) => tc.title && tc.description)
      .map((tc: any) => ({
        title: String(tc.title).trim(),
        description: typeof tc.description === 'string'
          ? tc.description.replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim()
          : String(tc.description),
        priority: normalizePriority(tc.priority)
      }));
  } catch (err: any) {
    console.error('Failed to parse AI response JSON:', cleaned, err);
    throw new Error(`Gagal mem-parsing format respon AI: ${err.message || 'JSON tidak valid'}. Silakan coba generate ulang.`);
  }
}

function normalizePriority(p: any): 'High' | 'Medium' | 'Low' | 'Urgent' {
  const val = String(p || '').toLowerCase();
  if (val.includes('urg')) return 'Urgent';
  if (val.includes('high')) return 'High';
  if (val.includes('low')) return 'Low';
  return 'Medium';
}

/**
 * Master Test Case Generation Router
 */
export async function generateTestCases(
  prompt: string,
  config: AIConfig,
  attachments: Attachment[] = []
): Promise<TestCase[]> {
  if (config.provider === 'deepseek') {
    return generateViaDeepSeek(prompt, config, attachments);
  }
  if (config.provider === 'claude') {
    return generateViaClaude(prompt, config, attachments);
  }
  return generateViaGemini(prompt, config, attachments);
}

/**
 * Test Connection & Validate API Key
 */
export async function validateAIConnection(config: AIConfig): Promise<{ valid: boolean; latencyMs?: number; error?: string }> {
  try {
    const apiKey =
      config.provider === 'deepseek'
        ? config.deepseekApiKey
        : config.provider === 'claude'
          ? config.claudeApiKey
          : config.geminiApiKey;

    const baseUrl =
      config.provider === 'deepseek'
        ? config.deepseekBaseUrl
        : config.provider === 'claude'
          ? config.claudeBaseUrl
          : undefined;

    const model =
      config.provider === 'deepseek'
        ? config.deepseekModel
        : config.provider === 'claude'
          ? config.claudeModel
          : config.geminiModel;

    const response = await fetch('/api/ai/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: config.provider,
        apiKey,
        baseUrl,
        model
      })
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      return { valid: false, error: data.error || `HTTP ${response.status}` };
    }
    return { valid: true, latencyMs: data.latencyMs };
  } catch (err: any) {
    return { valid: false, error: err.message || 'Validation request failed' };
  }
}

/**
 * Generate Playwright Automation Code
 */
export async function generateAutomationCode(
  gherkinScenarios: string,
  config: AIConfig,
  context: { pageObject: string; stepDefinition: string; helper: string }
): Promise<AutomationCode> {
  const prompt = `
**GHERKIN SCENARIOS:**
${gherkinScenarios}

---
**EXAMPLE PAGE OBJECT PATTERN:**
${context.pageObject || '// Standard Playwright Page Object Model'}

---
**EXAMPLE STEP DEFINITION PATTERN:**
${context.stepDefinition || '// Standard Cucumber-JS / Playwright Steps'}

---
**INSTRUCTIONS:**
Generate production-ready TypeScript Playwright automation code matching these patterns.
Respond with a JSON object:
{
  "pageObject": "complete TypeScript page object class code",
  "stepDefinition": "complete TypeScript step definition implementation"
}`;

  if (config.provider === 'deepseek') {
    const apiKey = config.deepseekApiKey?.trim();
    if (!apiKey) throw new Error('DeepSeek API Key is required');

    const res = await fetch('/api/ai/deepseek', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey,
        baseUrl: config.deepseekBaseUrl,
        model: config.deepseekModel || 'deepseek-chat',
        messages: [
          { role: 'system', content: 'You are an expert Senior Automation Engineer. Respond ONLY with valid JSON containing pageObject and stepDefinition keys.' },
          { role: 'user', content: prompt }
        ],
        responseFormat: { type: 'json_object' }
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to generate automation code');
    const parsed = JSON.parse(data.data.choices[0].message.content);
    return {
      pageObject: parsed.pageObject || parsed.page_object_code || '',
      stepDefinition: parsed.stepDefinition || parsed.step_definition_code || ''
    };
  } else if (config.provider === 'claude') {
    const apiKey = config.claudeApiKey?.trim();
    if (!apiKey) throw new Error('Claude API Key is required');

    const res = await fetch('/api/ai/claude', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey,
        baseUrl: config.claudeBaseUrl,
        model: config.claudeModel || 'claude-sonnet-4-20250514',
        system: 'You are an expert Senior Automation Engineer. Respond ONLY with raw valid JSON containing pageObject and stepDefinition keys.',
        messages: [{ role: 'user', content: prompt }],
        maxTokens: 8192
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Failed to generate automation code');
    const rawText = (data.data?.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n');
    const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    return {
      pageObject: parsed.pageObject || parsed.page_object_code || '',
      stepDefinition: parsed.stepDefinition || parsed.step_definition_code || ''
    };
  } else {
    const apiKey = config.geminiApiKey?.trim();
    if (!apiKey) throw new Error('Gemini API Key is required');
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: config.geminiModel || 'gemini-2.5-pro',
      contents: { parts: [{ text: prompt }] },
      config: {
        systemInstruction: "You are an expert Senior Automation Engineer. Respond in JSON with pageObject and stepDefinition keys.",
        responseMimeType: "application/json",
      },
    });
    const parsed = JSON.parse(response.text || '{}');
    return {
      pageObject: parsed.pageObject || parsed.page_object_code || '',
      stepDefinition: parsed.stepDefinition || parsed.step_definition_code || ''
    };
  }
}
