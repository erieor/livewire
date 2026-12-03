import type { NextRequest } from "next/server";
import { getAuth } from "@/auth";

export const dynamic = "force-dynamic";

function disabled() {
  return Response.json(
    { enabled: false, error: "Authentication is not configured" },
    { status: 404 }
  );
}

export function GET(req: NextRequest) {
  const a = getAuth();
  return a ? a.handlers.GET(req) : disabled();
}

export function POST(req: NextRequest) {
  const a = getAuth();
  return a ? a.handlers.POST(req) : disabled();
}
