import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { serializeUser } from "@/lib/db/serializers";
import { hashPassword } from "@/lib/auth/password";
import { signAuthToken } from "@/lib/auth/jwt";
import { formatZodError, signupSchema } from "@/lib/validation/schemas";
import { attachAuthCookie, jsonError } from "@/lib/http/responses";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(formatZodError(parsed.error), 400);
    }

    const { name, email, password } = parsed.data;
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existing) {
      return jsonError("An account with this email already exists", 409);
    }

    const passwordHash = await hashPassword(password);
    // Always enforce FAN role on public signup
    const created = await prisma.user.create({
      data: {
        name,
        email,
        passwordHash,
        role: "FAN",
      },
    });

    const user = serializeUser(created);
    const token = await signAuthToken(user);

    const response = NextResponse.json({ token, user }, { status: 201 });
    return attachAuthCookie(response, token);
  } catch (err) {
    console.error("[Signup] Error:", err instanceof Error ? err.message : err);
    return jsonError("Failed to create account", 500);
  }
}
