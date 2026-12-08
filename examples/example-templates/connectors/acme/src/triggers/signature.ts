/**
 * Acme signs each webhook delivery: `X-Acme-Signature: sha256=<hex>`, the
 * HMAC-SHA256 of the raw request body keyed with the subscription's secret.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { type TriggerPayload, util } from "@prismatic-io/spectral";

export const SIGNATURE_HEADER = "x-acme-signature";

/** The signature header value Acme sends for a body. */
export const signBody = (secret: string, body: string | Buffer): string =>
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

/**
 * The request body exactly as Acme sent it. Prismatic passes it in
 * `payload.rawBody.data`, usually as a Buffer or a string.
 */
export const rawBodyBytes = (payload: TriggerPayload): Buffer => {
  const data = payload.rawBody?.data;
  if (Buffer.isBuffer(data)) return data;
  if (typeof data === "string") return Buffer.from(data, "utf8");
  if (data instanceof Uint8Array) return Buffer.from(data);
  return Buffer.from(JSON.stringify(data ?? ""), "utf8");
};

/** Throw unless the request's signature header matches the body and secret. */
export const verifySignature = (payload: TriggerPayload, secret: string): void => {
  const received = util.types.lowerCaseHeaders(payload.headers ?? {})[SIGNATURE_HEADER];
  if (!received) {
    throw new Error(
      "Rejected Acme webhook: the X-Acme-Signature header is missing. Only Acme can call this flow's webhook URL.",
    );
  }
  const expected = Buffer.from(signBody(secret, rawBodyBytes(payload)));
  const actual = Buffer.from(received.trim());
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    throw new Error(
      "Rejected Acme webhook: the X-Acme-Signature header does not match the request body.",
    );
  }
};
