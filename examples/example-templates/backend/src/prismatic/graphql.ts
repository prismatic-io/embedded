/**
 * A minimal client for Prismatic's GraphQL API ({PRISMATIC_URL}/api).
 *
 * It authenticates with a refresh token from `prism me:token --type refresh`,
 * which it exchanges for a short-lived access token at /auth/refresh.
 * See https://prismatic.io/docs/api/authentication/
 */

export class PrismaticApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PrismaticApiError";
  }
}

/** The `errors` list on a mutation's payload. */
export interface PayloadError {
  field: string;
  messages: string[];
}

/** Throws if a mutation payload reports errors. */
export function assertNoPayloadErrors(
  mutation: string,
  errors: PayloadError[] | undefined,
): void {
  if (errors && errors.length > 0) {
    const details = errors
      .map((error) => `${error.field}: ${error.messages.join(" ")}`)
      .join("; ");
    throw new PrismaticApiError(`${mutation} failed: ${details}`);
  }
}

/** Refresh the access token this long before Prismatic says it expires. */
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;

export class PrismaticApi {
  private readonly prismaticUrl: string;
  private readonly refreshToken: string;
  private accessToken: { value: string; expiresAt: number } | undefined;

  constructor(prismaticUrl: string, refreshToken: string) {
    this.prismaticUrl = prismaticUrl.replace(/\/+$/, "");
    this.refreshToken = refreshToken;
  }

  /** Runs a query or mutation and returns its `data`. */
  async query<T>(
    query: string,
    variables: Record<string, unknown> = {},
  ): Promise<T> {
    let response = await this.post(query, variables);
    if (response.status === 401) {
      // The access token may have been revoked or expired early. Retry once.
      this.accessToken = undefined;
      response = await this.post(query, variables);
    }
    if (!response.ok) {
      throw new PrismaticApiError(
        `Prismatic's API responded ${response.status}: ${await response.text()}`,
      );
    }

    const body = (await response.json()) as {
      data?: T;
      errors?: { message: string }[];
    };
    if (body.errors?.length) {
      throw new PrismaticApiError(
        `Prismatic's API returned errors: ${body.errors.map((e) => e.message).join("; ")}`,
      );
    }
    return body.data as T;
  }

  private async post(query: string, variables: Record<string, unknown>) {
    return fetch(`${this.prismaticUrl}/api`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await this.getAccessToken()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15_000),
    });
  }

  /** Exchanges the refresh token for an access token, cached until near expiry. */
  private async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.accessToken.expiresAt) {
      return this.accessToken.value;
    }

    const response = await fetch(`${this.prismaticUrl}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: this.refreshToken }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new PrismaticApiError(
        `Couldn't exchange PRISMATIC_REFRESH_TOKEN for an access token (HTTP ${response.status}). Create a new one with: prism me:token --type refresh`,
      );
    }

    const body = (await response.json()) as {
      access_token: string;
      expires_in?: number;
    };
    // Access tokens last 7 days; assume one day if the response doesn't say.
    const lifetimeMs = (body.expires_in ?? 24 * 60 * 60) * 1000;
    this.accessToken = {
      value: body.access_token,
      expiresAt: Date.now() + Math.max(lifetimeMs - EXPIRY_MARGIN_MS, 0),
    };
    return this.accessToken.value;
  }
}
