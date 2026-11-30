/** Keep the machine-specific part of an install path out of the settings UI. */
export function shortFolder(path: string): string {
  const separator = path.includes("\\") ? "\\" : "/";
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length <= 2 ? path : `…${separator}${parts.slice(-2).join(separator)}`;
}
