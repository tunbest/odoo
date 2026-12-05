const isNative = typeof window !== 'undefined' && (!window.location.protocol.startsWith('http') || (window.location.hostname === 'localhost' && window.location.port === ''));
const BASE_URL = isNative ? 'http://85.215.215.242:3500/api' : '/api';
const TOKEN_KEY = 'inventory_access_token';

async function handleResponse<T>(response: Response): Promise<T> {
    if (!response.ok) {
        let errorMessage: string;
        const contentType = response.headers.get("content-type");
        if (contentType?.includes("application/json")) {
            try { const errorJson = await response.json(); errorMessage = errorJson.message || JSON.stringify(errorJson); }
            catch { errorMessage = `Erreur API : ${response.status}`; }
        } else {
            const errorText = await response.text().catch(() => '');
            errorMessage = errorText && !errorText.trim().toLowerCase().startsWith('<html>')
                ? errorText : `Erreur serveur : ${response.status} ${response.statusText}`;
        }
        throw new Error(errorMessage);
    }
    if (response.status === 204) return undefined as T;
    if (response.headers.get("content-type")?.includes("application/json")) {
        const text = await response.text();
        return text ? JSON.parse(text) : ({} as T);
    }
    return undefined as T;
}

async function apiFetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;
    const response = await fetch(`${BASE_URL}${endpoint}`, {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...options.headers,
        },
    });
    if (response.status === 401 && endpoint !== '/auth/login' && typeof window !== 'undefined') {
        localStorage.removeItem('inventory_session');
        localStorage.removeItem(TOKEN_KEY);
        window.dispatchEvent(new Event('stock:unauthorized'));
    }
    return handleResponse<T>(response);
}

export const apiService = {
    get: <T>(endpoint: string): Promise<T> => apiFetch<T>(endpoint, { method: 'GET' }),
    post: <T>(endpoint: string, data: unknown): Promise<T> => apiFetch<T>(endpoint, { method: 'POST', body: JSON.stringify(data) }),
    put: <T>(endpoint: string, data: unknown): Promise<T> => apiFetch<T>(endpoint, { method: 'PUT', body: JSON.stringify(data) }),
    delete: <T>(endpoint: string): Promise<T> => apiFetch<T>(endpoint, { method: 'DELETE' }),
};
