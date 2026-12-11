import { Inject, Injectable } from '@nestjs/common';
import type { PublicUser } from '@guihua/contracts';
import type { PrismaClient } from '@guihua/database';
import { AppError, isPrismaConnectionError } from '../common/errors';
import { PRISMA } from '../tokens';

@Injectable()
export class AuthService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  async findUser(userId: string): Promise<PublicUser | null> {
    try {
      return await this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true },
      });
    } catch (error) {
      if (isPrismaConnectionError(error)) {
        throw new AppError(503, 'DEPENDENCY_UNAVAILABLE', '数据库暂时不可用', error);
      }
      throw error;
    }
  }
}
