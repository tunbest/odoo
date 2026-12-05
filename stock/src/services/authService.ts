import { User } from '../types';
import { apiService } from './apiService';

const SESSION_KEY = 'inventory_session';
const TOKEN_KEY = 'inventory_access_token';

export const authService = {
  getUsers: (): Promise<User[]> => apiService.get<User[]>('/users'),
  getSessionUser: async (): Promise<User> => {
    const user = await apiService.get<User>('/auth/me');
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    return user;
  },
  addUser: (userData: Omit<User, 'id'>): Promise<User> => apiService.post<User>('/users', userData),
  updateUser: (updatedUser: User): Promise<User> => apiService.put<User>(`/users/${updatedUser.id}`, updatedUser),
  deleteUser: (userId: string): Promise<{ success: boolean }> => apiService.delete<{ success: boolean }>(`/users/${userId}`),

  login: async (email: string, passwordInput: string): Promise<{ user: User } | { error: string }> => {
    try {
      const response = await apiService.post<{ user: User; token: string }>('/auth/login', { email, password: passwordInput });
      if (response.user && response.token) {
        localStorage.setItem(SESSION_KEY, JSON.stringify(response.user));
        localStorage.setItem(TOKEN_KEY, response.token);
        return { user: response.user };
      }
      return { error: 'La connexion a échoué de manière inattendue.' };
    } catch (error: any) {
      return { error: error.message || 'Email ou mot de passe invalide.' };
    }
  },

  logout: async (): Promise<void> => {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(TOKEN_KEY);
  },

  getCurrentUser: (): User | null => {
    try {
      const session = localStorage.getItem(SESSION_KEY);
      return session ? JSON.parse(session) : null;
    } catch {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(TOKEN_KEY);
      return null;
    }
  }
};
