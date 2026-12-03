export function formatProblemNumber(frontendId: string, databaseId: number): string {
  return frontendId.startsWith("HEV-") ? String(databaseId) : frontendId;
}
