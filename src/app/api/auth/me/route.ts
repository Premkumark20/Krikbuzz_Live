import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { clearAuthCookie } from "@/lib/http/responses";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  const response = NextResponse.json(
    {
      authenticated: Boolean(user),
      user: user ?? null,
    },
    { status: 200 }
  );

  if (!user) {
    clearAuthCookie(response);
  }

  return response;
}
