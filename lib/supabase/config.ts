export function isBudgetPlanningEnabled() {
  return process.env.KARMAN_BUDGET_V2 === "true";
}

function isPublishableKey(key: string) {
  if (key.startsWith("sb_publishable_")) return true;
  const [header, payload, signature] = key.split(".");
  if (!header || !payload || !signature || key.split(".").length !== 3) return false;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))?.role === "anon";
  } catch {
    return false;
  }
}

export function getSupabaseConfig() {
  if (process.env.KARMAN_DATA_MODE !== "supabase") return null;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !isPublishableKey(key)) {
    throw new Error("Supabase requires a URL and a publishable or legacy anon key.");
  }
  return { url, key, cookieOptions: { httpOnly: true, secure: url.startsWith("https:") } };
}
