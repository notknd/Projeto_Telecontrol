import type { FastifyInstance } from 'fastify';
import { comparePassword, signToken, verifyToken } from './auth.js';
import type { AuthDataSource } from './auth-data-source.js';

class AuthError extends Error {
  constructor(readonly statusCode: 400 | 401 | 403, readonly code: string, message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

function extractBearerToken(header: string | undefined): string | null {
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice(7);
}

export function registerAuthRoutes(server: FastifyInstance, dataSource: AuthDataSource): void {
  // POST /api/v1/auth/login
  server.post<{ Body: unknown }>('/api/v1/auth/login', async (request, reply) => {
    const body = request.body as Record<string, unknown>;
    const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : null;
    const password = typeof body?.password === 'string' ? body.password : null;

    if (!username || !password) {
      throw new AuthError(400, 'INVALID_CREDENTIALS', 'Usuário e senha são obrigatórios.');
    }

    const user = await dataSource.findUserByUsername(username);
    if (!user || !user.isActive) {
      throw new AuthError(401, 'INVALID_CREDENTIALS', 'Usuário ou senha incorretos.');
    }

    const passwordMatch = await comparePassword(password, user.passwordHash);
    if (!passwordMatch) {
      throw new AuthError(401, 'INVALID_CREDENTIALS', 'Usuário ou senha incorretos.');
    }

    const token = signToken({ sub: user.id, username: user.username, role: user.role });

    return reply.status(200).send({
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
      },
    });
  });

  // GET /api/v1/auth/me  — returns the current user from Bearer token
  server.get('/api/v1/auth/me', async (request, reply) => {
    const token = extractBearerToken(request.headers.authorization);
    if (!token) throw new AuthError(401, 'UNAUTHORIZED', 'Token de autenticação não informado.');

    try {
      const payload = verifyToken(token);
      return reply.status(200).send({
        user: {
          id: payload.sub,
          username: payload.username,
          role: payload.role,
        },
      });
    } catch {
      throw new AuthError(401, 'UNAUTHORIZED', 'Token inválido ou expirado.');
    }
  });

  // Error handler for auth errors
  server.setErrorHandler((error, _request, reply) => {
    if (error instanceof AuthError) {
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message },
      });
    }
    // Bubble up to the global error handler
    throw error;
  });
}
