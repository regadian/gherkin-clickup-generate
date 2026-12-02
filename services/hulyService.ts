import { TestCase, SyncResult } from '../types';
import { parseApiJsonResponse } from './httpUtils';

export interface HulyConfig {
  token: string;
  workspaceId: string;
  projectId?: string;
  serverUrl?: string; // Self-hosted URL (e.g. https://huly.mycompany.com) or https://huly.app
  endpointUrl?: string; // Default or custom proxy/webhook URL
  tags?: string[];
  type?: string;
  executionType?: string;
  targetModule?: 'test-management' | 'issues';
}

/**
 * Helper to parse a Huly URL or host string into its component parts:
 * - origin: https://huly.assetfindr.com
 * - workspacePath: workbench/qa
 * - trackerId: 6a698200809795a4208ea654
 */
export function normalizeHulyWorkspaceSlug(rawWorkspace: string): string {
  const cleaned = String(rawWorkspace || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/^(?:workbench|workspace)\//i, '');
  return cleaned.split('/')[0] || '';
}

export function parseHulyUrl(inputUrl: string) {
  if (!inputUrl) return { origin: 'https://huly.app', workspacePath: '', trackerId: '', spaceId: '', suiteId: '' };
  
  let urlString = inputUrl.trim();
  if (!urlString.startsWith('http://') && !urlString.startsWith('https://')) {
    urlString = 'https://' + urlString;
  }

  try {
    const parsed = new URL(urlString);
    const origin = parsed.origin;
    const pathname = parsed.pathname.replace(/^\/+|\/+$/g, ''); // e.g. "workbench/qa/tracker/6a698200809795a4208ea654/issues"
    
    // Check if tracker/project path exists e.g. tracker/6a6991253946584506fac9d2
    const trackerMatch = pathname.match(/(?:tracker|project)\/([a-zA-Z0-9_-]+)/);
    const trackerId = trackerMatch ? trackerMatch[1] : '';

    // Check if suite path exists e.g. suite/6a6995803946584506facc14
    const suiteMatch = pathname.match(/suite\/([a-zA-Z0-9_-]+)/);
    const suiteId = suiteMatch ? suiteMatch[1] : '';

    // Strip leading workbench/ or workspace/ prefix and trailing module paths so only the workspace slug remains (e.g. "qa")
    let rawWs = pathname.replace(/^(?:workbench|workspace)\//i, '');
    const moduleSplit = rawWs.search(/\/(?:tracker|project|suite|issues|test-cases|test-management|documents|inbox|chat|drive|hr|recruit|crm|lead)(?:\/|$)/i);
    if (moduleSplit !== -1) {
      rawWs = rawWs.substring(0, moduleSplit);
    }
    const workspacePath = normalizeHulyWorkspaceSlug(rawWs);

    return { origin, workspacePath, trackerId, spaceId: trackerId, suiteId };
  } catch {
    return { origin: inputUrl.replace(/\/+$/, ''), workspacePath: '', trackerId: '', spaceId: '', suiteId: '' };
  }
}

export interface HulyProjectInfo {
  _id: string;
  identifier: string;
  name: string;
}

export interface HulyImportResponse {
  success: boolean;
  message: string;
  successCount?: number;
  totalCount?: number;
  project?: HulyProjectInfo;
  createdItems?: Array<{
    index: number;
    id: string;
    identifier: string;
    title: string;
    success: boolean;
    error?: string;
  }>;
  errors?: string[];
}

/**
 * Fetches available Tracker projects in a Huly workspace via backend @hcengineering/api-client.
 */
export async function fetchHulyProjects(params: {
  serverUrl: string;
  workspace: string;
  email: string;
  password: string;
}): Promise<HulyProjectInfo[]> {
  const response = await fetch('/api/huly/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await parseApiJsonResponse(response, '/api/huly/projects');
  if (!response.ok || !data.success) {
    throw new Error(data.error || `Gagal mengambil daftar project (Status ${response.status})`);
  }
  return data.projects || [];
}

/**
 * Directly imports generated Test Cases to Huly Tracker / Test Management via server API route.
 */
export async function importDirectToHulyApi(params: {
  serverUrl: string;
  workspace: string;
  email: string;
  password: string;
  spaceId: string;
  projectIdentifier?: string;
  milestoneId?: string;
  suiteId?: string;
  targetModule?: 'test-management' | 'issues';
  testCases: TestCase[];
}): Promise<HulyImportResponse> {
  try {
    const response = await fetch('/api/huly/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });

    const data = await parseApiJsonResponse<HulyImportResponse & { error?: string }>(response, '/api/huly/import');

    if (!response.ok || !data.success) {
      throw new Error(data.error || data.message || `Gagal impor ke Huly (Status ${response.status})`);
    }

    return data;
  } catch (err: any) {
    throw new Error(err.message || 'Gagal mengirim permintaan impor ke server.');
  }
}

/**
 * Authenticates with a self-hosted or cloud Huly instance using Email & Password.
 * Returns the access token or session token upon success.
 */
export async function loginHuly(
  serverUrl: string,
  email: string,
  password: string
): Promise<{ token: string; workspaceId?: string; projectId?: string }> {
  const { origin, workspacePath, trackerId } = parseHulyUrl(serverUrl);
  const cleanBaseUrl = serverUrl.replace(/\/+$/, '');

  // Build candidate auth endpoints checking both root origin and subpaths
  const authEndpoints = Array.from(new Set([
    `${origin}/api/auth/login`,
    `${origin}/api/v1/auth/login`,
    `${origin}/api/accounts/login`,
    `${origin}/accounts/login`,
    `${origin}/v1/auth/login`,
    `${origin}/auth/login`,
    `${origin}/_api/auth/login`,
    `${cleanBaseUrl}/api/auth/login`,
    `${cleanBaseUrl}/api/v1/auth/login`,
    `${cleanBaseUrl}/auth/login`,
    `${cleanBaseUrl}/_api/auth/login`,
  ]));

  let lastError = '';

  for (const endpoint of authEndpoints) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify({
          email: email.trim(),
          username: email.trim(),
          password,
        }),
      });

      if (response.ok) {
        const data = await response.json().catch(() => ({}));
        const token =
          data.token ||
          data.accessToken ||
          data.access_token ||
          data.sessionToken ||
          data.jwt ||
          data.key ||
          data.id;

        if (token) {
          return {
            token,
            workspaceId: data.workspaceId || data.workspace || workspacePath,
            projectId: trackerId || data.projectId,
          };
        }
      } else {
        const errJson = await response.json().catch(() => null);
        const errText = errJson?.message || errJson?.error || (await response.text().catch(() => ''));
        lastError = `Status ${response.status}: ${errText || response.statusText}`;
      }
    } catch (err: any) {
      lastError = err?.message || 'Network request failed';
    }
  }

  throw new Error(
    `Gagal login ke Huly (${origin}). ${lastError || 'Silakan periksa kembali Email, Password, atau Host URL self-hosted Anda.'}`
  );
}

function mapPriorityToHuly(priority: string): string {
  switch (priority.toLowerCase()) {
    case 'urgent':
      return 'urgent';
    case 'high':
      return 'high';
    case 'medium':
      return 'medium';
    case 'low':
      return 'low';
    default:
      return 'medium';
  }
}

export async function createHulyTask(
  testCase: TestCase,
  config: HulyConfig
): Promise<SyncResult> {
  const {
    token,
    workspaceId,
    projectId,
    serverUrl = 'https://huly.app',
    endpointUrl,
    tags = [],
    type = 'Test Case',
    executionType = 'Manual',
    targetModule = 'test-management',
  } = config;

  const { origin, workspacePath, trackerId: parsedTracker } = parseHulyUrl(serverUrl);
  const effectiveWorkspace = workspaceId || workspacePath;
  const effectiveProject = projectId || parsedTracker;

  const cleanServerUrl = (serverUrl || 'https://huly.app').replace(/\/+$/, '');
  const targetEndpoint =
    endpointUrl && endpointUrl.trim() !== ''
      ? endpointUrl
      : `${origin}/v1/issues`;

  const payload = {
    workspaceId: effectiveWorkspace,
    projectId: effectiveProject || undefined,
    title: testCase.title,
    description: testCase.description,
    priority: mapPriorityToHuly(testCase.priority),
    tags,
    type,
    executionType,
    module: targetModule === 'test-management' ? 'test-management' : 'tracker',
    tracker: targetModule === 'test-management' ? 'test-cases' : 'issues',
  };

  // Build direct Huly URL for redirect matching both Cloud and Self-Hosted paths
  let hulyDirectUrl = cleanServerUrl;
  if (effectiveWorkspace) {
    const subModule = targetModule === 'test-management' ? 'test-cases' : 'issues';
    if (effectiveProject) {
      // Handles both /tracker/1234/issues and /project/1234/issues
      hulyDirectUrl = `${origin}/${effectiveWorkspace}/tracker/${effectiveProject}/${subModule}`;
    } else {
      hulyDirectUrl = `${origin}/${effectiveWorkspace}/${targetModule === 'test-management' ? 'test-management' : 'issues'}`;
    }
  }

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (token) {
      headers['Authorization'] = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
    }

    const response = await fetch(targetEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Huly API Error (Status ${response.status}): ${errText || response.statusText}`);
    }

    const resData = await response.json().catch(() => ({}));

    const taskId = resData.id || resData.issueId || resData.key || 'Created';

    return {
      success: true,
      message: `Huly test case created in ${targetModule === 'test-management' ? 'Test Management' : 'Issues'} (${taskId})`,
      id: taskId,
      url: resData.url || hulyDirectUrl,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Failed to create task in Huly';
    return {
      success: false,
      message: errorMessage,
    };
  }
}

/**
 * Generates markdown text formatted specifically for pasting or quick import into Huly.
 */
export function formatTestCasesForHulyMarkdown(
  testCases: TestCase[],
  meta: { platform?: string; packageName?: string; featureMenu?: string; tag?: string }
): string {
  const header = `# Test Cases for ${meta.featureMenu || 'Feature'}\n**Platform:** ${meta.platform || 'N/A'} | **Package:** ${meta.packageName || 'N/A'} | **Tag:** ${meta.tag || 'N/A'}\n\n---\n\n`;

  const body = testCases
    .map((tc, idx) => {
      return `### ${idx + 1}. [${meta.platform || 'N/A'}][${meta.packageName || 'N/A'}][${meta.featureMenu || 'N/A'}] ${tc.title}
**Priority:** ${tc.priority} | **Tag:** ${meta.tag || 'None'}

\`\`\`gherkin
${tc.description}
\`\`\`
`;
    })
    .join('\n---\n\n');

  return header + body;
}

/**
 * Generates a clean CSV string of all test cases suitable for Huly or Excel import.
 */
export function generateTestCasesCsv(testCases: TestCase[]): string {
  const headers = ['Test Case Title', 'Description', 'Precondition', 'Test Steps', 'Expected Result', 'Priority'];
  
  const escapeCsv = (str: string) => {
    if (!str) return '""';
    const escaped = str.replace(/"/g, '""');
    return `"${escaped}"`;
  };

  const rows = testCases.map(tc => {
    // Extract steps and expected results if embedded in gherkin/description
    const desc = tc.description || '';
    return [
      escapeCsv(tc.title),
      escapeCsv(desc),
      escapeCsv(''), // Precondition
      escapeCsv(desc), // Test Steps
      escapeCsv('Given/When/Then scenarios execute as defined'), // Expected Result
      escapeCsv(tc.priority || 'Normal')
    ].join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

/**
 * Generates a standalone Node.js script using @hcengineering/api-client, @hcengineering/core, and @hcengineering/rank
 * matching the verified Huly Tracker Issue importer workflow.
 */
export function generateHulyNodeScript(
  testCases: TestCase[],
  config: {
    serverUrl?: string;
    workspaceId?: string;
    email?: string;
    password?: string;
    projectId?: string;
    milestoneId?: string;
  }
): string {
  const { origin, workspacePath, trackerId } = parseHulyUrl(config.serverUrl || 'https://huly.app');
  const hulyUrl = origin;
  const workspace = normalizeHulyWorkspaceSlug(config.workspaceId || '') || workspacePath || 'qa';
  const email = config.email || 'YOUR_EMAIL@EXAMPLE.COM';
  const projectIdentifier = config.projectId || trackerId || 'YOUR_PROJECT_IDENTIFIER';
  const milestoneId = config.milestoneId || '';

  const testCasesData = JSON.stringify(testCases, null, 2);

  return `/**
 * Huly Tracker Auto-Importer Script
 *
 * Requirements:
 * 1. Install dependencies:
 *    npm install @hcengineering/api-client @hcengineering/core @hcengineering/rank
 *
 * 2. Fill in PASSWORD below and run:
 *    node import-huly.js
 */

const { connect } = require('@hcengineering/api-client');
const { generateId } = require('@hcengineering/core');
const { makeRank } = require('@hcengineering/rank');

const HULY_URL = ${JSON.stringify(hulyUrl)};
const WORKSPACE = ${JSON.stringify(workspace)};
const EMAIL = ${JSON.stringify(email)};
const PASSWORD = process.env.HULY_PASSWORD || 'YOUR_HULY_PASSWORD';
const PROJECT_QUERY = ${JSON.stringify(projectIdentifier)}; // _id, identifier (e.g. NEW_F), or project name
const MILESTONE_ID = ${JSON.stringify(milestoneId)};

const PROJECT_CLASS = 'tracker:class:Project';
const ISSUE_CLASS = 'tracker:class:Issue';

const testCases = ${testCasesData};

function getPriority(priority) {
  const raw = String(priority || '').trim().toLowerCase();
  if (['urgent', 'p0', 'p1', 'critical', '1'].includes(raw)) return 1;
  if (['high', 'p2', '2'].includes(raw)) return 2;
  if (['low', 'minor', 'p4', '4'].includes(raw)) return 4;
  return 3;
}

async function main() {
  console.log(\`1. Menghubungkan ke Huly (\${HULY_URL})...\`);
  const client = await connect(HULY_URL, { email: EMAIL, password: PASSWORD, workspace: WORKSPACE });

  try {
    console.log('2. Mencari project...');
    const projects = await client.findAll(PROJECT_CLASS, {});
    const project = projects.find((p) =>
      p._id === PROJECT_QUERY ||
      (p.identifier || '').trim().toLowerCase() === PROJECT_QUERY.toLowerCase() ||
      (p.name || '').trim().toLowerCase() === PROJECT_QUERY.toLowerCase()
    );

    if (!project) {
      console.error('[-] Project tidak ditemukan. Daftar project yang ada:');
      for (const p of projects) console.error(\`    - "\${p.name}"  identifier=\${p.identifier}  _id=\${p._id}\`);
      return;
    }
    console.log(\`[✓] Project: "\${project.name}" (\${project.identifier}) _id=\${project._id}\`);

    const status = project.defaultIssueStatus;
    if (!status) {
      console.error('[-] Project tidak punya defaultIssueStatus, import dibatalkan.');
      return;
    }

    const lastIssue = await client.findOne(ISSUE_CLASS, { space: project._id }, { sort: { rank: -1 } });
    let lastRank = lastIssue ? lastIssue.rank : undefined;

    let ok = 0;
    let fail = 0;

    for (const tc of testCases) {
      const title = (tc.title || '').trim();
      const scenario = (tc.description || '').trim();
      if (!title) continue;

      try {
        const issueId = generateId();
        const inc = await client.updateDoc(PROJECT_CLASS, 'core:space:Space', project._id, { $inc: { sequence: 1 } }, true);
        const number = inc.object.sequence;
        const identifier = \`\${project.identifier}-\${number}\`;

        const description = scenario
          ? await client.uploadMarkup(ISSUE_CLASS, issueId, 'description', scenario, 'markdown')
          : null;

        const rank = makeRank(lastRank, undefined);
        lastRank = rank;

        const data = {
          title,
          description,
          status,
          number,
          kind: 'tracker:taskTypes:Issue',
          identifier,
          priority: getPriority(tc.priority),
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
        if (MILESTONE_ID) data.milestone = MILESTONE_ID;

        await client.addCollection(ISSUE_CLASS, project._id, project._id, project._class || PROJECT_CLASS, 'issues', data, issueId);
        ok++;
        console.log(\`[OK] \${identifier}: "\${title.substring(0, 40)}" [Priority: \${data.priority}]\`);
      } catch (err) {
        fail++;
        console.error(\`[GAGAL] "\${title}" ->\`, err.message);
      }
    }

    console.log(\`\\nSELESAI! Berhasil: \${ok}, Gagal: \${fail}\`);
  } finally {
    await client.close();
  }
}

main().catch((e) => {
  console.error('Error:', e.message);
  process.exit(1);
});
`;
}


