// Auth service — manages JWT token + current user in localStorage

export type UserRole = 'ADMIN' | 'GESTOR' | 'OPERADOR';

export interface AuthUser {
  id: string;
  username: string;
  role: UserRole;
}

const TOKEN_KEY = 'smartpick-auth-token';
const USER_KEY  = 'smartpick-auth-user';

export const auth = {
  async login(username: string, password: string): Promise<AuthUser> {
    let response: Response;
    try {
      response = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: username.trim().toLowerCase(), password }),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new Error('Não foi possível conectar ao servidor. Verifique a conexão.');
    }

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.error?.message ?? `Erro ao autenticar (${response.status}).`);
    }

    const { token, user } = data as { token: string; user: AuthUser };
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    return user;
  },

  logout() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  },

  getToken(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  },

  getUser(): AuthUser | null {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? (JSON.parse(raw) as AuthUser) : null;
    } catch {
      return null;
    }
  },

  isAuthenticated(): boolean {
    return !!this.getToken() && !!this.getUser();
  },

  isAdmin(): boolean {
    return this.getUser()?.role === 'ADMIN';
  },

  isGestor(): boolean {
    const role = this.getUser()?.role;
    return role === 'GESTOR' || role === 'ADMIN';
  },

  isOperador(): boolean {
    return !!this.getUser();
  },

  /** Roles that can manage products, orders and history */
  canManage(): boolean {
    const role = this.getUser()?.role;
    return role === 'ADMIN' || role === 'GESTOR';
  },
};
