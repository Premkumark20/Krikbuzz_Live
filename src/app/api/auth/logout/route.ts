import { NextResponse } from "next/server";
import { clearAuthCookie } from "@/lib/http/responses";

export async function POST() {
  const response = NextResponse.json({ ok: true }, { status: 200 });
  return clearAuthCookie(response);
}
