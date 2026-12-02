import { TestCase, AutomationCode, Attachment } from "../types";
import { parseApiJsonResponse } from "./httpUtils";

export async function generateTestCases(
  featureDescription: string,
  apiKey: string,
  attachments: Attachment[]
): Promise<TestCase[]> {
  const systemInstruction = `Act as a Senior QA Engineer.

Generate Gherkin test cases based on the provided requirement.

Rules:
- STRICT THIRD-PERSON POV ONLY: Always use third-person point of view ("User", "Admin", "the system", etc.) in Given/When/Then/And steps. NEVER use first-person pronouns ("I", "my", "me", "we", "our"). Example: "Given User is logged in", "When User clicks Save", "Then the system saves the record".
- Avoid redundant scenarios.
- Do not repeat identical Given or Preconditions unless necessary.
- Combine similar validations into Scenario Outline when applicable.
- Focus on meaningful business coverage, not duplicate UI actions.
- Use concise and professional QA language.
- Cover:
  - Positive scenarios
  - Negative scenarios
  - Validation scenarios
  - Edge cases
  - Permission/access cases (if relevant)
- Avoid over-detailing simple UI interactions.
- Prioritize maintainability and readability.
- Use clear tags when appropriate:
  @positive
  @negative
  @validation
  @permission
  @edgecase

Format:
Feature:
Background: (only if reusable)
Scenario:
Scenario Outline:
  Given User ...
  When User ...
  Then the system ...

Output must:
- Be structured
- Be non-redundant
- Be optimized for automation readiness
- Follow best practices for scalable QA documentation

Additional Rules:
- Never create multiple scenarios with the same business objective.
- Merge repetitive flows into one scenario.
- Avoid testing the same validation in different wording.
- Prefer parameterization over duplicated scenarios.
- Each scenario must have unique coverage value.

Respond ONLY with a JSON object following the provided schema.`;

  const response = await fetch('/api/ai/gemini/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      apiKey: apiKey?.trim() || undefined,
      model: 'gemini-4-hydrogen',
      featureDescription,
      attachments,
      systemInstruction,
    }),
  });

  const data = await parseApiJsonResponse(response, '/api/ai/gemini/generate');
  if (!response.ok || !data.success) {
    throw new Error(data.error || `Gemini API request failed (HTTP ${response.status})`);
  }

  try {
    const jsonString = (data.text || '').trim();
    const parsed = JSON.parse(jsonString);
    if (parsed.test_cases && Array.isArray(parsed.test_cases)) {
      return parsed.test_cases
        .filter((tc: any) => tc.title && tc.description && tc.priority)
        .map((tc: any) => ({
          ...tc,
          description:
            typeof tc.description === 'string'
              ? tc.description.replace(/\\n/g, '\n').replace(/\r\n/g, '\n')
              : tc.description,
        }));
    }
    throw new Error("Invalid JSON structure received from API.");
  } catch {
    throw new Error("Could not parse the generated test cases. The API might have returned an unexpected format.");
  }
}

export async function generateAutomationCode(
  gherkinScenarios: string,
  apiKey: string,
  context: { pageObject: string; stepDefinition: string; helper: string }
): Promise<AutomationCode> {
  const prompt = `
**GHERKIN SCENARIOS:**
${gherkinScenarios}

---

**EXAMPLE PAGE OBJECT CODE:**
${context.pageObject || '// No example provided.'}

---

**EXAMPLE STEP DEFINITION CODE:**
${context.stepDefinition || '// No example provided.'}

---

**INSTRUCTIONS:**
Generate Playwright automation code matching these patterns.
  `;

  const response = await fetch('/api/ai/gemini/automation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      apiKey: apiKey?.trim() || undefined,
      model: 'gemini-4-hydrogen',
      prompt,
    }),
  });

  const data = await parseApiJsonResponse(response, '/api/ai/gemini/automation');
  if (!response.ok || !data.success) {
    throw new Error(data.error || `Gemini API request failed (HTTP ${response.status})`);
  }

  return JSON.parse(data.text || '{}');
}
