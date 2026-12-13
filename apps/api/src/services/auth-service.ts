import { HttpError } from "../shared/http-error.js";

export type AuthRole = "USER" | "ADMIN";
export type StoredUser = {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: AuthRole;
};

export interface AuthRepository {
  createUser(input: { email: string; name: string; passwordHash: string }): Promise<StoredUser>;
  findUserByEmail(email: string): Promise<StoredUser | null>;
}

export interface PasswordService {
  hash(password: string): Promise<string>;
  compare(password: string, digest: string): Promise<boolean>;
}

export interface TokenIssuer {
  issue(userId: string): string;
}

export type PublicUser = Pick<StoredUser, "id" | "email" | "name" | "role">;
export type AuthSession = { user: PublicUser; token: string };

export class AuthService {
  constructor(
    private readonly users: AuthRepository,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenIssuer,
  ) {}

  async register(input: { email: string; name: string; password: string }): Promise<AuthSession> {
    const email = input.email.trim().toLowerCase();
    const passwordHash = await this.passwords.hash(input.password);
    let stored: StoredUser;
    try {
      stored = await this.users.createUser({ email, name: input.name.trim(), passwordHash });
    } catch (error) {
      if (error instanceof EmailAlreadyExistsError) {
        throw new HttpError(409, "EMAIL_ALREADY_REGISTERED", "An account with this email already exists.");
      }
      throw error;
    }

    return { user: toPublicUser(stored), token: this.tokens.issue(stored.id) };
  }

  async login(emailInput: string, password: string): Promise<AuthSession> {
    const user = await this.users.findUserByEmail(emailInput.trim().toLowerCase());
    if (!user || !(await this.passwords.compare(password, user.passwordHash))) {
      throw new HttpError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
    }
    return { user: toPublicUser(user), token: this.tokens.issue(user.id) };
  }
}

export class EmailAlreadyExistsError extends Error {}

function toPublicUser(user: StoredUser): PublicUser {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}
