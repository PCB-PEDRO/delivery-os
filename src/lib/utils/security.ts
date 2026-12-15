const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isSafeUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizePostgrestSearchTerm(
  input: string,
  maxLength = 80
): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/[,().:%*\\'"_{};<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, "\\$&");
}
