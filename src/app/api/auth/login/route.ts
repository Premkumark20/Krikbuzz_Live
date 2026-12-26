import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { serializeUser } from "@/lib/db/serializers";
import { verifyPassword } from "@/lib/auth/password";
import { signAuthToken } from "@/lib/auth/jwt";
import { formatZodError, loginSchema } from "@/lib/validation/schemas";
import { attachAuthCookie, jsonError } from "@/lib/http/responses";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(formatZodError(parsed.error), 400);
    }

    const { email, password } = parsed.data;
    const userRecord = await prisma.user.findUnique({
      where: { email },
    });

    if (!userRecord) {
      return jsonError("Invalid email or password", 401);
    }

    const valid = await verifyPassword(password, userRecord.passwordHash);
    if (!valid) {
      return jsonError("Invalid email or password", 401);
    }

    const user = serializeUser(userRecord);
    const token = await signAuthToken(user);

    const response = NextResponse.json({ token, user }, { status: 200 });
    return attachAuthCookie(response, token);
  } catch (err) {
    console.error("[Login] Error:", err instanceof Error ? err.message : err);
    return jsonError("Authentication failed", 500);
  }
}
