import { MetadataRoute } from 'next';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function formatLastModified(value: unknown, fallback: string): string {
  if (!value) return fallback;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? fallback : value.toISOString();
  }
  if (typeof value !== 'string') return fallback;

  const trimmed = value.trim();
  if (!trimmed) return fallback;

  // Date-only (YYYY-MM-DD) is already valid for <lastmod>
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = new Date(`${trimmed}T00:00:00.000Z`);
    return Number.isNaN(parsed.getTime()) ? fallback : trimmed;
  }

  // Normalize space separator to 'T' and append 'Z' if timezone offset is missing
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const normalized = trimmed.includes(' ') && !trimmed.includes('T')
    ? trimmed.replace(' ', 'T')
    : trimmed;
  const isoCandidate = hasTimezone ? normalized : `${normalized}Z`;

  const parsed = new Date(isoCandidate);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed.toISOString();
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://vidyaloans.in').replace(/\/$/, '');
  const now = new Date().toISOString();
  const backendUrl = (process.env.BACKEND_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');

  const publicRoutes: Array<{
    url: string;
    priority: number;
    changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'];
  }> = [
    { url: '', priority: 1.0, changeFrequency: 'daily' },
    { url: '/apply-loan', priority: 0.9, changeFrequency: 'daily' },
    { url: '/compare-loans', priority: 0.9, changeFrequency: 'weekly' },
    { url: '/loan-eligibility', priority: 0.8, changeFrequency: 'weekly' },
    { url: '/repayment-stress', priority: 0.7, changeFrequency: 'monthly' },
    { url: '/bank-reviews', priority: 0.8, changeFrequency: 'weekly' },
    { url: '/search-universities', priority: 0.8, changeFrequency: 'weekly' },
    { url: '/university', priority: 0.8, changeFrequency: 'weekly' },
    { url: '/find-university', priority: 0.8, changeFrequency: 'weekly' },
    { url: '/compare-universities', priority: 0.8, changeFrequency: 'weekly' },
    { url: '/admit-predictor', priority: 0.7, changeFrequency: 'weekly' },
    { url: '/sop-analyzer', priority: 0.7, changeFrequency: 'weekly' },
    { url: '/sop-writer', priority: 0.7, changeFrequency: 'weekly' },
    { url: '/grade-converter', priority: 0.7, changeFrequency: 'monthly' },
    { url: '/how-it-works', priority: 0.8, changeFrequency: 'monthly' },
    { url: '/about-us', priority: 0.7, changeFrequency: 'monthly' },
    { url: '/referral', priority: 0.7, changeFrequency: 'monthly' },
    { url: '/blog', priority: 0.8, changeFrequency: 'daily' },
    { url: '/faq', priority: 0.6, changeFrequency: 'monthly' },
    { url: '/contact', priority: 0.6, changeFrequency: 'monthly' },
    { url: '/community', priority: 0.6, changeFrequency: 'weekly' },
    { url: '/community/discussions', priority: 0.6, changeFrequency: 'daily' },
    { url: '/community/events', priority: 0.6, changeFrequency: 'weekly' },
    { url: '/community/mentors', priority: 0.6, changeFrequency: 'weekly' },
    { url: '/community/engage', priority: 0.6, changeFrequency: 'weekly' },
    { url: '/community-events', priority: 0.6, changeFrequency: 'weekly' },
    { url: '/privacy-policy', priority: 0.3, changeFrequency: 'yearly' },
    { url: '/terms-conditions', priority: 0.3, changeFrequency: 'yearly' },
    { url: '/cookies', priority: 0.3, changeFrequency: 'yearly' },
  ];

  const entriesMap = new Map<string, MetadataRoute.Sitemap[number]>();

  const addEntry = (entry: MetadataRoute.Sitemap[number]) => {
    if (!entriesMap.has(entry.url)) {
      entriesMap.set(entry.url, entry);
    }
  };

  for (const route of publicRoutes) {
    addEntry({
      url: `${baseUrl}${route.url}`,
      lastModified: now,
      changeFrequency: route.changeFrequency,
      priority: route.priority,
    });
  }

  // Dynamically include published blogs in real time
  try {
    const res = await fetch(`${backendUrl}/api/blogs?limit=500`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const json = await res.json();
      const blogs = json?.data || json?.blogs || [];
      if (Array.isArray(blogs)) {
        for (const b of blogs) {
          const slug = b?.slug || b?.id;
          if (slug && b?.isPublished !== false) {
            addEntry({
              url: `${baseUrl}/blog/${slug}`,
              lastModified: formatLastModified(
                b.updatedAt || b.publishedAt || b.createdAt,
                now,
              ),
              changeFrequency: 'weekly',
              priority: 0.8,
            });
          }
        }
      }
    }
  } catch (err) {
    console.error('Failed to parse dynamic blogs for sitemap:', err);
  }

  return Array.from(entriesMap.values());
}
