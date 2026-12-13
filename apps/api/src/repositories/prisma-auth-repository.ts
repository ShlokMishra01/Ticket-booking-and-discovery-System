import { Prisma, Role } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { EmailAlreadyExistsError, type AuthRepository, type StoredUser } from "../services/auth-service.js";

export class PrismaAuthRepository implements AuthRepository {
  async createUser(input: { email: string; name: string; passwordHash: string }): Promise<StoredUser> {
    try {
      return await prisma.user.create({ data: { ...input, role: Role.USER } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new EmailAlreadyExistsError();
      }
      throw error;
    }
  }

  findUserByEmail(email: string): Promise<StoredUser | null> {
    return prisma.user.findUnique({ where: { email } });
  }
}
