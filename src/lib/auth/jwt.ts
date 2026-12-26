import { SignJWT, jwtVerify } from "jose";
import { getServerEnv } from "@/config/env";
import { AuthUser, UserRole } from "@/types/cricket";

export const AUTH_COOKIE_NAME = "krikbuzz_token";

interface JWTPayloadShape {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
}

function getSecretKey(): Uint8Array {
  const { jwtSecret } = getServerEnv();
  return new TextEncoder().encode(jwtSecret);
}

export async function signAuthToken(user: AuthUser): Promise<string> {
  return new SignJWT({
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getSecretKey());
}

export async function verifyAuthToken(token: string): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    const data = payload as unknown as Partial<JWTPayloadShape>;
    if (!data.sub || !data.email || !data.name || (data.role !== "fan" && data.role !== "admin")) {
      return null;
    }
    return {
      id: data.sub,
      email: data.email,
      name: data.name,
      role: data.role,
    };
  } catch {
    return null;
  }
}
