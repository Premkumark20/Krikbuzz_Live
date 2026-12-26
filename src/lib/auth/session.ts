import { NextRequest } from "next/server";
import { AUTH_COOKIE_NAME, verifyAuthToken } from "@/lib/auth/jwt";
import { prisma } from "@/lib/db/prisma";
import { serializeUser } from "@/lib/db/serializers";
import { AuthUser } from "@/types/cricket";

export function extractBearerToken(request: NextRequest): string | null {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieToken = request.cookies.get(AUTH_COOKIE_NAME)?.value?.trim();
  return cookieToken || null;
}

export async function getAuthenticatedUser(
  request: NextRequest
): Promise<AuthUser | null> {
  const token = extractBearerToken(request);
  if (!token) return null;

  const decoded = await verifyAuthToken(token);
  if (!decoded) return null;

  // Always confirm the user still exists in the database and enforce live DB role
  const dbUser = await prisma.user.findUnique({
    where: { id: decoded.id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
    },
  });

  if (!dbUser) {
    return null;
  }

  return serializeUser(dbUser);
}
