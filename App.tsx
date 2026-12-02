import React, { useState, useRef, useEffect, useMemo } from 'react';
import { TestCase, ClickUpResult, SyncResult, Attachment, IntegrationTarget, AIProvider, QAPersona, AIConfig } from './types';
import { generateTestCases, validateAIConnection, QA_PERSONA_DESCRIPTIONS } from './services/aiService';
import { createClickUpTask } from './services/clickupService';
import {
  createHulyTask,
  formatTestCasesForHulyMarkdown,
  loginHuly,
  parseHulyUrl,
  generateHulyNodeScript,
  generateTestCasesCsv,
  importDirectToHulyApi,
  fetchHulyProjects,
  normalizeHulyWorkspaceSlug,
  HulyProjectInfo,
} from './services/hulyService';
import TextArea from './components/TextArea';
import Input from './components/Input';
import Button from './components/Button';
import Loader from './components/Loader';
import TestCaseCard from './components/TestCaseCard';
import Select from './components/Select';
import ReviewTable from './components/ReviewTable';
import {
  Send,
  Copy,
  ExternalLink,
  Key,
  FileSpreadsheet,
  FileText,
  CheckCircle2,
  Server,
  FolderKanban,
  Table,
  LayoutGrid,
  ChevronDown,
  ChevronUp,
  Paperclip,
  Trash2,
  RefreshCw,
  AlertCircle,
  Sun,
  Moon,
  Search,
  Layers,
  X
} from 'lucide-react';

const SAMPLE_PROMPT = `Feature: User Sign-In & Session Lockout
- Users can sign in using registered email and password.
- Show inline validation if email format is invalid or password is empty.
- Lock account for 15 minutes after 5 consecutive failed login attempts and display remaining cooldown time.
- Support "Remember me" for 30-day session persistence and redirect to /dashboard after successful authentication.`;

const App: React.FC = () => {
  // Theme state (Light-first fresh studio aesthetic, switchable to Dark)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('qa_studio_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // ignore
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('qa_studio_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const [prompt, setPrompt] = useState('');
  const promptRef = useRef<HTMLTextAreaElement>(null);

  // AI Provider & Model Configuration
  const [aiProvider, setAiProvider] = useState<AIProvider>('gemini');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [geminiModel, setGeminiModel] = useState('gemini-4-hydrogen');
  const [deepseekApiKey, setDeepseekApiKey] = useState('');
  const [deepseekModel, setDeepseekModel] = useState('deepseek-chat');
  const [deepseekBaseUrl, setDeepseekBaseUrl] = useState('https://api.deepseek.com');
  const [claudeApiKey, setClaudeApiKey] = useState('');
  const [claudeModel, setClaudeModel] = useState('claude-sonnet-4-20250514');
  const [claudeBaseUrl, setClaudeBaseUrl] = useState('https://api.anthropic.com');
  const [qaPersona, setQaPersona] = useState<QAPersona>('comprehensive');
  const [customInstructions, setCustomInstructions] = useState('');
  const [showAdvancedAISettings, setShowAdvancedAISettings] = useState(false);

  // Key validation state
  const [isValidatingKey, setIsValidatingKey] = useState(false);
  const [validationResult, setValidationResult] = useState<{ valid: boolean; message: string } | null>(null);

  // Execution & UI state
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [testCases, setTestCases] = useState<TestCase[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [viewMode, setViewMode] = useState<'card' | 'table'>('card');
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | TestCase['priority']>('ALL');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Target Platform Selector
  const [integrationTarget, setIntegrationTarget] = useState<IntegrationTarget>('huly');

  // Huly Integration State
  const [hulyAuthMode, setHulyAuthMode] = useState<'credentials' | 'token'>('credentials');
  const [hulyServerUrl, setHulyServerUrl] = useState('');
  const [hulyEmail, setHulyEmail] = useState('');
  const [hulyPassword, setHulyPassword] = useState('');
  const [hulyToken, setHulyToken] = useState('');
  const [hulyWorkspaceId, setHulyWorkspaceId] = useState('');
  const [hulyProjectId, setHulyProjectId] = useState('');
  const [hulyMilestoneId, setHulyMilestoneId] = useState('');
  const [hulySuiteId, setHulySuiteId] = useState('');
  const [hulyEndpointUrl, setHulyEndpointUrl] = useState('');
  const [hulyTargetModule, setHulyTargetModule] = useState<'test-management' | 'issues'>('issues');
  const [isHulyLoggingIn, setIsHulyLoggingIn] = useState(false);
  const [isFetchingProjects, setIsFetchingProjects] = useState(false);
  const [hulyProjects, setHulyProjects] = useState<HulyProjectInfo[]>([]);
  const [showAdvancedHulyOptions, setShowAdvancedHulyOptions] = useState(false);

  // ClickUp Integration State
  const [clickUpToken, setClickUpToken] = useState('');
  const [clickUpListId, setClickUpListId] = useState('');
  const [appsScriptUrl, setAppsScriptUrl] = useState('https://script.google.com/macros/s/AKfycbylpkRlS2Fjiulm9uUzqZPrTf_a3D4wmfLwRB7DFCr85otnsvID1IMhgzrYbe1m5HULvw/exec');

  // Common Sync State
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncResults, setSyncResults] = useState<(ClickUpResult | SyncResult)[]>([]);

  // Formatting & Tagging State
  const [platform, setPlatform] = useState('');
  const [packageName, setPackageName] = useState('');
  const [featureMenu, setFeatureMenu] = useState('');
  const [clickUpTag, setClickUpTag] = useState('');
  const [clickUpType, setClickUpType] = useState('Test Case');
  const [executionType, setExecutionType] = useState('Manual');

  // Load saved preferences from localStorage on mount
  useEffect(() => {
    try {
      const savedProvider = localStorage.getItem('ai_provider');
      if (savedProvider === 'gemini' || savedProvider === 'deepseek' || savedProvider === 'claude') {
        setAiProvider(savedProvider);
      }

      const savedGeminiKey = localStorage.getItem('gemini_api_key');
      if (savedGeminiKey) setGeminiApiKey(savedGeminiKey);

      const savedGeminiModel = localStorage.getItem('gemini_model');
      const supportedGeminiModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
      if (savedGeminiModel && supportedGeminiModels.includes(savedGeminiModel)) {
        setGeminiModel(savedGeminiModel);
      } else {
        setGeminiModel('gemini-4-hydrogen');
        if (savedGeminiModel) {
          localStorage.setItem('gemini_model', 'gemini-4-hydrogen');
        }
      }

      const savedDeepseekKey = localStorage.getItem('deepseek_api_key');
      if (savedDeepseekKey) setDeepseekApiKey(savedDeepseekKey);

      const savedDeepseekModel = localStorage.getItem('deepseek_model');
      if (savedDeepseekModel) setDeepseekModel(savedDeepseekModel);

      const savedDeepseekBase = localStorage.getItem('deepseek_base_url');
      if (savedDeepseekBase) setDeepseekBaseUrl(savedDeepseekBase);

      const savedClaudeKey = localStorage.getItem('claude_api_key');
      if (savedClaudeKey) setClaudeApiKey(savedClaudeKey);

      const savedClaudeModel = localStorage.getItem('claude_model');
      if (savedClaudeModel) setClaudeModel(savedClaudeModel);

      const savedClaudeBase = localStorage.getItem('claude_base_url');
      if (savedClaudeBase) setClaudeBaseUrl(savedClaudeBase);

      const savedPersona = localStorage.getItem('qa_persona');
      if (savedPersona && QA_PERSONA_DESCRIPTIONS[savedPersona as QAPersona]) {
        setQaPersona(savedPersona as QAPersona);
      }

      const savedPlatform = localStorage.getItem('saved_platform');
      if (savedPlatform) setPlatform(savedPlatform);

      const savedPackage = localStorage.getItem('saved_package');
      if (savedPackage) setPackageName(savedPackage);

      const savedHulyUrl = localStorage.getItem('huly_server_url');
      if (savedHulyUrl && savedHulyUrl.trim() !== 'https://huly.app') {
        setHulyServerUrl(savedHulyUrl);
      }

      const savedHulyEmail = localStorage.getItem('huly_email');
      if (savedHulyEmail) setHulyEmail(savedHulyEmail);

      const savedHulyWs = localStorage.getItem('huly_workspace_id');
      if (savedHulyWs) {
        const cleanWs = normalizeHulyWorkspaceSlug(savedHulyWs);
        setHulyWorkspaceId(cleanWs);
        if (cleanWs !== savedHulyWs) {
          localStorage.setItem('huly_workspace_id', cleanWs);
        }
      }

      const savedHulyProj = localStorage.getItem('huly_project_id');
      if (savedHulyProj) setHulyProjectId(savedHulyProj);

      const savedHulyMilestone = localStorage.getItem('huly_milestone_id');
      if (savedHulyMilestone) setHulyMilestoneId(savedHulyMilestone);
    } catch {
      // Ignore localStorage errors
    }
  }, []);

  // Save changes to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('ai_provider', aiProvider);
      if (geminiApiKey) localStorage.setItem('gemini_api_key', geminiApiKey);
      if (geminiModel) localStorage.setItem('gemini_model', geminiModel);
      if (deepseekApiKey) localStorage.setItem('deepseek_api_key', deepseekApiKey);
      if (deepseekModel) localStorage.setItem('deepseek_model', deepseekModel);
      if (deepseekBaseUrl) localStorage.setItem('deepseek_base_url', deepseekBaseUrl);
      if (claudeApiKey) localStorage.setItem('claude_api_key', claudeApiKey);
      if (claudeModel) localStorage.setItem('claude_model', claudeModel);
      if (claudeBaseUrl) localStorage.setItem('claude_base_url', claudeBaseUrl);
      if (qaPersona) localStorage.setItem('qa_persona', qaPersona);
      if (platform) localStorage.setItem('saved_platform', platform);
      if (packageName) localStorage.setItem('saved_package', packageName);
      if (hulyServerUrl) localStorage.setItem('huly_server_url', hulyServerUrl);
      if (hulyEmail) localStorage.setItem('huly_email', hulyEmail);
      if (hulyWorkspaceId) localStorage.setItem('huly_workspace_id', hulyWorkspaceId);
      if (hulyProjectId) localStorage.setItem('huly_project_id', hulyProjectId);
      if (hulyMilestoneId) localStorage.setItem('huly_milestone_id', hulyMilestoneId);
    } catch {
      // Ignore localStorage errors
    }
  }, [
    aiProvider,
    geminiApiKey,
    geminiModel,
    deepseekApiKey,
    deepseekModel,
    deepseekBaseUrl,
    claudeApiKey,
    claudeModel,
    claudeBaseUrl,
    qaPersona,
    platform,
    packageName,
    hulyServerUrl,
    hulyEmail,
    hulyWorkspaceId,
    hulyProjectId,
    hulyMilestoneId,
  ]);

  const activeAIConfig: AIConfig = {
    provider: aiProvider,
    geminiApiKey,
    geminiModel,
    deepseekApiKey,
    deepseekModel,
    deepseekBaseUrl,
    claudeApiKey,
    claudeModel,
    claudeBaseUrl,
    qaPersona,
    customInstructions
  };

  const activeProviderLabel =
    aiProvider === 'claude' ? 'Anthropic Claude' : aiProvider === 'deepseek' ? 'DeepSeek AI' : 'Google Gemini';

  const activeApiKey =
    aiProvider === 'claude' ? claudeApiKey : aiProvider === 'deepseek' ? deepseekApiKey : geminiApiKey;

  const activeModelName =
    aiProvider === 'claude' ? claudeModel : aiProvider === 'deepseek' ? deepseekModel : geminiModel;

  const filteredIndexedCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return testCases
      .map((tc, index) => ({ tc, index }))
      .filter(({ tc }) => {
        if (priorityFilter !== 'ALL' && tc.priority !== priorityFilter) return false;
        if (!q) return true;
        return tc.title.toLowerCase().includes(q) || tc.description.toLowerCase().includes(q);
      });
  }, [testCases, searchQuery, priorityFilter]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    processFiles(Array.from(files));
  };

  const processFiles = (files: File[]) => {
    files.forEach(file => {
      if (file.size > 10 * 1024 * 1024) {
        setError(`File ${file.name} is too large. Max 10MB.`);
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64String = (reader.result as string).split(',')[1];
        setAttachments(prev => [...prev, {
          name: file.name,
          data: base64String,
          mimeType: file.type,
        }]);
        setError(null);
      };
      reader.readAsDataURL(file);
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeAttachment = (index: number) => {
    setAttachments(prev => prev.filter((_, i) => i !== index));
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData.items;
    const pastedFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const file = items[i].getAsFile();
        if (file) pastedFiles.push(file);
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      processFiles(pastedFiles);
    }
  };

  // Test API Key Connection
  const handleValidateKey = async () => {
    if (aiProvider !== 'gemini' && !activeApiKey) {
      setError(`Silakan masukkan API Key ${activeProviderLabel} terlebih dahulu.`);
      return;
    }

    setIsValidatingKey(true);
    setValidationResult(null);
    setError(null);

    try {
      const res = await validateAIConnection(activeAIConfig);
      if (res.valid) {
        setValidationResult({
          valid: true,
          message: `Koneksi ${activeProviderLabel} valid (${res.latencyMs || 0}ms)`
        });
      } else {
        setValidationResult({
          valid: false,
          message: res.error || 'Gagal memvalidasi API Key.'
        });
      }
    } catch (err: any) {
      setValidationResult({
        valid: false,
        message: err.message || 'Gagal terhubung ke API'
      });
    } finally {
      setIsValidatingKey(false);
    }
  };

  const handleGenerate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (aiProvider !== 'gemini' && !activeApiKey) {
      setError(`Silakan masukkan API Key ${activeProviderLabel}.`);
      return;
    }

    if (!prompt && attachments.length === 0) {
      setError('Silakan masukkan deskripsi fitur (Feature Requirements) atau unggah screenshot.');
      promptRef.current?.focus();
      return;
    }

    setIsLoading(true);
    setError(null);
    setSuccessMessage(null);
    setTestCases([]);
    setSyncResults([]);

    try {
      const generated = await generateTestCases(prompt, activeAIConfig, attachments);
      setTestCases(generated);
      setSuccessMessage(`Berhasil menghasilkan ${generated.length} test case menggunakan ${activeProviderLabel} (${activeModelName}).`);
    } catch (err: any) {
      setError(err.message || 'Generation failed');
    } finally {
      setIsLoading(false);
    }
  };

  // Sync to ClickUp
  const handleCreateInClickUp = async () => {
    if (!clickUpToken || !clickUpListId || !appsScriptUrl) {
      setError('Missing ClickUp configuration (Token, List ID, or Proxy URL).');
      return;
    }
    setIsSyncing(true);
    setError(null);
    try {
      const results = await Promise.all(
        testCases.map(tc => {
          const title = `[${platform || 'N/A'}][${packageName || 'N/A'}][${featureMenu || 'N/A'}] ${tc.title}`;
          return createClickUpTask(
            { ...tc, title },
            clickUpToken,
            clickUpListId,
            appsScriptUrl,
            clickUpTag ? [clickUpTag] : [],
            clickUpType,
            executionType
          );
        })
      );
      setSyncResults(results);
      setSuccessMessage(`Finished syncing ${testCases.length} tasks to ClickUp.`);
    } catch (err: any) {
      setError(err.message || 'Error syncing to ClickUp');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleServerUrlChange = (val: string) => {
    setHulyServerUrl(val);
    const parsed = parseHulyUrl(val);
    if (parsed.workspacePath) {
      setHulyWorkspaceId(parsed.workspacePath);
    }
    if (parsed.spaceId) {
      setHulyProjectId(parsed.spaceId);
    }
    if (parsed.suiteId) {
      setHulySuiteId(parsed.suiteId);
    }
  };

  const handleHulyLogin = async () => {
    if (!hulyServerUrl.trim()) {
      setError('Silakan isi Huly Server URL terlebih dahulu (contoh: https://huly.assetfindr.com).');
      return;
    }
    if (!hulyEmail || !hulyPassword) {
      setError('Silakan isi Email dan Password Huly Anda.');
      return;
    }
    setIsHulyLoggingIn(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await loginHuly(hulyServerUrl, hulyEmail, hulyPassword);
      setHulyToken(res.token);
      if (res.workspaceId) setHulyWorkspaceId(res.workspaceId);
      if (res.projectId && !hulyProjectId) setHulyProjectId(res.projectId);
      const { origin } = parseHulyUrl(hulyServerUrl);
      setSuccessMessage(`Berhasil login ke Huly (${origin}). Token & Workspace terdeteksi.`);
    } catch (err: any) {
      setError(err.message || 'Gagal login ke Huly.');
    } finally {
      setIsHulyLoggingIn(false);
    }
  };

  const handleFetchHulyProjects = async () => {
    if (!hulyServerUrl.trim()) {
      setError('Silakan isi Huly Server URL terlebih dahulu (contoh: https://huly.assetfindr.com).');
      return;
    }
    if (!hulyEmail || !hulyPassword || !hulyWorkspaceId) {
      setError('Silakan isi Huly Server URL, Workspace ID, Email, dan Password untuk mengambil daftar project.');
      return;
    }
    setIsFetchingProjects(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const { origin } = parseHulyUrl(hulyServerUrl);
      const list = await fetchHulyProjects({
        serverUrl: origin,
        workspace: hulyWorkspaceId,
        email: hulyEmail,
        password: hulyPassword,
      });
      setHulyProjects(list);
      if (list.length > 0 && !hulyProjectId) {
        setHulyProjectId(list[0].identifier || list[0]._id);
      }
      setSuccessMessage(`Ditemukan ${list.length} project di workspace "${hulyWorkspaceId}".`);
    } catch (err: any) {
      setError(err.message || 'Gagal mengambil daftar project dari Huly.');
    } finally {
      setIsFetchingProjects(false);
    }
  };

  const handleCreateInHuly = async () => {
    if (testCases.length === 0) {
      setError('Belum ada test case yang dibuat. Silakan generate test case terlebih dahulu.');
      return;
    }

    if (hulyAuthMode === 'credentials' || (hulyEmail && hulyPassword)) {
      if (!hulyServerUrl.trim()) {
        setError('Silakan isi Huly Server URL (contoh: https://huly.assetfindr.com).');
        return;
      }
      if (!hulyEmail || !hulyPassword) {
        setError('Silakan lengkapi Email dan Password Huly.');
        return;
      }
      if (!hulyWorkspaceId) {
        setError('Silakan isi Workspace ID Huly (contoh: qa).');
        return;
      }
      if (!hulyProjectId) {
        setError('Silakan isi Project Identifier (contoh: NEW_F), Nama Project, atau _id Huly.');
        return;
      }

      setIsSyncing(true);
      setError(null);
      setSuccessMessage(null);

      try {
        const { origin } = parseHulyUrl(hulyServerUrl);
        const formattedTestCases = testCases.map(tc => ({
          ...tc,
          title: `[${platform || 'N/A'}][${packageName || 'N/A'}][${featureMenu || 'N/A'}] ${tc.title}`
        }));

        const res = await importDirectToHulyApi({
          serverUrl: origin,
          workspace: hulyWorkspaceId,
          email: hulyEmail,
          password: hulyPassword,
          spaceId: hulyProjectId,
          projectIdentifier: hulyProjectId,
          milestoneId: hulyMilestoneId,
          suiteId: hulySuiteId,
          targetModule: hulyTargetModule,
          testCases: formattedTestCases,
        });

        if (res.createdItems && res.createdItems.length > 0) {
          setSyncResults(
            res.createdItems.map(item => ({
              success: item.success,
              id: item.identifier || item.id,
              message: item.success ? `Created ${item.identifier}` : (item.error || 'Failed')
            }))
          );
        }

        if (res.errors && res.errors.length > 0) {
          setError(`Sebagian item gagal: ${res.errors.slice(0, 3).join(' | ')}`);
        }
        setSuccessMessage(res.message);
      } catch (err: any) {
        setError(err.message || 'Gagal mengimpor langsung ke Huly.');
      } finally {
        setIsSyncing(false);
      }
      return;
    }

    if (!hulyWorkspaceId && !hulyEndpointUrl) {
      setError('Missing Huly Workspace ID or Endpoint URL.');
      return;
    }
    setIsSyncing(true);
    setError(null);
    try {
      const results = await Promise.all(
        testCases.map(tc => {
          const title = `[${platform || 'N/A'}][${packageName || 'N/A'}][${featureMenu || 'N/A'}] ${tc.title}`;
          return createHulyTask(
            { ...tc, title },
            {
              token: hulyToken,
              workspaceId: hulyWorkspaceId,
              projectId: hulyProjectId,
              serverUrl: hulyServerUrl,
              endpointUrl: hulyEndpointUrl,
              tags: clickUpTag ? [clickUpTag] : [],
              type: clickUpType,
              executionType,
              targetModule: hulyTargetModule,
            }
          );
        })
      );
      setSyncResults(results);
      const destinationName = hulyTargetModule === 'test-management' ? 'Huly Test Management' : 'Huly Tracker';
      setSuccessMessage(`Finished creating ${testCases.length} tasks in ${destinationName}.`);
    } catch (err: any) {
      setError(err.message || 'Error creating tasks in Huly');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleCopyHulyMarkdown = async () => {
    if (testCases.length === 0) return;
    const md = formatTestCasesForHulyMarkdown(testCases, {
      platform,
      packageName,
      featureMenu,
      tag: clickUpTag,
    });
    try {
      await navigator.clipboard.writeText(md);
      setSuccessMessage('Huly-formatted Markdown copied to clipboard.');
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch {
      setError('Failed to copy Markdown.');
    }
  };

  const handleDownloadHulyScript = () => {
    if (testCases.length === 0) return;
    const script = generateHulyNodeScript(testCases, {
      serverUrl: hulyServerUrl,
      workspaceId: hulyWorkspaceId,
      email: hulyEmail,
      password: hulyPassword,
      projectId: hulyProjectId,
      milestoneId: hulyMilestoneId,
    });
    const blob = new Blob([script], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'import-huly.js';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setSuccessMessage('Downloaded import-huly.js. Run "node import-huly.js" in your terminal.');
    setTimeout(() => setSuccessMessage(null), 5000);
  };

  const handleCopyHulyScript = async () => {
    if (testCases.length === 0) return;
    const script = generateHulyNodeScript(testCases, {
      serverUrl: hulyServerUrl,
      workspaceId: hulyWorkspaceId,
      email: hulyEmail,
      password: hulyPassword,
      projectId: hulyProjectId,
      milestoneId: hulyMilestoneId,
    });
    try {
      await navigator.clipboard.writeText(script);
      setSuccessMessage('Node.js importer script copied to clipboard.');
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch {
      setError('Failed to copy script.');
    }
  };

  const handleDownloadCsv = () => {
    if (testCases.length === 0) return;
    const csvContent = generateTestCasesCsv(testCases);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'testcases.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setSuccessMessage('Downloaded testcases.csv.');
    setTimeout(() => setSuccessMessage(null), 4000);
  };

  const loadSampleSpec = () => {
    setPrompt(SAMPLE_PROMPT);
    if (!platform) setPlatform('Web');
    if (!packageName) setPackageName('Auth');
    if (!featureMenu) setFeatureMenu('Sign In');
    promptRef.current?.focus();
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 transition-colors duration-200">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-zinc-950/95 backdrop-blur border-b border-zinc-200 dark:border-zinc-800">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single wordmark */}
          <a
            href="#engine"
            className="text-lg font-bold tracking-tight text-zinc-950 dark:text-white whitespace-nowrap shrink-0"
          >
            QA Assistant Studio
          </a>

          {/* Zone 2: Clean single-line navigation links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600 dark:text-zinc-400">
            <a
              href="#engine"
              className="hover:text-zinc-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Engine &amp; Prompt
            </a>
            <a
              href="#integration"
              className="hover:text-zinc-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Target Sync
            </a>
            <a
              href="#suite"
              className="hover:text-zinc-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Test Suite
            </a>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            <Button
              type="button"
              onClick={() => handleGenerate()}
              disabled={isLoading}
              className="!py-2 !px-4 text-xs"
            >
              {isLoading ? (
                <>
                  <Loader /> Generating...
                </>
              ) : (
                'Generate Cases'
              )}
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-[1440px] mx-auto px-4 sm:px-8 py-6 space-y-6">
        {/* Workspace Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-zinc-200 dark:border-zinc-800">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950 dark:text-white">
              Gherkin Test Case Workbench
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span>{activeProviderLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{activeModelName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{testCases.length} generated cases</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Target Integration Switch */}
            <div className="flex items-center gap-1 p-1 bg-zinc-200/70 dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setIntegrationTarget('huly')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  integrationTarget === 'huly'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                }`}
              >
                Huly Sync
              </button>
              <button
                type="button"
                onClick={() => setIntegrationTarget('clickup')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  integrationTarget === 'clickup'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                }`}
              >
                ClickUp
              </button>
            </div>

            {/* Theme Switch */}
            <button
              type="button"
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
            >
              {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
            </button>
          </div>
        </div>

        {/* Notifications */}
        {error && (
          <div className="p-3.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 rounded-xl text-xs sm:text-sm flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div className="flex-1 font-medium">{error}</div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-red-500 hover:text-red-800 dark:hover:text-red-200 p-0.5 cursor-pointer"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {successMessage && (
          <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 rounded-xl text-xs sm:text-sm flex items-start gap-3">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="flex-1 font-medium">{successMessage}</div>
            <button
              type="button"
              onClick={() => setSuccessMessage(null)}
              className="text-emerald-600 hover:text-emerald-900 dark:hover:text-emerald-200 p-0.5 cursor-pointer"
              aria-label="Dismiss message"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Main 12-Column Workbench */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Section 1: AI Engine & Prompt (5 cols) */}
          <section
            id="engine"
            className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl divide-y divide-zinc-100 dark:divide-zinc-800"
          >
            {/* Header */}
            <div className="p-5 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
                  01. AI Engine &amp; Prompt
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Configure model credentials and feature specifications
                </p>
              </div>
              <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
                {activeProviderLabel}
              </span>
            </div>

            {/* Provider Segmented Tabs & Credentials */}
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-3 gap-1 p-1 bg-zinc-100 dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    setAiProvider('gemini');
                    setValidationResult(null);
                  }}
                  className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    aiProvider === 'gemini'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                  }`}
                >
                  Gemini
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAiProvider('deepseek');
                    setValidationResult(null);
                  }}
                  className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    aiProvider === 'deepseek'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                  }`}
                >
                  DeepSeek
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAiProvider('claude');
                    setValidationResult(null);
                  }}
                  className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    aiProvider === 'claude'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                  }`}
                >
                  Claude
                </button>
              </div>

              {/* Provider Specific Fields */}
              {aiProvider === 'gemini' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5 text-zinc-400" /> Gemini API Key
                    </label>
                    <button
                      type="button"
                      onClick={handleValidateKey}
                      disabled={isValidatingKey}
                      className="text-xs text-teal-700 dark:text-teal-400 hover:underline font-medium inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${isValidatingKey ? 'animate-spin' : ''}`} />
                      {isValidatingKey ? 'Testing...' : 'Test Key'}
                    </button>
                  </div>
                  <Input
                    type="password"
                    value={geminiApiKey}
                    onChange={e => {
                      setGeminiApiKey(e.target.value);
                      setValidationResult(null);
                    }}
                    placeholder="Optional (uses server key) or AIzaSy..."
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                        Model
                      </label>
                      <Select value={geminiModel} onChange={e => setGeminiModel(e.target.value)}>
                        <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Recommended)</option>
                        <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite (Fast)</option>
                      </Select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                        Capabilities
                      </label>
                      <div className="text-xs text-zinc-600 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800">
                        Native image vision
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {aiProvider === 'deepseek' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5 text-zinc-400" /> DeepSeek API Key
                    </label>
                    <button
                      type="button"
                      onClick={handleValidateKey}
                      disabled={isValidatingKey || !deepseekApiKey}
                      className="text-xs text-teal-700 dark:text-teal-400 hover:underline font-medium inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${isValidatingKey ? 'animate-spin' : ''}`} />
                      {isValidatingKey ? 'Testing...' : 'Test Key'}
                    </button>
                  </div>
                  <Input
                    type="password"
                    value={deepseekApiKey}
                    onChange={e => {
                      setDeepseekApiKey(e.target.value);
                      setValidationResult(null);
                    }}
                    placeholder="sk-..."
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                        Model
                      </label>
                      <Select value={deepseekModel} onChange={e => setDeepseekModel(e.target.value)}>
                        <option value="deepseek-chat">DeepSeek-V3 (Chat)</option>
                        <option value="deepseek-reasoner">DeepSeek-R1 (Reasoner)</option>
                      </Select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                        Base URL
                      </label>
                      <Input
                        value={deepseekBaseUrl}
                        onChange={e => setDeepseekBaseUrl(e.target.value)}
                        placeholder="https://api.deepseek.com"
                      />
                    </div>
                  </div>
                </div>
              )}

              {aiProvider === 'claude' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5 text-zinc-400" /> Anthropic Claude API Key
                    </label>
                    <button
                      type="button"
                      onClick={handleValidateKey}
                      disabled={isValidatingKey || !claudeApiKey}
                      className="text-xs text-teal-700 dark:text-teal-400 hover:underline font-medium inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${isValidatingKey ? 'animate-spin' : ''}`} />
                      {isValidatingKey ? 'Testing...' : 'Test Key'}
                    </button>
                  </div>
                  <Input
                    type="password"
                    value={claudeApiKey}
                    onChange={e => {
                      setClaudeApiKey(e.target.value);
                      setValidationResult(null);
                    }}
                    placeholder="sk-ant-api03-..."
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                        Claude Model
                      </label>
                      <Select value={claudeModel} onChange={e => setClaudeModel(e.target.value)}>
                        <option value="claude-sonnet-4-20250514">Claude Sonnet 4</option>
                        <option value="claude-opus-4-20250514">Claude Opus 4</option>
                        <option value="claude-3-7-sonnet-20250219">Claude 3.7 Sonnet</option>
                        <option value="claude-3-5-haiku-20241022">Claude 3.5 Haiku</option>
                      </Select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                        Base URL
                      </label>
                      <Input
                        value={claudeBaseUrl}
                        onChange={e => setClaudeBaseUrl(e.target.value)}
                        placeholder="https://api.anthropic.com"
                      />
                    </div>
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Supports native screenshot parsing via Claude Vision (JPEG, PNG, GIF, WebP).
                  </p>
                </div>
              )}

              {validationResult && (
                <div
                  className={`p-2.5 rounded-lg text-xs flex items-center gap-2 border ${
                    validationResult.valid
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                      : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300'
                  }`}
                >
                  {validationResult.valid ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                  )}
                  <span className="truncate">{validationResult.message}</span>
                </div>
              )}
            </div>

            {/* Strategy & Requirements */}
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  QA Strategy Focus
                </label>
                <Select value={qaPersona} onChange={e => setQaPersona(e.target.value as QAPersona)}>
                  <option value="comprehensive">Standard Senior QA (Balanced Coverage)</option>
                  <option value="bdd-outline">BDD Scenario Outline Specialist</option>
                  <option value="edge-cases-security">Edge Cases &amp; Security Resilience</option>
                  <option value="api-backend">API &amp; Backend Integration</option>
                  <option value="mobile-ui">Mobile &amp; Responsive UI/UX</option>
                </Select>
                <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                  {QA_PERSONA_DESCRIPTIONS[qaPersona]?.hint}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-zinc-400" /> Feature Requirements
                  </label>
                  <button
                    type="button"
                    onClick={loadSampleSpec}
                    className="text-xs text-teal-700 dark:text-teal-400 hover:underline font-medium cursor-pointer"
                  >
                    Load Sample
                  </button>
                </div>
                <TextArea
                  ref={promptRef}
                  value={prompt}
                  onChange={e => setPrompt(e.target.value)}
                  onPaste={handlePaste}
                  placeholder="Describe your feature flow, user stories, acceptance criteria, or paste screenshots here..."
                  rows={5}
                />
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedAISettings(!showAdvancedAISettings)}
                  className="text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200 inline-flex items-center gap-1 transition-colors cursor-pointer"
                >
                  {showAdvancedAISettings ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  {showAdvancedAISettings ? 'Hide Custom Instructions' : 'Add Custom Instructions'}
                </button>
                {showAdvancedAISettings && (
                  <div className="mt-2.5">
                    <TextArea
                      value={customInstructions}
                      onChange={e => setCustomInstructions(e.target.value)}
                      placeholder="e.g. Gunakan Bahasa Indonesia untuk judul skenario, sertakan role Admin dan Staff..."
                      rows={2}
                    />
                  </div>
                )}
              </div>

              {/* Attachments */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5 text-zinc-400" />
                    <span>Screenshots</span>
                    <span className="font-mono tabular-nums text-zinc-400">({attachments.length})</span>
                  </label>
                  {attachments.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAttachments([])}
                      className="text-xs text-red-600 dark:text-red-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> Clear
                    </button>
                  )}
                </div>

                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  multiple
                  className="hidden"
                  accept="image/*"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-2.5 px-4 bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 rounded-lg text-xs font-medium border border-dashed border-zinc-300 dark:border-zinc-700 transition-colors cursor-pointer"
                >
                  Attach Screenshot Images
                </button>

                {attachments.length > 0 && (
                  <div className="mt-2.5 space-y-1.5 max-h-32 overflow-y-auto custom-scrollbar">
                    {attachments.map((a, i) => (
                      <div
                        key={i}
                        className="bg-zinc-50 dark:bg-zinc-950 px-3 py-1.5 rounded-lg text-xs flex items-center justify-between border border-zinc-200 dark:border-zinc-800"
                      >
                        <span className="truncate max-w-[240px] text-zinc-700 dark:text-zinc-300 font-mono">
                          {a.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeAttachment(i)}
                          className="text-zinc-400 hover:text-red-600 dark:hover:text-red-400 p-1 cursor-pointer"
                          aria-label={`Remove ${a.name}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Submit */}
            <div className="p-5">
              <Button
                type="button"
                onClick={() => handleGenerate()}
                disabled={isLoading || (aiProvider !== 'gemini' && !activeApiKey)}
                className="w-full py-2.5 text-sm"
              >
                {isLoading ? (
                  <>
                    <Loader /> Generating with {activeProviderLabel}...
                  </>
                ) : (
                  `Generate Gherkin Test Cases (${activeProviderLabel})`
                )}
              </Button>
            </div>
          </section>

          {/* Section 2: Target Metadata & Sync (7 cols) */}
          <section
            id="integration"
            className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl divide-y divide-zinc-100 dark:divide-zinc-800"
          >
            {/* Header */}
            <div className="p-5 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
                  {integrationTarget === 'huly'
                    ? '02. Huly Workspace & Sync'
                    : '02. ClickUp Configuration'}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Classification prefixes and direct workspace publishing
                </p>
              </div>
              <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
                {integrationTarget === 'huly' ? 'Huly Direct Sync' : 'ClickUp REST Proxy'}
              </span>
            </div>

            {/* Common Metadata Fields */}
            <div className="p-5 space-y-3">
              <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Target Metadata &amp; Classification
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Platform
                  </label>
                  <Input value={platform} onChange={e => setPlatform(e.target.value)} placeholder="e.g. Web / Android" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Package / Module
                  </label>
                  <Input value={packageName} onChange={e => setPackageName(e.target.value)} placeholder="e.g. Auth / Asset" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Feature Menu
                  </label>
                  <Input value={featureMenu} onChange={e => setFeatureMenu(e.target.value)} placeholder="e.g. Login Page" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Sprint / Tag
                  </label>
                  <Input value={clickUpTag} onChange={e => setClickUpTag(e.target.value)} placeholder="e.g. Sprint-1" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Task Type
                  </label>
                  <Select value={clickUpType} onChange={e => setClickUpType(e.target.value)}>
                    <option value="Test Case">Test Case</option>
                    <option value="Bug">Bug</option>
                    <option value="Task">Task</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Execution Mode
                  </label>
                  <Select value={executionType} onChange={e => setExecutionType(e.target.value)}>
                    <option value="Manual">Manual</option>
                    <option value="To Automate">To Automate</option>
                  </Select>
                </div>
              </div>
            </div>

            {/* Target Specific Configuration */}
            {integrationTarget === 'huly' ? (
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-7">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1 flex items-center gap-1.5">
                      <Server className="w-3.5 h-3.5 text-zinc-400" /> Huly Server URL
                    </label>
                    <Input
                      value={hulyServerUrl}
                      onChange={e => handleServerUrlChange(e.target.value)}
                      placeholder="https://huly.assetfindr.com"
                    />
                    <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                      Paste URL Huly self-hosted Anda (host, workspace, &amp; project ID otomatis terdeteksi).
                    </p>
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-zinc-400" /> Target Module
                    </label>
                    <Select value={hulyTargetModule} onChange={e => setHulyTargetModule(e.target.value as any)}>
                      <option value="test-management">Test Management Repository</option>
                      <option value="issues">Issues &amp; Tasks Tracker</option>
                    </Select>
                  </div>
                </div>

                {/* Auth Mode */}
                <div className="space-y-3 pt-1">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      Authentication Method
                    </span>
                    <div className="flex bg-zinc-100 dark:bg-zinc-950 p-1 rounded-lg border border-zinc-200 dark:border-zinc-800 self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={() => setHulyAuthMode('credentials')}
                        className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          hulyAuthMode === 'credentials'
                            ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        Email &amp; Password
                      </button>
                      <button
                        type="button"
                        onClick={() => setHulyAuthMode('token')}
                        className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          hulyAuthMode === 'token'
                            ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        API Token
                      </button>
                    </div>
                  </div>

                  {hulyAuthMode === 'credentials' ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                            Huly Email
                          </label>
                          <Input
                            type="email"
                            value={hulyEmail}
                            onChange={e => setHulyEmail(e.target.value)}
                            placeholder="qa@company.com"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                            Huly Password
                          </label>
                          <Input
                            type="password"
                            value={hulyPassword}
                            onChange={e => setHulyPassword(e.target.value)}
                            placeholder="Your Huly password"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                        <span>
                          Direct client via <code className="font-mono text-zinc-700 dark:text-zinc-300">@hcengineering/api-client</code>
                        </span>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={handleFetchHulyProjects}
                            disabled={isFetchingProjects || !hulyServerUrl.trim() || !hulyEmail || !hulyPassword || !hulyWorkspaceId}
                            className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline disabled:opacity-40 cursor-pointer"
                          >
                            {isFetchingProjects ? 'Loading Projects...' : 'Fetch Projects'}
                          </button>
                          <button
                            type="button"
                            onClick={handleHulyLogin}
                            disabled={isHulyLoggingIn || !hulyServerUrl.trim() || !hulyEmail || !hulyPassword}
                            className="text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:underline disabled:opacity-40 cursor-pointer"
                          >
                            {isHulyLoggingIn ? 'Detecting...' : 'Detect Token'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                        Personal Access Token
                      </label>
                      <Input
                        type="password"
                        value={hulyToken}
                        onChange={e => setHulyToken(e.target.value)}
                        placeholder="Paste Huly Personal API Token"
                      />
                    </div>
                  )}
                </div>

                {/* Fetched Projects Quick Picker */}
                {hulyProjects.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      Select Detected Huly Project
                    </label>
                    <Select
                      value={hulyProjects.some(p => p.identifier === hulyProjectId || p._id === hulyProjectId) ? hulyProjectId : ''}
                      onChange={e => {
                        if (e.target.value) setHulyProjectId(e.target.value);
                      }}
                    >
                      <option value="">-- Choose a project ({hulyProjects.length}) --</option>
                      {hulyProjects.map(p => (
                        <option key={p._id} value={p.identifier || p._id}>
                          {p.name} ({p.identifier})
                        </option>
                      ))}
                    </Select>
                  </div>
                )}

                {/* Workspace / Project Identifier / Milestone or Suite */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Workspace ID
                    </label>
                    <Input
                      value={hulyWorkspaceId}
                      onChange={e => setHulyWorkspaceId(e.target.value)}
                      onBlur={() => {
                        const normalized = normalizeHulyWorkspaceSlug(hulyWorkspaceId);
                        if (normalized !== hulyWorkspaceId) setHulyWorkspaceId(normalized);
                      }}
                      placeholder="e.g. qa"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Project Identifier / Name / ID
                    </label>
                    <Input
                      value={hulyProjectId}
                      onChange={e => setHulyProjectId(e.target.value)}
                      placeholder="e.g. NEW_F or New Feature"
                    />
                  </div>
                  {hulyTargetModule === 'issues' ? (
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                        Milestone ID (Optional)
                      </label>
                      <Input
                        value={hulyMilestoneId}
                        onChange={e => setHulyMilestoneId(e.target.value)}
                        placeholder="Leave empty if none"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                        Test Suite ID (Optional)
                      </label>
                      <Input
                        value={hulySuiteId}
                        onChange={e => setHulySuiteId(e.target.value)}
                        placeholder="6a699580394658..."
                      />
                    </div>
                  )}
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowAdvancedHulyOptions(!showAdvancedHulyOptions)}
                    className="text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200 inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    {showAdvancedHulyOptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    {showAdvancedHulyOptions ? 'Hide Custom Endpoint' : 'Custom Webhook / REST Endpoint'}
                  </button>
                  {showAdvancedHulyOptions && (
                    <div className="mt-2.5">
                      <Input
                        value={hulyEndpointUrl}
                        onChange={e => setHulyEndpointUrl(e.target.value)}
                        placeholder={`${(hulyServerUrl.trim() ? parseHulyUrl(hulyServerUrl).origin : 'https://huly.assetfindr.com')}/v1/issues`}
                      />
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-3">
                  <div className="flex flex-col sm:flex-row gap-3 items-stretch">
                    <Button
                      type="button"
                      onClick={handleCreateInHuly}
                      disabled={isSyncing || testCases.length === 0}
                      className="flex-1 text-sm"
                    >
                      {isSyncing ? (
                        <>
                          <Loader /> Importing to Huly...
                        </>
                      ) : (
                        <>
                          <Send className="w-4 h-4" />
                          {testCases.length === 0
                            ? 'Sync to Huly'
                            : `Upload ${testCases.length} Cases to ${hulyTargetModule === 'test-management' ? 'Test Suite' : 'Tracker'}`}
                        </>
                      )}
                    </Button>

                    <a
                      href={(() => {
                        const base = hulyServerUrl.trim() ? parseHulyUrl(hulyServerUrl).origin : 'https://huly.app';
                        const wsSlug = normalizeHulyWorkspaceSlug(hulyWorkspaceId);
                        if (!wsSlug) return base;
                        if (hulyTargetModule === 'test-management') {
                          return hulyProjectId
                            ? `${base}/workbench/${wsSlug}/test-management`
                            : `${base}/workbench/${wsSlug}/test-management`;
                        }
                        return hulyProjectId
                          ? `${base}/workbench/${wsSlug}/tracker/${hulyProjectId}/issues`
                          : `${base}/workbench/${wsSlug}/issues`;
                      })()}
                      target="_blank"
                      rel="noreferrer"
                      className="py-2.5 px-4 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-lg text-xs font-semibold border border-zinc-200 dark:border-zinc-700 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open Huly
                    </a>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadHulyScript}
                      disabled={testCases.length === 0}
                      className="py-2 px-3 bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-800 transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                    >
                      import-huly.js
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyHulyScript}
                      disabled={testCases.length === 0}
                      className="py-2 px-3 bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-800 transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy Script
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadCsv}
                      disabled={testCases.length === 0}
                      className="py-2 px-3 bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-800 transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" /> Download CSV
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyHulyMarkdown}
                      disabled={testCases.length === 0}
                      className="py-2 px-3 bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-800 transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy Markdown
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      ClickUp API Token
                    </label>
                    <Input type="password" value={clickUpToken} onChange={e => setClickUpToken(e.target.value)} placeholder="pk_..." />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      List ID
                    </label>
                    <Input value={clickUpListId} onChange={e => setClickUpListId(e.target.value)} placeholder="e.g. 901200123" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Apps Script Proxy URL
                  </label>
                  <Input value={appsScriptUrl} onChange={e => setAppsScriptUrl(e.target.value)} placeholder="https://script.google.com/..." />
                </div>

                <div className="pt-2">
                  <Button
                    type="button"
                    onClick={handleCreateInClickUp}
                    disabled={isSyncing || testCases.length === 0}
                    className="w-full py-2.5 text-sm"
                  >
                    {isSyncing ? <Loader /> : <FolderKanban className="w-4 h-4" />}
                    {isSyncing ? 'Syncing to ClickUp...' : `Sync ${testCases.length} Tasks to ClickUp`}
                  </Button>
                </div>
              </div>
            )}
          </section>

          {/* Section 3: Generated Test Suite (12 cols) */}
          <section
            id="suite"
            className="lg:col-span-12 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-4">
              <div>
                <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
                  {viewMode === 'table' ? '03. Table Review & Spreadsheet Editor' : '03. Generated Test Cases'}
                </h2>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 flex items-center gap-2 font-mono tabular-nums">
                  <span>{filteredIndexedCases.length} shown</span>
                  <span aria-hidden="true">·</span>
                  <span>{testCases.length} total</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {/* Search */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Filter cases..."
                    className="pl-8 pr-3 py-1.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 outline-none focus:border-teal-600 w-44 sm:w-52"
                  />
                </div>

                {/* Priority Filter */}
                <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800">
                  {(['ALL', 'Urgent', 'High', 'Medium', 'Low'] as const).map(level => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => setPriorityFilter(level)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        priorityFilter === level
                          ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                      }`}
                    >
                      {level === 'ALL' ? 'All' : level}
                    </button>
                  ))}
                </div>

                {/* View Mode */}
                <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setViewMode('card')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      viewMode === 'card'
                        ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" /> Cards
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      viewMode === 'table'
                        ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                    }`}
                  >
                    <Table className="w-3.5 h-3.5" /> Table
                  </button>
                </div>
              </div>
            </div>

            <div className="min-h-[240px]">
              {isLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[1, 2, 3, 4].map(n => (
                    <div
                      key={n}
                      className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 space-y-3 animate-pulse"
                    >
                      <div className="h-4 bg-zinc-200 dark:bg-zinc-800 rounded w-2/3" />
                      <div className="h-32 bg-zinc-200/70 dark:bg-zinc-800/70 rounded" />
                      <div className="h-3 bg-zinc-200 dark:bg-zinc-800 rounded w-1/4" />
                    </div>
                  ))}
                </div>
              ) : testCases.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-12 text-center space-y-3 bg-zinc-50 dark:bg-zinc-950/60 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800">
                  <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                    No test cases generated yet.
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md">
                    Choose Gemini, DeepSeek, or Claude, enter your API key and feature requirements, then click Generate Cases.
                  </p>
                  <button
                    type="button"
                    onClick={loadSampleSpec}
                    className="mt-1 px-4 py-2 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-zinc-300 dark:border-zinc-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Load Sample Feature Spec
                  </button>
                </div>
              ) : viewMode === 'card' ? (
                filteredIndexedCases.length === 0 ? (
                  <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl">
                    No test cases match your current filter.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filteredIndexedCases.map(({ tc, index }) => (
                      <TestCaseCard
                        key={index}
                        index={index}
                        testCase={tc}
                        result={syncResults[index]}
                        onUpdate={(i, updated) => {
                          const newCases = [...testCases];
                          newCases[i] = updated;
                          setTestCases(newCases);
                        }}
                        onDelete={(i) => {
                          setTestCases(prev => prev.filter((_, idx) => idx !== i));
                        }}
                      />
                    ))}
                  </div>
                )
              ) : (
                <ReviewTable
                  testCases={filteredIndexedCases.map(item => item.tc)}
                  platform={platform}
                  packageName={packageName}
                  featureMenu={featureMenu}
                  clickUpTag={clickUpTag}
                  onUpdate={(filteredIdx, updated) => {
                    const originalIdx = filteredIndexedCases[filteredIdx]?.index;
                    if (originalIdx === undefined) return;
                    const newCases = [...testCases];
                    newCases[originalIdx] = updated;
                    setTestCases(newCases);
                  }}
                  onSetTestCases={(cases) => setTestCases(cases)}
                  onAddTestCase={() => {
                    setTestCases(prev => [
                      ...prev,
                      { title: 'New Test Case', description: 'Given ...\nWhen ...\nThen ...', priority: 'Medium' }
                    ]);
                  }}
                  onDeleteTestCase={(filteredIdx) => {
                    const originalIdx = filteredIndexedCases[filteredIdx]?.index;
                    if (originalIdx === undefined) return;
                    setTestCases(prev => prev.filter((_, i) => i !== originalIdx));
                  }}
                />
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};

export default App;
