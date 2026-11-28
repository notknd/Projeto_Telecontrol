import { PrismaClient } from '@prisma/client';

export type UserRole = 'ADMIN' | 'GESTOR' | 'OPERADOR';

export interface UserRecord {
  id: string;
  username: string;
  passwordHash: string;
  role: UserRole;
  isActive: boolean;
}

export interface AuthDataSource {
  findUserByUsername(username: string): Promise<UserRecord | null>;
  createUser(input: { username: string; passwordHash: string; role: UserRole }): Promise<UserRecord>;
}

export function createPrismaAuthDataSource(): AuthDataSource {
  const prisma = new PrismaClient();
  return {
    async findUserByUsername(username) {
      return prisma.user.findUnique({ where: { username } }) as Promise<UserRecord | null>;
    },
    async createUser(input) {
      return prisma.user.create({ data: input }) as Promise<UserRecord>;
    },
  };
}
