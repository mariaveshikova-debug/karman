import { afterEach, expect, test, vi } from "vitest";
import { getSupabaseConfig } from "@/lib/supabase/config";

afterEach(() => vi.unstubAllEnvs());

test("режим КТ-2 обходится без настроек Supabase", () => {
  vi.stubEnv("KARMAN_DATA_MODE", "");
  expect(getSupabaseConfig()).toBeNull();
});

test.each(["sb_secret_fixture", "malformed", `x.${Buffer.from('{"role":"service_role"}').toString("base64url")}.x`])(
  "рабочий клиент отклоняет непубличный ключ",
  (key) => {
    vi.stubEnv("KARMAN_DATA_MODE", "supabase");
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", key);
    expect(() => getSupabaseConfig()).toThrow("publishable or legacy anon key");
  },
);

test.each(["sb_publishable_fixture", `x.${Buffer.from('{"role":"anon"}').toString("base64url")}.x`])(
  "рабочий клиент принимает публичный ключ",
  (key) => {
    vi.stubEnv("KARMAN_DATA_MODE", "supabase");
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", key);
    expect(getSupabaseConfig()).toMatchObject({ key, cookieOptions: { httpOnly: true, secure: false } });
  },
);
