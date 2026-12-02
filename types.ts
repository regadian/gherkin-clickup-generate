
export type AIProvider = 'gemini' | 'deepseek' | 'claude';

export type QAPersona = 'comprehensive' | 'bdd-outline' | 'edge-cases-security' | 'api-backend' | 'mobile-ui';

export interface AIConfig {
  provider: AIProvider;
  geminiApiKey: string;
  geminiModel: string;
  deepseekApiKey: string;
  deepseekModel: string;
  deepseekBaseUrl: string;
  claudeApiKey: string;
  claudeModel: string;
  claudeBaseUrl: string;
  qaPersona: QAPersona;
  customInstructions?: string;
}

export interface TestCase {
  title: string;
  description: string;
  priority: 'High' | 'Medium' | 'Low' | 'Urgent';
}

export interface ClickUpResult {
  success: boolean;
  message: string;
  clickUpId?: string;
}

export interface SyncResult {
  success: boolean;
  message: string;
  id?: string;
  url?: string;
}

export type IntegrationTarget = 'huly' | 'clickup';

export interface AutomationCode {
  stepDefinition: string;
  pageObject: string;
}

export interface Attachment {
  name: string;
  data: string;
  mimeType: string;
}

