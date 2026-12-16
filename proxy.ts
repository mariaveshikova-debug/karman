import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "@/lib/supabase/config";

export async function proxy(request: NextRequest) {
  const settings = getSupabaseConfig();
  let response = NextResponse.next({ request });
  if (!settings) return response;

  const client = createServerClient(settings.url, settings.key, {
    cookieOptions: settings.cookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values, headers) {
        for (const { name, value } of values) request.cookies.set(name, value);
        const next = NextResponse.next({ request });
        for (const previous of response.cookies.getAll()) next.cookies.set(previous);
        for (const { name, value, options } of values) next.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers)) next.headers.set(name, value);
        response = next;
      },
    },
  });
  await client.auth.getClaims();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/", "/history/:path*", "/expenses/:path*", "/purchase-check", "/accounts", "/pockets/:path*", "/plans", "/login", "/profile", "/admin/:path*"],
};
