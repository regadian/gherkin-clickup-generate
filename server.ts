import express from 'express';
import path from 'path';
import cors from 'cors';
import { createServer as createViteServer } from 'vite';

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

  // API Route: Key Validator (Gemini / DeepSeek / Claude)
  app.post('/api/ai/validate', async (req, res) => {
    const { provider, apiKey, baseUrl, model } = req.body;

    if (!apiKey || typeof apiKey !== 'string') {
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
      // Validate Gemini
      try {
        const { GoogleGenAI } = await import('@google/genai');
        const trimmedKey = apiKey.trim();
        const ai = new GoogleGenAI({ apiKey: trimmedKey });
        await ai.models.generateContent({
          model: model || 'gemini-2.5-flash',
          contents: 'Ping',
        });
        return res.json({
          success: true,
          provider: 'gemini',
          model: model || 'gemini-2.5-flash',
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

  // API Route: Direct Import to Huly Test Management using @hcengineering/api-client
  app.post('/api/huly/import', async (req, res) => {
    const { serverUrl, workspace, email, password, spaceId, suiteId, testCases } = req.body;

    if (!serverUrl || !workspace || !email || !password || !spaceId) {
      return res.status(400).json({
        success: false,
        error: 'Data tidak lengkap. Diperlukan Server URL, Workspace, Email, Password, dan Space ID (Project ID).'
      });
    }

    if (!Array.isArray(testCases) || testCases.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Tidak ada Test Case yang akan diimpor.'
      });
    }

    let client: any = null;

    try {
      console.log(`Menghubungkan ke Huly Server: ${serverUrl} (Workspace: ${workspace}, Email: ${email})...`);
      
      const { connect } = await import('@hcengineering/api-client');

      client = await connect(serverUrl.replace(/\/+$/, ''), {
        email: email.trim(),
        password: password,
        workspace: workspace.trim()
      });

      console.log(`Berhasil terhubung ke Huly! Mulai impor ${testCases.length} Test Cases...`);

      let successCount = 0;
      const errors: string[] = [];

      for (let i = 0; i < testCases.length; i++) {
        const tc = testCases[i];
        const titleName = (tc.title || `Test Case #${i + 1}`).trim();
        const rawDescription = tc.description || '';

        try {
          let caseId: string | null = null;

          if (suiteId && suiteId.trim() !== '') {
            // Option 1: Add to specific TestSuite
            caseId = await client.addCollection(
              'testManagement:class:TestCase',
              spaceId.trim(),
              suiteId.trim(),
              'testManagement:class:TestSuite',
              'testCases',
              {
                name: titleName,
                status: 0
              }
            );
          } else {
            // Option 2: Add to Space / Project directly
            caseId = await client.addCollection(
              'testManagement:class:TestCase',
              spaceId.trim(),
              spaceId.trim(),
              'tracker:class:Project',
              'testCases',
              {
                name: titleName,
                status: 0
              }
            );
          }

          // Upload description markdown if available
          if (caseId && rawDescription) {
            try {
              const markupRef = await client.uploadMarkup(
                'testManagement:class:TestCase',
                caseId,
                'description',
                rawDescription,
                'markdown'
              );

              await client.updateDoc('testManagement:class:TestCase', spaceId.trim(), caseId, {
                description: markupRef
              });
            } catch (descErr: any) {
              console.warn(`Gagal upload markup description untuk "${titleName}":`, descErr.message);
            }
          }

          successCount++;
        } catch (itemErr: any) {
          console.error(`Gagal mengunggah item "${titleName}":`, itemErr.message || itemErr);
          errors.push(`"${titleName}": ${itemErr.message || 'Error'}`);
        }
      }

      if (client) {
        await client.close().catch(() => {});
      }

      return res.json({
        success: true,
        message: `Berhasil mengimpor ${successCount} dari ${testCases.length} Test Cases ke Huly Test Management!`,
        successCount,
        totalCount: testCases.length,
        errors: errors.length > 0 ? errors : undefined
      });

    } catch (err: any) {
      if (client) {
        await client.close().catch(() => {});
      }
      console.error('Huly Import Server Error:', err);
      return res.status(500).json({
        success: false,
        error: err.message || 'Gagal terhubung ke Huly atau terjadi kesalahan saat mengunggah.'
      });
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
