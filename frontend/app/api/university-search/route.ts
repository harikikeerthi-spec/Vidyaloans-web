import { NextResponse } from 'next/server';

type Body = {
  countries?: string[];
  query?: string;
  limit?: number;
};

interface CachedEntry {
  results: any[];
  timestamp: number;
}

const searchCache = new Map<string, CachedEntry>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const OPENROUTER_MODELS = [
  'google/gemini-2.0-flash-001',
  'openai/gpt-4o-mini',
  'meta-llama/llama-3.3-70b-instruct',
];

function parsePositiveNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  if (typeof val === 'string') {
    const cleaned = Number(val.replace(/[^0-9.]/g, ''));
    if (Number.isFinite(cleaned) && cleaned > 0) return cleaned;
  }
  return null;
}

function normalizeUniversity(u: any) {
  const rank = parsePositiveNumber(u.rank ?? u.worldRanking ?? u.ranking);
  const acceptanceRate = parsePositiveNumber(u.acceptanceRate ?? u.accept);
  const tuition = parsePositiveNumber(u.tuition ?? u.averageFees);
  const founded = parsePositiveNumber(u.founded);

  return {
    name: String(u.name || '').trim(),
    shortName: typeof u.shortName === 'string' && u.shortName.trim() ? u.shortName.trim() : undefined,
    country: String(u.country || '').trim(),
    location: String(u.location || u.city || u.country || '').trim(),
    flag: typeof u.flag === 'string' && u.flag.trim() ? u.flag.trim() : '🌐',
    founded: founded ? Math.round(founded) : null,
    type: typeof u.type === 'string' && u.type.trim() ? u.type.trim() : 'University',
    rank: rank ? Math.round(rank) : null,
    acceptanceRate: acceptanceRate ? Math.min(99, Math.round(acceptanceRate * 10) / 10) : null,
    tuition: tuition ? Math.round(tuition) : null,
    currency: typeof u.currency === 'string' && u.currency.trim() ? u.currency.trim() : 'USD',
    website: typeof u.website === 'string' ? u.website.trim() : '',
  };
}

async function fetchFromOpenRouter(countries: string[], query: string, limit: number): Promise<any[] | null> {
  const apiKey =
    process.env.OPENROUTER_API_KEY ||
    process.env.NEXT_PUBLIC_OPENROUTER_API_KEY ||
    process.env.OPENAI_API_KEY ||
    '';

  if (!apiKey) return null;

  const isGlobalQuery = countries.length === 0 && query.length > 0;
  const countryScope = isGlobalQuery
    ? 'globally across any country'
    : countries.length > 0 && countries.length <= 3
      ? `in ${countries.join(', ')}`
      : `evenly distributed across these countries: ${countries.join(', ')} (include 2-4 universities per country so all countries are represented, not just USA/UK)`;

  const queryScope = query
    ? `matching "${query}" (include exact or closest matching universities even if specialized or outside top 100)`
    : 'that are top-ranked and popular for international students';

  const prompt = `Return a JSON object with a "universities" array of up to ${limit} real universities ${countryScope} ${queryScope}.
Be strictly factual with 2025/2026 QS World University Rankings, real approximate acceptance rates, and real approximate annual international tuition in USD. If a metric is genuinely unknown or the university is unranked in QS, set it to null instead of guessing.
Each item must have:
- "name": full official university name (string)
- "shortName": common 2-6 letter abbreviation (string)
- "country": standard country name e.g. "United States", "United Kingdom", "Germany" (string)
- "location": "City, Region/Country" (string)
- "flag": country flag emoji (string)
- "founded": founding year (number or null)
- "type": "Public" or "Private" (string)
- "rank": QS World University Ranking integer (number or null if unranked)
- "acceptanceRate": approximate acceptance rate percentage 1-99 (number or null)
- "tuition": approximate annual international tuition in USD (number or null)
- "currency": "USD"
- "website": official domain like "mit.edu" (string)`;

  for (const model of OPENROUTER_MODELS) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6500);

      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': 'https://vidyaloans.in',
          'X-Title': 'VidyaLoans University Search',
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'system',
              content:
                'You are a fast, factual global higher-education directory API. Return ONLY a valid JSON object with a "universities" array. Never invent fake rankings or tuition numbers; use null if uncertain.',
            },
            { role: 'user', content: prompt },
          ],
          max_tokens: 2200,
          temperature: 0.1,
          response_format: { type: 'json_object' },
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) continue;

      const data = await res.json();
      const rawContent = data?.choices?.[0]?.message?.content;
      if (!rawContent) continue;

      const content = String(rawContent).replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(content);
      const list = Array.isArray(parsed?.universities)
        ? parsed.universities
        : Array.isArray(parsed)
          ? parsed
          : [];

      const normalized = list
        .filter((u: any) => u && typeof u.name === 'string' && u.name.trim().length > 0)
        .map(normalizeUniversity);

      if (normalized.length > 0) {
        return normalized;
      }
    } catch {
      // try next model
    }
  }

  return null;
}

async function fetchFromHipolabs(countries: string[], query: string, limit: number): Promise<any[]> {
  const results: any[] = [];
  const seen = new Set<string>();
  const targetCountries = countries.length > 0 ? countries.slice(0, 4) : ['United States', 'United Kingdom', 'Canada'];

  await Promise.all(
    targetCountries.map(async (country) => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3500);
        const params = new URLSearchParams({ country });
        if (query) params.set('name', query);
        const url = `https://universities.hipolabs.com/search?${params.toString()}`;
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timeoutId);
        if (!res.ok) return;
        const data = await res.json();
        for (const u of (Array.isArray(data) ? data : []).slice(0, limit)) {
          const key = `${u.name}::${u.country}`;
          if (!seen.has(key)) {
            seen.add(key);
            results.push({
              name: u.name,
              country: u.country,
              website: Array.isArray(u.web_pages) ? u.web_pages[0] : '',
            });
          }
        }
      } catch {
        // ignore hipolabs timeout
      }
    }),
  );

  return results;
}

export async function POST(req: Request) {
  try {
    const body: Body = await req.json();
    const countries = Array.isArray(body.countries) ? body.countries : [];
    const query = String(body.query || '').trim();
    const limit = Math.min(Math.max(Number(body.limit) || 20, 5), 40);

    if (countries.length === 0 && !query) {
      return NextResponse.json({ error: 'No countries or query provided', results: [] }, { status: 400 });
    }

    const cacheKey = `${countries.slice().sort().join('|')}::${query.toLowerCase()}::${limit}`;
    const cached = searchCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return NextResponse.json({ results: cached.results, cached: true, source: 'cache' }, { status: 200 });
    }

    const aiResults = await fetchFromOpenRouter(countries, query, limit);
    if (aiResults && aiResults.length > 0) {
      searchCache.set(cacheKey, { results: aiResults, timestamp: Date.now() });
      return NextResponse.json({ results: aiResults, cached: false, source: 'openrouter' }, { status: 200 });
    }

    const fallbackResults = await fetchFromHipolabs(countries, query, limit);
    if (fallbackResults.length > 0) {
      searchCache.set(cacheKey, { results: fallbackResults, timestamp: Date.now() });
    }
    return NextResponse.json({ results: fallbackResults, cached: false, source: 'hipolabs' }, { status: 200 });
  } catch (err) {
    return NextResponse.json({ error: String(err), results: [] }, { status: 500 });
  }
}
