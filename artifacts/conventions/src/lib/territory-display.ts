export function formatProvincePrefectureName(name: string): string {
  return name.replace(/-/g, " ").replace(/\s+/g, " ").trim();
}
