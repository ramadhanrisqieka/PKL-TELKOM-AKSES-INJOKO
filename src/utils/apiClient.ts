const TOKEN_KEY = 'verita_auth_token';
const USER_KEY = 'verita_auth_user';

export interface AuthUser {
  id: number;
  username: string;
  nama_lengkap: string;
  role: string;
}

export interface ProjectSummary {
  id: number;
  proyek: string;
  kontrak: string;
  surat_pesanan: string;
  district: string;
  lokasi: string;
  pelaksana: string;
  version: number;
  updated_by: string;
  updated_at: string;
}

export interface ProjectDetail extends ProjectSummary {
  cover: Record<string, unknown>;
  daftar_isi: Record<string, unknown>;
  berita_acara: Record<string, unknown>;
  excel_docs: Record<string, unknown>;
  attachments_meta?: Record<string, unknown>;
}

export interface AttachmentMeta {
  id: number;
  project_id: number;
  slot_key: string;
  original_name: string;
  mime_type: string;
  file_size: number;
  uploaded_by: string;
  uploaded_at: string;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): AuthUser | null {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function clearAuthSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', 'Bearer ' + token);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, { ...options, headers });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401) {
      clearAuthSession();
    }
    const err = new Error(data.error ? data.error : 'Permintaan ke server gagal') as Error & {
      status?: number;
      payload?: unknown;
    };
    err.status = response.status;
    err.payload = data;
    throw err;
  }

  return data as T;
}

export async function loginUser(username: string, password: string): Promise<AuthUser> {
  const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password })
  });
  localStorage.setItem(TOKEN_KEY, res.token);
  localStorage.setItem(USER_KEY, JSON.stringify(res.user));
  return res.user;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const res = await apiFetch<{ projects: ProjectSummary[] }>('/api/projects');
  return res.projects;
}

export async function createProject(payload: {
  proyek: string;
  kontrak?: string;
  surat_pesanan?: string;
  district?: string;
  lokasi?: string;
  pelaksana?: string;
}): Promise<ProjectSummary> {
  const res = await apiFetch<{ project: ProjectSummary }>('/api/projects', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  return res.project;
}

export async function getProjectDetail(id: number): Promise<{
  project: ProjectDetail;
  attachments: AttachmentMeta[];
}> {
  return apiFetch('/api/projects/' + id);
}

export async function saveProjectIdentity(
  id: number,
  version: number,
  identity: Partial<ProjectSummary>
): Promise<{ status: string; version: number; updated_by: string }> {
  return apiFetch('/api/projects/' + id + '/identity', {
    method: 'PUT',
    body: JSON.stringify({ ...identity, version })
  });
}

export async function saveProjectSection(
  id: number,
  sectionName: 'cover' | 'daftar_isi' | 'berita_acara' | 'excel_docs' | 'attachments_meta',
  version: number,
  data: unknown
): Promise<{ status: string; section: string; version: number; updated_by: string }> {
  return apiFetch('/api/projects/' + id + '/section/' + sectionName, {
    method: 'PUT',
    body: JSON.stringify({ version, data })
  });
}

export async function uploadSlotFiles(
  id: number,
  slotKey: string,
  files: File[]
): Promise<AttachmentMeta[]> {
  const formData = new FormData();
  for (let i = 0; i < files.length; i++) {
    formData.append('files', files[i]);
  }
  const res = await apiFetch<{ attachments: AttachmentMeta[] }>(
    '/api/projects/' + id + '/attachments/' + slotKey,
    {
      method: 'POST',
      body: formData
    }
  );
  return res.attachments;
}

export async function fetchProtectedFileBlob(attachmentId: number): Promise<Blob> {
  const token = getStoredToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = 'Bearer ' + token;
  }
  const response = await fetch('/api/files/' + attachmentId, { headers });
  if (!response.ok) {
    throw new Error('Gagal mengunduh berkas dari server');
  }
  return response.blob();
}

export async function deleteServerFile(attachmentId: number): Promise<void> {
  await apiFetch('/api/files/' + attachmentId, { method: 'DELETE' });
}

export async function deleteProject(id: number): Promise<void> {
  await apiFetch('/api/projects/' + id, { method: 'DELETE' });
}

export interface OnlineMember {
  userId: number;
  nama_lengkap: string;
  role: string;
  projectId: number | null;
  projectName: string;
  activity: string;
  lastSeen: number;
}

export async function sendPresenceHeartbeat(payload: {
  projectId: number | null;
  projectName: string;
  activity: string;
}): Promise<OnlineMember[]> {
  const res = await apiFetch<{ online: OnlineMember[] }>('/api/presence/heartbeat', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  return res.online;
}

export async function sendPresenceLeave(): Promise<void> {
  await apiFetch('/api/presence/leave', { method: 'POST' }).catch(() => {});
}

export interface ProjectLog {
  id: number;
  user_name: string;
  action: string;
  version: number | null;
  created_at: string;
}

export async function getProjectLogs(projectId: number): Promise<ProjectLog[]> {
  const res = await apiFetch<{ logs: ProjectLog[] }>('/api/projects/' + projectId + '/logs');
  return res.logs;
}
