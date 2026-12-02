import express from 'express';
import path from 'path';
import cors from 'cors';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';

function createGeminiClient(overrideApiKey?: string): GoogleGenAI {
  const apiKey = (overrideApiKey && overrideApiKey.trim()) || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets or provide a key.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const ALLOWED_GEMINI_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
]);

function normalizeGeminiModel(rawModel?: unknown): string {
  const trimmed = typeof rawModel === 'string' ? rawModel.trim() : '';
  if (!trimmed) return 'gemini-4-hydrogen';
  const normalized = trimmed.replace(/^models\//, '');
  if (ALLOWED_GEMINI_MODELS.has(normalized)) {
    return normalized;
  }
  // Automatically migrate retired / deprecated / legacy model names
  return 'gemini-4-hydrogen';
}

const geminiTestCaseSchema = {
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
            description: 'A concise, descriptive title for the test case. Do NOT add any prefix like "TC-XXX".',
          },
          description: {
            type: Type.STRING,
            description:
              "The full test case in Gherkin format using strict third-person POV (e.g., 'Given User ...', 'When User ...', 'Then the system ...' — never use first-person 'I' or 'my'). IMPORTANT: You MUST use an explicit newline character ('\\n') to separate each keyword (Feature:, Scenario:, Given, When, Then, And).",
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

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  // Helper: Validate external AI endpoint URL against SSRF targets
  function validateExternalAiUrl(rawUrl: string | undefined, defaultUrl: string): string {
    const candidate = (rawUrl && rawUrl.trim()) ? rawUrl.trim() : defaultUrl;
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      throw new Error('Invalid Base URL format.');
    }
    if (parsed.protocol !== 'https:') {
      throw new Error('Base URL must use HTTPS.');
    }
    const hostname = parsed.hostname.toLowerCase();
    const blockedHosts = ['localhost', '0.0.0.0', '::1', '[::1]', 'metadata.google.internal'];
    if (blockedHosts.includes(hostname)) {
      throw new Error('Base URL host is not allowed.');
    }
    // Block private IPv4 and link-local ranges
    if (
      /^127\./.test(hostname) ||
      /^10\./.test(hostname) ||
      /^192\.168\./.test(hostname) ||
      /^169\.254\./.test(hostname) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname) ||
      /^fc00:/i.test(hostname) ||
      /^fe80:/i.test(hostname)
    ) {
      throw new Error('Private or internal network addresses are not allowed.');
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  }

  class HulyConfigError extends Error {
    statusCode: number;
    constructor(message: string, statusCode = 400) {
      super(message);
      this.name = 'HulyConfigError';
      this.statusCode = statusCode;
    }
  }

  // Helper: Normalize Huly URL to origin and pre-check /config.json before calling @hcengineering/api-client
  async function resolveAndVerifyHulyOrigin(rawServerUrl: string): Promise<string> {
    if (!rawServerUrl || !rawServerUrl.trim()) {
      throw new HulyConfigError('Huly Server URL wajib diisi (contoh: https://huly.assetfindr.com).', 400);
    }

    let candidate = rawServerUrl.trim();
    if (!/^https?:\/\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    }

    let validated: string;
    try {
      validated = validateExternalAiUrl(candidate, '');
    } catch (urlErr: any) {
      throw new HulyConfigError(urlErr.message || 'Huly Server URL tidak valid.', 400);
    }

    let hulyOrigin = new URL(validated).origin;

    // Follow at most 2 SSRF-validated redirects on /config.json
    for (let attempt = 0; attempt < 3; attempt++) {
      const configUrl = `${hulyOrigin}/config.json`;
      let response: Response;
      try {
        response = await fetch(configUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          redirect: 'manual',
          signal: AbortSignal.timeout(10000),
        });
      } catch (netErr: any) {
        throw new HulyConfigError(
          `Tidak dapat menjangkau server Huly di ${hulyOrigin} (${netErr?.message || 'network error'}). Pastikan URL server benar dan dapat diakses.`,
          400
        );
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (location) {
          try {
            const nextUrl = new URL(location, hulyOrigin).toString();
            const safeNext = validateExternalAiUrl(nextUrl, '');
            hulyOrigin = new URL(safeNext).origin;
            continue;
          } catch (redirErr: any) {
            throw new HulyConfigError(
              `Server Huly (${hulyOrigin}) mengalihkan koneksi ke tujuan yang tidak valid: ${redirErr?.message || 'invalid redirect'}.`,
              400
            );
          }
        }
      }

      if (!response.ok) {
        if (hulyOrigin === 'https://huly.app' || response.status === 403 || response.status === 503) {
          throw new HulyConfigError(
            `Server Huly (${hulyOrigin}) memblokir koneksi langsung dari backend (HTTP ${response.status} / proteksi Cloudflare). Gunakan URL instance Huly self-hosted Anda (misal https://huly.assetfindr.com) atau unduh script "import-huly.js" untuk dijalankan dari terminal lokal.`,
            400
          );
        }
        throw new HulyConfigError(
          `Gagal mengambil konfigurasi Huly dari ${configUrl} (HTTP ${response.status} ${response.statusText}). Pastikan URL mengarah ke root server Huly yang valid.`,
          400
        );
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const bodyText = await response.text().catch(() => '');
      try {
        JSON.parse(bodyText);
      } catch {
        throw new HulyConfigError(
          `Endpoint ${configUrl} tidak mengembalikan JSON valid (${contentType || 'unknown content-type'}). Pastikan Huly Server URL mengarah ke root host Huly (contoh: https://huly.assetfindr.com).`,
          400
        );
      }

      return hulyOrigin;
    }

    throw new HulyConfigError(`Terlalu banyak pengalihan (redirect) saat mengakses ${hulyOrigin}/config.json.`, 400);
  }

  // API Route: DeepSeek AI Proxy
  app.post('/api/ai/deepseek', async (req, res) => {
    const { apiKey, baseUrl, model, messages, responseFormat, temperature } = req.body;

    if (!apiKey || typeof apiKey !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'DeepSeek API Key is required.'
      });
    }

    let host: string;
    try {
      host = validateExternalAiUrl(baseUrl, 'https://api.deepseek.com');
    } catch (urlErr: any) {
      return res.status(400).json({ success: false, error: urlErr.message });
    }
    const url = `${host}/chat/completions`;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey.trim()}`
        },
        body: JSON.stringify({
          model: model || 'deepseek-chat',
          messages: messages || [],
          response_format: responseFormat || undefined,
          temperature: typeof temperature === 'number' ? temperature : 0.3
        })
      });

      const data: any = await response.json();

      if (!response.ok) {
        const errorMsg = data?.error?.message || `DeepSeek API returned HTTP ${response.status}: ${JSON.stringify(data)}`;
        return res.status(response.status).json({
          success: false,
          error: errorMsg
        });
      }

      return res.json({
        success: true,
        data
      });
    } catch (err: any) {
      console.error('DeepSeek proxy error:', err);
      return res.status(500).json({
        success: false,
        error: err.message || 'Failed to connect to DeepSeek API endpoint'
      });
    }
  });

  // API Route: Anthropic Claude AI Proxy
  app.post('/api/ai/claude', async (req, res) => {
    const { apiKey, baseUrl, model, system, messages, maxTokens, temperature } = req.body;

    if (!apiKey || typeof apiKey !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Claude API Key is required.'
      });
    }

    let host: string;
    try {
      host = validateExternalAiUrl(baseUrl, 'https://api.anthropic.com');
    } catch (urlErr: any) {
      return res.status(400).json({ success: false, error: urlErr.message });
    }
    const url = `${host}/v1/messages`;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey.trim(),
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: model || 'claude-sonnet-4-20250514',
          max_tokens: typeof maxTokens === 'number' ? maxTokens : 8192,
          system: system || undefined,
          messages: messages || [],
          temperature: typeof temperature === 'number' ? temperature : 0.2
        })
      });

      const data: any = await response.json();

      if (!response.ok) {
        const errorMsg = data?.error?.message || `Claude API returned HTTP ${response.status}: ${JSON.stringify(data)}`;
        return res.status(response.status).json({
          success: false,
          error: errorMsg
        });
      }

      return res.json({
        success: true,
        data
      });
    } catch (err: any) {
      console.error('Claude proxy error:', err);
      return res.status(500).json({
        success: false,
        error: err.message || 'Failed to connect to Anthropic Claude API endpoint'
      });
    }
  });

  // API Route: Server-Side Gemini Test Case Generation
  app.post('/api/ai/gemini/generate', async (req, res) => {
    const { apiKey, model, featureDescription, attachments, systemInstruction } = req.body;

    try {
      const ai = createGeminiClient(typeof apiKey === 'string' ? apiKey : undefined);
      const contentParts: any[] = [];

      if (featureDescription && typeof featureDescription === 'string') {
        contentParts.push({ text: `Feature Details & Specifications:\n${featureDescription}` });
      } else {
        contentParts.push({ text: 'Generate test cases based on the provided attachments and specifications.' });
      }

      if (Array.isArray(attachments) && attachments.length > 0) {
        attachments.forEach((att: any) => {
          if (att?.mimeType && att?.data) {
            contentParts.push({
              inlineData: {
                mimeType: att.mimeType,
                data: att.data,
              },
            });
          }
        });
      }

      const modelName = normalizeGeminiModel(model);

      const response = await ai.models.generateContent({
        model: modelName,
        contents: { parts: contentParts },
        config: {
          systemInstruction: typeof systemInstruction === 'string' ? systemInstruction : undefined,
          responseMimeType: 'application/json',
          responseSchema: geminiTestCaseSchema,
        },
      });

      return res.json({
        success: true,
        text: response.text || '',
      });
    } catch (err: any) {
      console.error('Gemini generate error:', err?.message || err);
      const status = typeof err?.status === 'number' ? err.status : 500;
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        success: false,
        error: err?.message || 'Failed to generate test cases via Gemini API.',
      });
    }
  });

  // API Route: Server-Side Gemini Playwright Automation Code Generation
  app.post('/api/ai/gemini/automation', async (req, res) => {
    const { apiKey, model, prompt } = req.body;

    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ success: false, error: 'Prompt is required.' });
    }

    try {
      const ai = createGeminiClient(typeof apiKey === 'string' ? apiKey : undefined);
      const modelName = normalizeGeminiModel(model);

      const response = await ai.models.generateContent({
        model: modelName,
        contents: { parts: [{ text: prompt }] },
        config: {
          systemInstruction: 'You are an expert Senior Automation Engineer. Respond in JSON with pageObject and stepDefinition keys.',
          responseMimeType: 'application/json',
        },
      });

      return res.json({
        success: true,
        text: response.text || '{}',
      });
    } catch (err: any) {
      console.error('Gemini automation error:', err?.message || err);
      const status = typeof err?.status === 'number' ? err.status : 500;
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        success: false,
        error: err?.message || 'Failed to generate automation code via Gemini API.',
      });
    }
  });

  // API Route: Key Validator (Gemini / DeepSeek / Claude)
  app.post('/api/ai/validate', async (req, res) => {
    const { provider, apiKey, baseUrl, model } = req.body;

    if (provider !== 'gemini' && (!apiKey || typeof apiKey !== 'string')) {
      return res.status(400).json({ success: false, error: 'API key is required' });
    }

    const startTime = Date.now();

    if (provider === 'deepseek') {
      let host: string;
      try {
        host = validateExternalAiUrl(baseUrl, 'https://api.deepseek.com');
      } catch (urlErr: any) {
        return res.status(400).json({ success: false, error: urlErr.message });
      }
      try {
        const response = await fetch(`${host}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey.trim()}`
          },
          body: JSON.stringify({
            model: model || 'deepseek-chat',
            messages: [{ role: 'user', content: 'Ping' }],
            max_tokens: 5
          })
        });

        const data: any = await response.json();
        if (!response.ok) {
          return res.status(400).json({
            success: false,
            error: data?.error?.message || `Validation failed with status ${response.status}`
          });
        }

        return res.json({
          success: true,
          provider: 'deepseek',
          model: model || 'deepseek-chat',
          latencyMs: Date.now() - startTime
        });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err.message || 'Failed to connect to DeepSeek API'
        });
      }
    } else if (provider === 'claude') {
      let host: string;
      try {
        host = validateExternalAiUrl(baseUrl, 'https://api.anthropic.com');
      } catch (urlErr: any) {
        return res.status(400).json({ success: false, error: urlErr.message });
      }
      try {
        const response = await fetch(`${host}/v1/messages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey.trim(),
            'anthropic-version': '2023-06-01'
          },
          body: JSON.stringify({
            model: model || 'claude-sonnet-4-20250514',
            max_tokens: 10,
            messages: [{ role: 'user', content: 'Ping' }]
          })
        });

        const data: any = await response.json();
        if (!response.ok) {
          return res.status(400).json({
            success: false,
            error: data?.error?.message || `Validation failed with status ${response.status}`
          });
        }

        return res.json({
          success: true,
          provider: 'claude',
          model: model || 'claude-sonnet-4-20250514',
          latencyMs: Date.now() - startTime
        });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err.message || 'Failed to connect to Anthropic Claude API'
        });
      }
    } else {
      // Validate Gemini using server-side client (user key override or server GEMINI_API_KEY)
      try {
        const ai = createGeminiClient(typeof apiKey === 'string' ? apiKey : undefined);
        const modelName = normalizeGeminiModel(model);
        await ai.models.generateContent({
          model: modelName,
          contents: 'Ping',
        });
        return res.json({
          success: true,
          provider: 'gemini',
          model: modelName,
          latencyMs: Date.now() - startTime
        });
      } catch (err: any) {
        return res.status(400).json({
          success: false,
          error: err.message || 'Failed to validate Gemini API Key'
        });
      }
    }
  });

  // Helper: Map TestCase priority to Huly Tracker numeric priority (1=Urgent, 2=High, 3=Medium, 4=Low)
  function mapHulyTrackerPriority(priority: any): number {
    const raw = String(priority || '').trim().toLowerCase();
    if (['urgent', 'p0', 'p1', 'critical', '1'].includes(raw)) return 1;
    if (['high', 'p2', '2'].includes(raw)) return 2;
    if (['low', 'minor', 'p4', '4'].includes(raw)) return 4;
    return 3; // Medium
  }

  function normalizeHulyWorkspace(rawWorkspace: unknown): string {
    return String(rawWorkspace || '')
      .trim()
      .replace(/^\/+|\/+$/g, '')
      .replace(/^(?:workbench|workspace)\//i, '')
      .split('/')[0] || '';
  }

  function formatHulyConnectionError(rawMsg: string, workspaceSlug: string): { status: number; message: string } {
    if (/platform:status:Forbidden/i.test(rawMsg) || /\bforbidden\b/i.test(rawMsg)) {
      return {
        status: 403,
        message: `Akses ke workspace "${workspaceSlug}" ditolak oleh Huly (Forbidden). Pastikan Workspace ID hanya berisi slug workspace (contoh: "qa", tanpa "workbench/") dan akun Anda terdaftar sebagai member workspace tersebut.`
      };
    }
    if (/platform:status:WorkspaceNotFound|workspace .* not found/i.test(rawMsg)) {
      return {
        status: 404,
        message: `Workspace "${workspaceSlug}" tidak ditemukan di server Huly. Periksa kembali Workspace ID Anda (contoh: "qa").`
      };
    }
    if (/InvalidPassword|AccountNotFound|Unauthorized/i.test(rawMsg)) {
      return {
        status: 401,
        message: 'Email atau Password Huly tidak valid. Silakan periksa kembali kredensial akun Huly Anda.'
      };
    }
    const isClientErr = /failed to fetch config|not found|workspace/i.test(rawMsg);
    return {
      status: isClientErr ? 400 : 500,
      message: rawMsg
    };
  }

  // API Route: List Huly Projects in Workspace
  app.post('/api/huly/projects', async (req, res) => {
    const { serverUrl, workspace, email, password } = req.body;
    const normalizedWorkspace = normalizeHulyWorkspace(workspace);

    if (!serverUrl || !normalizedWorkspace || !email || !password) {
      return res.status(400).json({
        success: false,
        error: 'Diperlukan Server URL, Workspace, Email, dan Password Huly.'
      });
    }

    let safeServerUrl: string;
    try {
      safeServerUrl = await resolveAndVerifyHulyOrigin(String(serverUrl));
    } catch (urlErr: any) {
      const code = urlErr instanceof HulyConfigError ? urlErr.statusCode : 400;
      return res.status(code).json({ success: false, error: urlErr.message });
    }

    let client: any = null;
    try {
      const { connect } = await import('@hcengineering/api-client');
      client = await connect(safeServerUrl, {
        email: String(email).trim(),
        password: String(password),
        workspace: normalizedWorkspace
      });

      const projects = await client.findAll('tracker:class:Project', {});
      const list = (projects || []).map((p: any) => ({
        _id: p._id,
        identifier: p.identifier,
        name: p.name
      }));

      return res.json({ success: true, projects: list });
    } catch (err: any) {
      const msg = err?.message || 'Gagal mengambil daftar project dari Huly.';
      console.error('Huly Fetch Projects Error:', msg);
      const formatted = formatHulyConnectionError(msg, normalizedWorkspace);
      return res.status(formatted.status).json({
        success: false,
        error: formatted.message
      });
    } finally {
      if (client) {
        await client.close().catch(() => {});
      }
    }
  });

  // API Route: Direct Import to Huly Tracker / Test Management using @hcengineering/api-client
  app.post('/api/huly/import', async (req, res) => {
    const {
      serverUrl,
      workspace,
      email,
      password,
      spaceId,
      projectIdentifier,
      milestoneId,
      suiteId,
      targetModule = 'issues',
      testCases
    } = req.body;

    const projectQuery = String(projectIdentifier || spaceId || '').trim();
    const normalizedWorkspace = normalizeHulyWorkspace(workspace);

    if (!serverUrl || !normalizedWorkspace || !email || !password || !projectQuery) {
      return res.status(400).json({
        success: false,
        error: 'Data tidak lengkap. Diperlukan Server URL, Workspace, Email, Password, dan Project Identifier / Name / ID.'
      });
    }

    if (!Array.isArray(testCases) || testCases.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Tidak ada Test Case yang akan diimpor.'
      });
    }

    let safeServerUrl: string;
    try {
      safeServerUrl = await resolveAndVerifyHulyOrigin(String(serverUrl));
    } catch (urlErr: any) {
      const code = urlErr instanceof HulyConfigError ? urlErr.statusCode : 400;
      return res.status(code).json({ success: false, error: urlErr.message });
    }

    let client: any = null;

    try {
      const { connect } = await import('@hcengineering/api-client');
      const { generateId } = await import('@hcengineering/core');
      const { makeRank } = await import('@hcengineering/rank');

      client = await connect(safeServerUrl, {
        email: String(email).trim(),
        password: String(password),
        workspace: normalizedWorkspace
      });

      const PROJECT_CLASS = 'tracker:class:Project';
      const ISSUE_CLASS = 'tracker:class:Issue';

      // Cari project berdasarkan _id, identifier (misal NEW_F), atau name (misal New Feature)
      const projects = await client.findAll(PROJECT_CLASS, {});
      const project = projects.find((p: any) =>
        p._id === projectQuery ||
        (p.identifier || '').trim().toLowerCase() === projectQuery.toLowerCase() ||
        (p.name || '').trim().toLowerCase() === projectQuery.toLowerCase()
      );

      if (!project) {
        const available = (projects || [])
          .map((p: any) => `"${p.name}" (identifier=${p.identifier}, _id=${p._id})`)
          .join(', ');
        return res.status(404).json({
          success: false,
          error: `Project "${projectQuery}" tidak ditemukan di workspace "${workspace}". Project yang tersedia: ${available || 'Tidak ada'}`
        });
      }

      let successCount = 0;
      const errors: string[] = [];
      const createdItems: Array<{ index: number; id: string; identifier: string; title: string; success: boolean; error?: string }> = [];

      if (targetModule === 'test-management') {
        // Test Management Repository mode
        for (let i = 0; i < testCases.length; i++) {
          const tc = testCases[i];
          const titleName = String(tc.title || `Test Case #${i + 1}`).trim();
          const rawDescription = String(tc.description || '').trim();

          try {
            let caseId: string | null = null;
            if (suiteId && String(suiteId).trim() !== '') {
              caseId = await client.addCollection(
                'testManagement:class:TestCase',
                project._id,
                String(suiteId).trim(),
                'testManagement:class:TestSuite',
                'testCases',
                { name: titleName, status: 0 }
              );
            } else {
              caseId = await client.addCollection(
                'testManagement:class:TestCase',
                project._id,
                project._id,
                PROJECT_CLASS,
                'testCases',
                { name: titleName, status: 0 }
              );
            }

            if (caseId && rawDescription) {
              try {
                const markupRef = await client.uploadMarkup(
                  'testManagement:class:TestCase',
                  caseId,
                  'description',
                  rawDescription,
                  'markdown'
                );
                await client.updateDoc('testManagement:class:TestCase', project._id, caseId, {
                  description: markupRef
                });
              } catch (descErr: any) {
                console.warn(`Gagal upload markup description untuk "${titleName}":`, descErr.message);
              }
            }

            successCount++;
            createdItems.push({ index: i, id: caseId || 'Created', identifier: caseId || 'Created', title: titleName, success: true });
          } catch (itemErr: any) {
            const msg = itemErr?.message || 'Error';
            errors.push(`"${titleName}": ${msg}`);
            createdItems.push({ index: i, id: '', identifier: '', title: titleName, success: false, error: msg });
          }
        }

        return res.json({
          success: successCount > 0,
          message: `Berhasil mengimpor ${successCount} dari ${testCases.length} Test Cases ke Huly Test Management (Project "${project.name}")!`,
          successCount,
          totalCount: testCases.length,
          project: { _id: project._id, identifier: project.identifier, name: project.name },
          createdItems,
          errors: errors.length > 0 ? errors : undefined
        });
      }

      // Default / Tracker Issues Mode (matching proven Node.js importer script)
      const status = project.defaultIssueStatus;
      if (!status) {
        return res.status(400).json({
          success: false,
          error: `Project "${project.name}" tidak memiliki defaultIssueStatus, import dibatalkan.`
        });
      }

      const lastIssue = await client.findOne(ISSUE_CLASS, { space: project._id }, { sort: { rank: -1 } });
      let lastRank = lastIssue ? lastIssue.rank : undefined;

      for (let i = 0; i < testCases.length; i++) {
        const tc = testCases[i];
        const titleName = String(tc.title || `Test Case #${i + 1}`).trim();
        const scenario = String(tc.description || '').trim();

        try {
          const issueId = generateId();

          // Atomic sequence increment from server
          const inc = await client.updateDoc(
            PROJECT_CLASS,
            'core:space:Space',
            project._id,
            { $inc: { sequence: 1 } },
            true
          );
          const number = inc.object.sequence;
          const identifier = `${project.identifier}-${number}`;

          const description = scenario
            ? await client.uploadMarkup(ISSUE_CLASS, issueId, 'description', scenario, 'markdown')
            : null;

          const rank = makeRank(lastRank, undefined);
          lastRank = rank;

          const data: Record<string, any> = {
            title: titleName,
            description,
            status,
            number,
            kind: 'tracker:taskTypes:Issue',
            identifier,
            priority: mapHulyTrackerPriority(tc.priority),
            assignee: null,
            component: null,
            estimation: 0,
            remainingTime: 0,
            reportedTime: 0,
            reports: 0,
            subIssues: 0,
            parents: [],
            childInfo: [],
            dueDate: null,
            rank
          };

          if (milestoneId && String(milestoneId).trim() !== '') {
            data.milestone = String(milestoneId).trim();
          }

          await client.addCollection(
            ISSUE_CLASS,
            project._id,
            project._id,
            project._class || PROJECT_CLASS,
            'issues',
            data,
            issueId
          );

          successCount++;
          createdItems.push({ index: i, id: issueId, identifier, title: titleName, success: true });
        } catch (itemErr: any) {
          const msg = itemErr?.message || 'Error';
          console.error(`Gagal mengunggah item "${titleName}":`, msg);
          errors.push(`"${titleName}": ${msg}`);
          createdItems.push({ index: i, id: '', identifier: '', title: titleName, success: false, error: msg });
        }
      }

      return res.json({
        success: successCount > 0,
        message: `Berhasil mengimpor ${successCount} dari ${testCases.length} Issues ke Huly Tracker project "${project.name}" (${project.identifier})!`,
        successCount,
        totalCount: testCases.length,
        project: { _id: project._id, identifier: project.identifier, name: project.name },
        createdItems,
        errors: errors.length > 0 ? errors : undefined
      });

    } catch (err: any) {
      const msg = err?.message || 'Gagal terhubung ke Huly atau terjadi kesalahan saat mengunggah.';
      console.error('Huly Import Server Error:', msg);
      const formatted = formatHulyConnectionError(msg, normalizedWorkspace);
      return res.status(formatted.status).json({
        success: false,
        error: formatted.message
      });
    } finally {
      if (client) {
        await client.close().catch(() => {});
      }
    }
  });

  // Vite middleware for dev or static serving for prod
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
