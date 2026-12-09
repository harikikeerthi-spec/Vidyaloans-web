import { MetadataRoute } from 'next';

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
  const staticLastModified = '2026-11-28T00:00:00.000Z';

  const routes = [
    { url: '', priority: 1.0, changeFrequency: 'daily' as const },
    { url: '/apply-loan', priority: 0.9, changeFrequency: 'daily' as const },
    { url: '/compare-loans', priority: 0.9, changeFrequency: 'weekly' as const },
    { url: '/emi', priority: 0.8, changeFrequency: 'weekly' as const },
    { url: '/loan-eligibility', priority: 0.8, changeFrequency: 'weekly' as const },
    { url: '/loan-assistant', priority: 0.8, changeFrequency: 'weekly' as const },
    { url: '/bank-reviews', priority: 0.8, changeFrequency: 'weekly' as const },
    { url: '/bank/idfc', priority: 0.8, changeFrequency: 'weekly' as const },
    { url: '/bank/auxilo', priority: 0.8, changeFrequency: 'weekly' as const },
    { url: '/bank/avanse', priority: 0.8, changeFrequency: 'weekly' as const },
    { url: '/bank/credila', priority: 0.8, changeFrequency: 'weekly' as const },
    { url: '/bank/poonawalla', priority: 0.8, changeFrequency: 'weekly' as const },
    { url: '/search-universities', priority: 0.8, changeFrequency: 'weekly' as const },
    { url: '/find-university', priority: 0.8, changeFrequency: 'weekly' as const },
    { url: '/compare-universities', priority: 0.8, changeFrequency: 'weekly' as const },
    { url: '/admit-predictor', priority: 0.7, changeFrequency: 'weekly' as const },
    { url: '/sop-analyzer', priority: 0.7, changeFrequency: 'weekly' as const },
    { url: '/sop-writer', priority: 0.7, changeFrequency: 'weekly' as const },
    { url: '/grade-converter', priority: 0.7, changeFrequency: 'monthly' as const },
    { url: '/repayment-stress', priority: 0.7, changeFrequency: 'monthly' as const },
    { url: '/how-it-works', priority: 0.8, changeFrequency: 'monthly' as const },
    { url: '/about-us', priority: 0.7, changeFrequency: 'monthly' as const },
    { url: '/referral', priority: 0.7, changeFrequency: 'monthly' as const },
    { url: '/blog', priority: 0.8, changeFrequency: 'weekly' as const },
    { url: '/faq', priority: 0.6, changeFrequency: 'monthly' as const },
    { url: '/contact', priority: 0.6, changeFrequency: 'monthly' as const },
    { url: '/community', priority: 0.6, changeFrequency: 'weekly' as const },
    { url: '/community/discussions', priority: 0.6, changeFrequency: 'daily' as const },
    { url: '/community/events', priority: 0.6, changeFrequency: 'weekly' as const },
    { url: '/community/mentors', priority: 0.6, changeFrequency: 'weekly' as const },
    { url: '/community/engage', priority: 0.6, changeFrequency: 'weekly' as const },
    { url: '/community-events', priority: 0.6, changeFrequency: 'weekly' as const },
    { url: '/privacy-policy', priority: 0.3, changeFrequency: 'yearly' as const },
    { url: '/terms-conditions', priority: 0.3, changeFrequency: 'yearly' as const },
    { url: '/cookies', priority: 0.3, changeFrequency: 'yearly' as const },
  ];

  const sitemapEntries: MetadataRoute.Sitemap = routes.map((route) => ({
    url: `${baseUrl}${route.url}`,
    lastModified: staticLastModified,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));

  // Dynamically query published blog articles to index in search engines
  try {
    const backendUrl = process.env.BACKEND_URL || 'http://127.0.0.1:5000';
    const res = await fetch(`${backendUrl}/api/blogs?limit=500`, {
      next: { revalidate: 3600 },
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const json = await res.json();
      const blogs = json?.data || json?.blogs || [];
      if (Array.isArray(blogs)) {
        blogs.forEach((b: any) => {
          const slug = b.slug || b.id;
          if (slug && b.isPublished !== false) {
            sitemapEntries.push({
              url: `${baseUrl}/blog/${slug}`,
              lastModified: formatLastModified(
                b.updatedAt || b.publishedAt || b.createdAt,
                staticLastModified,
              ),
              changeFrequency: 'weekly',
              priority: 0.8,
            });
          }
        });
      }
    }
  } catch (err) {
    console.error('Failed to include dynamic blogs in sitemap:', err);
  }

  return sitemapEntries;
}
