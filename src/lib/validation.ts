import { AppError, assert } from "./errors";
export function object(value: unknown): Record<string, unknown> {
  assert(
    value !== null && typeof value === "object" && !Array.isArray(value),
    400,
    "Expected a JSON object.",
  );
  return value as Record<string, unknown>;
}
export function text(
  value: unknown,
  label: string,
  min = 1,
  max = 5000,
): string {
  assert(typeof value === "string", 400, `${label} is required.`);
  const result = value.trim();
  assert(
    result.length >= min && result.length <= max,
    400,
    `${label} must be ${min}–${max} characters.`,
  );
  assert(
    !result.includes("\0"),
    400,
    `${label} contains an invalid character.`,
  );
  return result;
}
export function email(value: unknown): string {
  const result = text(value, "Email", 3, 254).toLowerCase();
  assert(
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result),
    400,
    "Enter a valid email address.",
  );
  return result;
}
export function integer(
  value: unknown,
  label: string,
  min: number,
  max: number,
): number {
  assert(
    typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= min &&
      value <= max,
    400,
    `${label} must be a whole number from ${min} to ${max}.`,
  );
  return value;
}
export function choice<T extends string>(
  value: unknown,
  options: readonly T[],
  label: string,
): T {
  assert(
    typeof value === "string" && options.includes(value as T),
    400,
    `Invalid ${label}.`,
  );
  return value as T;
}
export function productUrl(value: unknown): string {
  const result = text(value, "Product URL", 8, 2000);
  try {
    const url = new URL(result);
    assert(
      ["http:", "https:"].includes(url.protocol) &&
        !url.username &&
        !url.password,
      400,
      "Use an HTTP or HTTPS product URL without credentials.",
    );
    return url.toString();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(400, "Enter a valid product URL.");
  }
}
export function imageType(bytes: Uint8Array): string {
  assert(
    bytes.length > 0 && bytes.length <= 5 * 1024 * 1024,
    400,
    "Screenshot must be no larger than 5 MiB.",
  );
  const b = Buffer.from(bytes);
  if (
    b.length >= 24 &&
    b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    b.subarray(12, 16).toString() === "IHDR"
  ) {
    const width = b.readUInt32BE(16),
      height = b.readUInt32BE(20);
    assert(
      width > 0 &&
        height > 0 &&
        width <= 12000 &&
        height <= 12000 &&
        width * height <= 40000000,
      400,
      "Screenshot dimensions are too large.",
    );
    return "image/png";
  }
  if (b.length >= 4 && b[0] === 255 && b[1] === 216 && b[2] === 255)
    return "image/jpeg";
  if (
    b.length >= 16 &&
    b.subarray(0, 4).toString() === "RIFF" &&
    b.subarray(8, 12).toString() === "WEBP"
  )
    return "image/webp";
  throw new AppError(400, "Upload a PNG, JPEG, or WebP screenshot.");
}
