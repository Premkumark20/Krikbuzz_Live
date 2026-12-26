import { NextResponse } from "next/server";

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#090d16" />
  <circle cx="32" cy="32" r="20" fill="#10b981" />
  <path d="M21 20c6 8 6 16 0 24M43 20c-6 8-6 16 0 24" stroke="#090d16" stroke-width="3.5" stroke-linecap="round" fill="none" />
  <circle cx="50" cy="14" r="6" fill="#ef4444" />
</svg>`;

export function GET() {
  return new NextResponse(FAVICON_SVG, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
