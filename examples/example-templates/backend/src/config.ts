/**
 * Reads the backend's settings from environment variables.
 *
 * `npm run dev` loads them from the `.env` file at the example-templates root
 * (`node --env-file=../.env`), and Docker Compose passes the same file with
 * `env_file`. See `.env.example` for what each one does.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

/** The backend/ folder, whether this file runs from src/ or dist/. */
export const BACKEND_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
);

/** The example-templates/ folder, which holds `.env` and the signing key. */
export const ROOT_DIR = resolve(BACKEND_DIR, "..");

export type AiProvider = "openai" | "anthropic";

/** Model used when `AI_MODEL` is not set. */
export const DEFAULT_AI_MODELS: Record<AiProvider, string> = {
  anthropic: "claude-sonnet-5-5",
  openai: "gpt-5.6-terra",
};

export interface Config {
  port: number;
  /** The app's public origin, without a trailing slash. */
  publicUrl: string;
  sessionSecret: string;
  databasePath: string;
  prismatic: {
    url: string | undefined;
    organization: string | undefined;
    mcpUrl: string;
    /** PEM text of the embedding signing key, if one is configured. */
    signingKey: string | undefined;
    /** Why the token route can't sign tokens, if it can't. */
    problems: string[];
    /** Lets the backend call Prismatic's API to provision customers. */
    refreshToken: string | undefined;
    /** Stable key of the org-activated customer connection for Acme. */
    acmeConnectionStableKey: string;
  };
  /** OAuth client the pretend apps (/mock/*) accept. */
  mockOAuth: { clientId: string; clientSecret: string };
  /** `undefined` when no AI key is set, which turns the assistant off. */
  ai: { provider: AiProvider; apiKey: string; model: string } | undefined;
}

const required = (name: string) =>
  z
    .string({ error: `${name} is missing.` })
    .trim()
    .min(1, `${name} is missing.`);

const optional = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined);

const envSchema = z.object({
  PUBLIC_URL: required("PUBLIC_URL").pipe(
    z.url("PUBLIC_URL must be a URL, such as http://localhost:8080."),
  ),
  SESSION_SECRET: required("SESSION_SECRET"),
  DATABASE_PATH: optional,
  PORT: optional.refine(
    (value) => value === undefined || /^\d+$/.test(value),
    "PORT must be a number.",
  ),
  PRISMATIC_URL: optional,
  PRISMATIC_ORGANIZATION: optional,
  PRISMATIC_SIGNING_KEY: optional,
  PRISMATIC_SIGNING_KEY_PATH: optional,
  PRISMATIC_MCP_URL: optional,
  PRISMATIC_REFRESH_TOKEN: optional,
  PRISMATIC_ACME_CONNECTION_STABLE_KEY: optional,
  AI_PROVIDER: optional.pipe(
    z
      .enum(["openai", "anthropic"], {
        error: 'AI_PROVIDER must be "openai" or "anthropic".',
      })
      .optional(),
  ),
  OPENAI_API_KEY: optional,
  ANTHROPIC_API_KEY: optional,
  AI_MODEL: optional,
  MOCK_OAUTH_CLIENT_ID: optional,
  MOCK_OAUTH_CLIENT_SECRET: optional,
});

export class ConfigError extends Error {
  constructor(problems: string[]) {
    super(
      [
        "The backend configuration is incomplete:",
        ...problems.map((problem) => `  - ${problem}`),
        "Copy .env.example to .env at the example-templates root and fill it in.",
      ].join("\n"),
    );
    this.name = "ConfigError";
  }
}

/**
 * Builds the configuration. Throws a ConfigError if a required setting is
 * missing. Prismatic and AI settings are optional at startup: without them,
 * the app still runs and the routes that need them explain what's missing.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(result.error.issues.map((issue) => issue.message));
  }
  const vars = result.data;

  return {
    port: vars.PORT ? Number(vars.PORT) : 4000,
    publicUrl: vars.PUBLIC_URL.replace(/\/+$/, ""),
    sessionSecret: vars.SESSION_SECRET,
    databasePath: resolve(BACKEND_DIR, vars.DATABASE_PATH ?? "./data/acme.db"),
    prismatic: loadPrismaticSettings(vars),
    mockOAuth: {
      clientId: vars.MOCK_OAUTH_CLIENT_ID ?? "acme-demo-client",
      clientSecret: vars.MOCK_OAUTH_CLIENT_SECRET ?? "acme-demo-secret",
    },
    ai: loadAiSettings(vars),
  };
}

function loadPrismaticSettings(
  vars: z.infer<typeof envSchema>,
): Config["prismatic"] {
  const problems: string[] = [];
  if (!vars.PRISMATIC_URL) problems.push("PRISMATIC_URL is missing.");
  if (!vars.PRISMATIC_ORGANIZATION) {
    problems.push("PRISMATIC_ORGANIZATION is missing.");
  }

  let signingKey: string | undefined;
  if (vars.PRISMATIC_SIGNING_KEY) {
    // A PEM in an environment variable often has its newlines escaped.
    signingKey = vars.PRISMATIC_SIGNING_KEY.replaceAll("\\n", "\n");
  } else if (vars.PRISMATIC_SIGNING_KEY_PATH) {
    // Relative paths are relative to the example-templates/ folder.
    const path = resolve(ROOT_DIR, vars.PRISMATIC_SIGNING_KEY_PATH);
    try {
      signingKey = readFileSync(path, "utf8");
    } catch {
      problems.push(
        `PRISMATIC_SIGNING_KEY_PATH points to a file that can't be read: ${path}`,
      );
    }
  } else {
    problems.push(
      "Set PRISMATIC_SIGNING_KEY or PRISMATIC_SIGNING_KEY_PATH to your embedding signing key.",
    );
  }
  if (signingKey !== undefined && !signingKey.includes("-----BEGIN")) {
    problems.push(
      "The Prismatic signing key is not a PEM private key. It must start with -----BEGIN.",
    );
    signingKey = undefined;
  }

  return {
    url: vars.PRISMATIC_URL?.replace(/\/+$/, ""),
    organization: vars.PRISMATIC_ORGANIZATION,
    mcpUrl: vars.PRISMATIC_MCP_URL ?? "https://mcp.prismatic.io/mcp",
    signingKey,
    problems,
    refreshToken: vars.PRISMATIC_REFRESH_TOKEN,
    acmeConnectionStableKey:
      vars.PRISMATIC_ACME_CONNECTION_STABLE_KEY ?? "acme-api",
  };
}

function loadAiSettings(vars: z.infer<typeof envSchema>): Config["ai"] {
  const keys: Record<AiProvider, string | undefined> = {
    openai: vars.OPENAI_API_KEY,
    anthropic: vars.ANTHROPIC_API_KEY,
  };
  // With no AI_PROVIDER, use whichever key is set (Anthropic if both are).
  const provider: AiProvider | undefined =
    vars.AI_PROVIDER ??
    (keys.anthropic ? "anthropic" : keys.openai ? "openai" : undefined);
  const apiKey = provider && keys[provider];
  if (!provider || !apiKey) return undefined;

  return {
    provider,
    apiKey,
    model: vars.AI_MODEL ?? DEFAULT_AI_MODELS[provider],
  };
}
