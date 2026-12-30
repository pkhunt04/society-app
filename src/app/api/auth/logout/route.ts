import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut();

  const reason = request.nextUrl.searchParams.get("reason");
  const target = reason === "inactive" ? "/login?error=inactive" : "/login";

  return NextResponse.redirect(new URL(target, request.url));
}
