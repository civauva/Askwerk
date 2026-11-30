// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A new id for a question, page or option: a random UUID (version 4). Browsers give crypto.randomUUID only on secure
 * pages (HTTPS or localhost); an installation opened over plain HTTP has crypto.getRandomValues alone, so the id is made
 * from that instead.
 */
export function newId(source: Crypto = globalThis.crypto): string {
  if (typeof source.randomUUID === "function") {
    return source.randomUUID();
  }

  const bytes = source.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
