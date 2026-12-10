interface ChatRequest {
  message: string;
  session_id?: string | null;
  language?: string;
  hasAttachment?: boolean;
  use_rag?: boolean;
  image_base64?: string;
  image_mime_type?: string;
}

interface ChatResponse {
  response: string;
  sources?: string[];
}

interface DocumentUploadRequest {
  file: File;
  document_type: string;
}

interface DocumentResponse {
  document_id: string;
  filename: string;
  status: string;
}

interface Document {
  document_id: string;
  filename: string;
  size: number;
  last_modified: number;
}

interface DocumentListResponse {
  documents: Document[];
}

interface StreamCallbacks {
  onToken: (token: string) => void;
  onSources: (sources: string[]) => void;
  onSession?: (sessionId: string) => void;
  onStep?: (step: string, detail: string) => void;
  onDone: () => void;
  onError: (error: Error) => void;
}

class ApiService {
  private baseUrl: string;
  private getToken: (() => Promise<string | null>) | null = null;

  constructor() {
    this.baseUrl = import.meta.env.VITE_POLYGLOT === 'true' ? '/api' : 'http://localhost:8000';
  }

  /** Set token provider for MSAL auth */
  setTokenProvider(fn: () => Promise<string | null>) {
    this.getToken = fn;
  }

  private async authHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = {};
    if (this.getToken) {
      const token = await this.getToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }
    return headers;
  }

  private async fetchWithAuth(url: string, init: RequestInit = {}): Promise<Response> {
    const auth = await this.authHeaders();
    const headers = { ...auth, ...(init.headers as Record<string, string> || {}) };
    return fetch(url, { ...init, headers });
  }

  async sendMessage(request: ChatRequest): Promise<ChatResponse> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: request.message,
        language: request.language || '日本語',
        hasAttachment: request.hasAttachment || false,
        use_rag: request.use_rag !== undefined ? request.use_rag : true,
      }),
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return await response.json();
  }

  async sendMessageStream(request: ChatRequest, callbacks: StreamCallbacks): Promise<void> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: request.message,
        session_id: request.session_id || null,
        language: request.language || '日本語',
        hasAttachment: request.hasAttachment || false,
        use_rag: request.use_rag !== undefined ? request.use_rag : true,
        image_base64: request.image_base64 || null,
        image_mime_type: request.image_mime_type || null,
      }),
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error('No response body');

    const decoder = new TextDecoder();
    let buffer = '';
    let completed = false;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const data = JSON.parse(line.slice(6));

          if (data.type === 'token') {
            callbacks.onToken(data.content);
          } else if (data.type === 'sources') {
            callbacks.onSources(data.sources);
          } else if (data.type === 'session') {
            callbacks.onSession?.(data.session_id);
          } else if (data.type === 'step') {
            callbacks.onStep?.(data.step, data.detail);
          } else if (data.type === 'error') {
            throw new Error(data.detail || 'Agent error');
          } else if (data.type === 'done') {
            completed = true;
            callbacks.onDone();
          }
        }
      }
      if (!completed) throw new Error('Stream ended before completion');
    } catch (error) {
      callbacks.onError(error instanceof Error ? error : new Error('Stream error'));
    }
  }

  async uploadDocument(request: DocumentUploadRequest): Promise<DocumentResponse> {
    const formData = new FormData();
    formData.append('file', request.file);
    formData.append('document_type', request.document_type);

    const response = await this.fetchWithAuth(`${this.baseUrl}/upload`, {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return await response.json();
  }

  async getDocuments(): Promise<DocumentListResponse> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/documents`);
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return await response.json();
  }

  async deleteDocument(documentId: string): Promise<void> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/documents/${documentId}`, {
      method: 'DELETE',
    });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
  }

  // Admin - Models
  async listModels(): Promise<LLMModel[]> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/models`);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async createModel(data: LLMModelCreate): Promise<LLMModel> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async updateModel(modelId: string, data: LLMModelUpdate): Promise<LLMModel> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/models/${modelId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  // Admin - Agents
  async listAgents(): Promise<Agent[]> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/agents`);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async getAgentPrompts(agentId: string): Promise<Prompt[]> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/agents/${agentId}/prompts`);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async updatePrompt(agentId: string, promptKey: string, content: string, updatedBy?: string): Promise<Prompt> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/prompts/${agentId}/${promptKey}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, updated_by: updatedBy || 'admin' }),
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async getPromptVersions(agentId: string, promptKey: string): Promise<Prompt[]> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/prompts/${agentId}/${promptKey}/versions`);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async rollbackPrompt(agentId: string, promptKey: string, version: number): Promise<Prompt> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/prompts/${agentId}/${promptKey}/rollback/${version}`, {
      method: 'POST',
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  // Admin - Knowledge Sources
  async listKnowledgeSources(): Promise<KnowledgeSource[]> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/knowledge-sources`);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async updateKnowledgeSource(sourceId: string, data: KnowledgeSourceUpdate): Promise<KnowledgeSource> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/knowledge-sources/${sourceId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  // Context Lab
  async testRetrieval(params: TestRetrievalRequest): Promise<TestRetrievalResponse> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/test-retrieval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async contextPreview(params: ContextPreviewRequest): Promise<ContextPreviewResponse> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/context-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async testChatStream(params: TestChatRequest, callbacks: { onToken: (t: string) => void; onDone: () => void; onError: (e: Error) => void }): Promise<void> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/test-chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

    const reader = response.body?.getReader();
    if (!reader) throw new Error('No response body');

    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const data = JSON.parse(line.slice(6));
          if (data.type === 'token') callbacks.onToken(data.content);
          else if (data.type === 'done') callbacks.onDone();
        }
      }
    } catch (error) {
      callbacks.onError(error instanceof Error ? error : new Error('Stream error'));
    }
  }

  // Tasks
  async listTasks(status?: string): Promise<Task[]> {
    const url = status ? `${this.baseUrl}/tasks?status=${status}` : `${this.baseUrl}/tasks`;
    const response = await this.fetchWithAuth(url);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async createTask(data: TaskCreate): Promise<Task> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async updateTask(taskId: string, data: TaskUpdate): Promise<Task> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/tasks/${taskId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async deleteTask(taskId: string): Promise<void> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/tasks/${taskId}`, { method: 'DELETE' });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
  }

  // Speech (STT/TTS)
  async speechToText(audioBlob: Blob): Promise<string> {
    const formData = new FormData();
    formData.append('audio', audioBlob, 'recording.webm');
    const response = await this.fetchWithAuth(`${this.baseUrl}/speech-to-text`, {
      method: 'POST',
      body: formData,
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    const data = await response.json();
    return data.text;
  }

  async textToSpeech(text: string): Promise<Blob> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/text-to-speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.blob();
  }

  // Admin - Cache
  async clearCache(): Promise<void> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/admin/cache/clear`, { method: 'POST' });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
  }

  // Sessions
  async createSession(): Promise<Session> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/sessions`, { method: 'POST' });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async listSessions(): Promise<Session[]> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/sessions`);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async getSessionMessages(sessionId: string): Promise<SessionMessage[]> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/sessions/${sessionId}/messages`);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  }

  async deleteSession(sessionId: string): Promise<void> {
    const response = await this.fetchWithAuth(`${this.baseUrl}/sessions/${sessionId}`, { method: 'DELETE' });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
  }
}

interface Session {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface SessionMessage {
  id: string;
  session_id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: string[];
  created_at: string;
}

// Admin types
interface LLMModel {
  id: string;
  name: string;
  provider: string;
  deployment_name: string;
  temperature: number | null;
  max_tokens: number | null;
  is_default: boolean;
  config: Record<string, any>;
}

interface LLMModelCreate {
  name: string;
  provider: string;
  deployment_name: string;
  temperature?: number;
  max_tokens?: number;
  is_default?: boolean;
  config?: Record<string, any>;
}

interface LLMModelUpdate {
  temperature?: number;
  max_tokens?: number;
  is_default?: boolean;
  config?: Record<string, any>;
}

interface Agent {
  id: string;
  name: string;
  display_name: string;
  description: string | null;
  agent_type: string;
  is_enabled: boolean;
}

interface Prompt {
  id: string;
  agent_id: string;
  prompt_key: string;
  content: string;
  version: number;
  is_active: boolean;
  updated_by: string | null;
  created_at: string;
}

interface KnowledgeSource {
  id: string;
  name: string;
  source_type: string;
  collection_name: string;
  config: Record<string, any>;
  is_enabled: boolean;
}

interface KnowledgeSourceUpdate {
  config?: Record<string, any>;
  is_enabled?: boolean;
}

// Context Lab types
interface TestRetrievalRequest {
  query: string;
  similarity_k?: number;
  threshold?: number;
  collection_name?: string;
}

interface ChunkResult {
  content: string;
  score: number;
  metadata: Record<string, any>;
}

interface TestRetrievalResponse {
  chunks: ChunkResult[];
  total: number;
  query: string;
}

interface ContextPreviewRequest {
  query: string;
  similarity_k?: number;
  threshold?: number;
  language?: string;
  system_prompt_override?: string;
}

interface ContextPreviewResponse {
  messages: { role: string; content: string }[];
  token_estimate: number;
}

// Task types
interface Task {
  id: string;
  title: string;
  description: string | null;
  status: 'todo' | 'in_progress' | 'done';
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface TaskCreate {
  title: string;
  description?: string;
  status?: string;
}

interface TaskUpdate {
  title?: string;
  description?: string;
  status?: string;
  sort_order?: number;
}

interface TestChatRequest {
  query: string;
  similarity_k?: number;
  threshold?: number;
  temperature?: number;
  max_tokens?: number;
  language?: string;
  system_prompt_override?: string;
}

export const apiService = new ApiService();
export type {
  ChatRequest,
  ChatResponse,
  DocumentUploadRequest,
  DocumentResponse,
  Document,
  DocumentListResponse,
  StreamCallbacks,
  Session,
  SessionMessage,
  LLMModel,
  LLMModelCreate,
  LLMModelUpdate,
  Agent,
  Prompt,
  KnowledgeSource,
  KnowledgeSourceUpdate,
  TestRetrievalRequest,
  TestRetrievalResponse,
  ChunkResult,
  ContextPreviewRequest,
  ContextPreviewResponse,
  TestChatRequest,
  Task,
  TaskCreate,
  TaskUpdate,
};
