export function isApproved(response: string): boolean {
  const normalized = response.trim().toLowerCase();
  return ['approve', 'y', 'yes'].includes(normalized) || normalized.startsWith('approve');
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
