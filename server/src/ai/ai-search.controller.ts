import { Controller, Post, Body, Optional } from '@nestjs/common';
import { OpenRouterService } from './services/openrouter.service';
import { PrismaService } from '../prisma/prisma.service';
import * as fs from 'fs';
import * as path from 'path';

export interface DiscoveredUniversity {
  name: string;
  loc: string;
  country: string;
  rank?: number;
  accept?: number;
  tuition?: number;
  avgjobSalary?: number;
  employment?: number;
  scholarships?: number;
  topRecruiters?: string[];
  description?: string;
  loan?: boolean;
  slug?: string;
  website?: string;
  isAiDiscovered?: boolean;
}

// Runtime dynamic cache populated exclusively by live AI responses (ZERO hardcoded data in code)
const dynamicAiStore = new Map<string, DiscoveredUniversity>();
let isDiskCacheLoaded = false;

function getCacheFilePath(): string {
  const dir = path.join(process.cwd(), 'scratch');
  if (!fs.existsSync(dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {}
  }
  return path.join(dir, 'ai_universities_cache.json');
}

function loadDiskCache() {
  if (isDiskCacheLoaded) return;
  isDiskCacheLoaded = true;
  try {
    const file = getCacheFilePath();
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, 'utf8');
      const list: DiscoveredUniversity[] = JSON.parse(raw);
      if (Array.isArray(list)) {
        for (const uni of list) {
          if (uni && uni.name) {
            dynamicAiStore.set(cleanKey(uni.name), uni);
          }
        }
        console.log(`[AiSearchController] Loaded ${dynamicAiStore.size} AI-discovered universities from runtime cache.`);
      }
    }
  } catch (err: any) {
    console.warn('[AiSearchController] Could not read disk cache:', err?.message || err);
  }
}

function saveDiskCache() {
  try {
    const file = getCacheFilePath();
    const list = Array.from(dynamicAiStore.values());
    fs.writeFile(file, JSON.stringify(list, null, 2), 'utf8', () => {});
  } catch {}
}

function cleanKey(str: string): string {
  return (str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CANONICAL_COUNTRIES: Record<string, string[]> = {
  'USA': ['usa', 'us', 'united states', 'united states of america', 'america'],
  'UK': ['uk', 'united kingdom', 'great britain', 'britain', 'england', 'scotland', 'wales'],
  'Canada': ['canada', 'can'],
  'Australia': ['australia', 'aus'],
  'Germany': ['germany', 'deutschland'],
  'Ireland': ['ireland'],
  'New Zealand': ['new zealand', 'nz'],
  'France': ['france'],
  'Netherlands': ['netherlands', 'holland'],
  'Italy': ['italy', 'italia'],
  'Spain': ['spain', 'espana'],
  'Sweden': ['sweden'],
  'Singapore': ['singapore'],
  'India': ['india']
};

function normalizeCountry(c: string): string {
  const low = cleanKey(c);
  if (!low) return '';
  for (const [canonical, aliases] of Object.entries(CANONICAL_COUNTRIES)) {
    if (canonical.toLowerCase() === low) return canonical;
    for (const alias of aliases) {
      if (low === alias) return canonical;
      if (alias.includes(' ')) {
        if (low.includes(alias)) return canonical;
      } else {
        const words = low.split(' ');
        if (words.includes(alias)) return canonical;
      }
    }
  }
  return (c || '').trim();
}

function doesCountryMatch(uniCountry: string, targetCountry: string): boolean {
  if (!targetCountry || targetCountry === 'Any' || targetCountry === 'Other') return true;
  const rawTarget = (targetCountry || '').trim();
  const rawUni = (uniCountry || '').trim();
  if (!rawTarget || !rawUni) return true;

  const normTarget = normalizeCountry(rawTarget).toLowerCase();
  const normUni = normalizeCountry(rawUni).toLowerCase();
  if (normTarget && normUni && normTarget === normUni) return true;

  const cleanT = cleanKey(rawTarget);
  const cleanU = cleanKey(rawUni);
  if (cleanT === cleanU) return true;

  // Strict: only allow substring if both are at least 4 characters long (prevents "us" matching "australia")
  if (cleanT.length >= 4 && cleanU.length >= 4) {
    if (cleanT.includes(cleanU) || cleanU.includes(cleanT)) return true;
  }
  return false;
}

@Controller('ai-search')
export class AiSearchController {
  constructor(
    private readonly openRouterService: OpenRouterService,
    @Optional() private readonly prisma?: PrismaService,
  ) {
    loadDiskCache();
  }

  @Post()
  async search(@Body() body: any) {
    loadDiskCache();

    const {
      country = 'Any',
      course = '',
      type = '',
      query = '',
      slug = '',
      includeAi = false,
      rich = false,
    } = body || {};

    const normCountry = normalizeCountry(country) || country;
    const qClean = cleanKey(query);

    // Case 1: University Detail Profile
    if (type === 'university_detail') {
      return this.handleUniversityDetail(query || slug, normCountry, course);
    }

    // Case 2: Courses Search
    if (type === 'course') {
      return this.handleCourseSearch(query || course);
    }

    // Case 2b: Indian Undergraduate University / College Search (Onboarding)
    if (type === 'ug_university') {
      return this.handleIndianUgUniversitySearch(qClean, String(query || '').trim());
    }

    // Case 3: University Search & Country Autocomplete
    return this.handleUniversitySearch(qClean, normCountry, {
      includeAi: Boolean(includeAi),
      rich: Boolean(rich),
      rawQuery: String(query || '').trim(),
    });
  }

  private async handleUniversitySearch(
    query: string,
    country: string,
    options?: { includeAi?: boolean; rich?: boolean; rawQuery?: string },
  ) {
    const isSpecificCountry = Boolean(country && country !== 'Any' && country !== 'Other');
    const forceAi = Boolean(options?.includeAi && query);
    const rich = Boolean(options?.rich);
    const displayQuery = options?.rawQuery || query;

    // Step 1: Search in-memory dynamic AI store (0ms instant)
    let existingMatches = this.findFromStore(query, country);

    // Step 1b: If not enough matches in memory, check PostgreSQL University table
    if (this.prisma && ((query && existingMatches.length < 4) || (!query && isSpecificCountry && existingMatches.length < 10))) {
      try {
        const dbMatches = await this.prisma.university.findMany({
          where: {
            ...(query
              ? {
                  OR: [
                    { name: { contains: query, mode: 'insensitive' } },
                    { city: { contains: query, mode: 'insensitive' } },
                  ],
                }
              : {}),
            ...(isSpecificCountry ? { country: { contains: country, mode: 'insensitive' } } : {}),
          },
          take: 15,
          orderBy: { ranking: 'asc' },
        });
        for (const u of dbMatches) {
          const uniObj: DiscoveredUniversity = {
            name: u.name,
            loc: u.city ? `${u.city}, ${u.country}` : u.country,
            country: u.country,
            rank: u.ranking ?? u.worldRanking ?? undefined,
            accept: u.acceptanceRate ? Math.round(u.acceptanceRate) : undefined,
            website: u.website ?? undefined,
            loan: true,
            slug: u.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            isAiDiscovered: true,
          };
          if (!dynamicAiStore.has(cleanKey(u.name))) {
            dynamicAiStore.set(cleanKey(u.name), uniObj);
          }
        }
        existingMatches = this.findFromStore(query, country);
      } catch (err: any) {
        console.warn('[AiSearchController] DB university lookup skipped:', err?.message || err);
      }
    }

    // If query is empty and we already have plenty of cached universities for this country:
    if (!query && isSpecificCountry && existingMatches.length >= 10) {
      return { success: true, universities: existingMatches.slice(0, 20) };
    }

    // If query is provided and not forcing live AI discovery, return instant cache if >= 4 matches:
    if (!forceAi && query && existingMatches.length >= 4) {
      return { success: true, universities: existingMatches.slice(0, 15) };
    }

    // Step 2: Query OpenRouter AI
    const aiDiscoveredList: DiscoveredUniversity[] = [];
    try {
      const prompt = rich
        ? `You are a global university admissions & education loan advisor. Search for up to 10 real, accredited universities worldwide matching "${displayQuery}"${isSpecificCountry ? ` strictly in ${country}` : ''} (interpret abbreviations like MIT, UCLA, LSE, NUS, ETH, or city/country/course queries).
Return a JSON object with a "universities" array. Each item MUST have:
- "name": official university name
- "loc": "City, Country"
- "country": country name
- "rank": QS World Ranking integer (or 0 if unranked)
- "tuition": estimated annual international tuition in USD (integer, e.g. 42000)
- "accept": acceptance rate percentage integer (e.g. 18)
- "avgjobSalary": average graduate starting salary in USD (integer, e.g. 75000)
- "employment": graduate employment rate percentage integer (e.g. 91)
- "scholarships": estimated available scholarship programs count integer (e.g. 5)
- "topRecruiters": array of up to 3 top employer names
- "description": concise 1-sentence overview
- "website": official URL`
        : isSpecificCountry
          ? `Return a JSON object with a "universities" list of up to 8 real, accredited universities located STRICTLY in ${country}${displayQuery ? ` matching "${displayQuery}"` : ''}.
Every university MUST be in ${country}.
Fields per item: "name" (official name), "loc" (city/state), "country": "${country}", "rank" (QS integer or 0).
Format: {"universities": [{"name": "...", "loc": "...", "country": "${country}", "rank": 1}]}`
          : `Return a JSON object with a "universities" list of up to 8 real, accredited universities matching "${displayQuery}".
Fields per item: "name" (official name), "loc" (city/state), "country" (country name), "rank" (QS integer or 0).
Format: {"universities": [{"name": "...", "loc": "...", "country": "...", "rank": 1}]}`;

      const aiResponse: any = await this.openRouterService.getJson<any>(
        prompt,
        undefined,
        rich
          ? { maxTokens: 1800, timeoutMs: 12000, maxModels: 3, temperature: 0.1 }
          : { maxTokens: 700, timeoutMs: 6000, maxModels: 2, temperature: 0.1 },
      );
      const rawList = aiResponse?.universities || aiResponse?.results || (Array.isArray(aiResponse) ? aiResponse : []);

      if (Array.isArray(rawList) && rawList.length > 0) {
        const newlyDiscovered: DiscoveredUniversity[] = [];
        for (const item of rawList) {
          const rawName = typeof item === 'string' ? item : (item.name || item.university || '');
          if (!rawName || !rawName.trim()) continue;

          const uniName = rawName.trim();
          const uniCountry = (typeof item === 'object' && item.country ? item.country : (isSpecificCountry ? country : 'Global')).trim();
          const uniLoc = (typeof item === 'object' && item.loc ? item.loc : (isSpecificCountry ? country : uniCountry)).trim();
          const rankNum = typeof item === 'object' && typeof item.rank === 'number' ? item.rank : undefined;

          // Enforce country match if specific country requested
          if (isSpecificCountry && !doesCountryMatch(uniCountry, country)) {
            continue;
          }

          const uniObj: DiscoveredUniversity = {
            name: uniName,
            loc: uniLoc,
            country: isSpecificCountry ? country : uniCountry,
            rank: rankNum,
            tuition: typeof item === 'object' && typeof item.tuition === 'number' ? item.tuition : undefined,
            accept: typeof item === 'object' && typeof item.accept === 'number' ? item.accept : undefined,
            avgjobSalary: typeof item === 'object' && typeof item.avgjobSalary === 'number' ? item.avgjobSalary : undefined,
            employment: typeof item === 'object' && typeof item.employment === 'number' ? item.employment : undefined,
            scholarships: typeof item === 'object' && typeof item.scholarships === 'number' ? item.scholarships : undefined,
            topRecruiters: typeof item === 'object' && Array.isArray(item.topRecruiters) ? item.topRecruiters.map(String) : undefined,
            description: typeof item === 'object' && typeof item.description === 'string' ? item.description : undefined,
            website: typeof item === 'object' && typeof item.website === 'string' ? item.website : undefined,
            loan: true,
            slug: uniName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            isAiDiscovered: true
          };

          const key = cleanKey(uniName);
          if (!dynamicAiStore.has(key)) {
            newlyDiscovered.push(uniObj);
          }
          dynamicAiStore.set(key, { ...(dynamicAiStore.get(key) || {}), ...uniObj });
          aiDiscoveredList.push(dynamicAiStore.get(key)!);
        }

        saveDiskCache();

        // Persist newly discovered universities to PostgreSQL in the background so future searches are instant
        if (this.prisma && newlyDiscovered.length > 0) {
          void this.persistUniversitiesToDb(newlyDiscovered);
        }
      }
    } catch (err: any) {
      console.warn('[AiSearchController] Live AI fetch skipped/timed out, serving available dynamic cache:', err?.message || err);
    }

    // Step 3: Merge OpenRouter AI results with cached/DB matches (deduplicated)
    const storeMatches = this.findFromStore(query, country);
    const mergedMap = new Map<string, DiscoveredUniversity>();
    for (const u of [...aiDiscoveredList, ...storeMatches]) {
      const k = cleanKey(u.name);
      if (!mergedMap.has(k)) {
        mergedMap.set(k, u);
      }
    }
    return {
      success: true,
      universities: Array.from(mergedMap.values()).slice(0, query ? 20 : 20)
    };
  }

  private async handleIndianUgUniversitySearch(query: string, rawQuery: string) {
    if (!rawQuery) {
      return { success: true, universities: [] };
    }

    const storeMatches = this.findFromStore(query, 'India');
    const aiDiscoveredList: DiscoveredUniversity[] = [];

    try {
      const prompt = `You are an expert Indian higher-education directory assistant trained to resolve Indian university, autonomous college, and affiliated degree/engineering institute names from partial queries, abbreviations, or spacing variations.

User search query: "${rawQuery}"

Instructions:
1. Return up to 8 REAL Indian universities, deemed universities, IITs/NITs/IIITs, or autonomous/affiliated colleges matching "${rawQuery}".
2. Resolve abbreviations, initials, and partial names accurately.
3. Every item MUST be in India and include:
   - "name": full official institution name
   - "loc": "City, State"
   - "country": "India"
   - "pincode": 6-digit Indian postal pincode string if known, else ""
   - "rank": NIRF/national rank integer if known, else 0

Examples:
Query: "Sir CR Reddy" ->
{"universities": [{"name": "Sir C. R. Reddy College of Engineering", "loc": "Eluru, Andhra Pradesh", "country": "India", "pincode": "534007", "rank": 0}, {"name": "Sir C. R. Reddy Autonomous College", "loc": "Eluru, Andhra Pradesh", "country": "India", "pincode": "534007", "rank": 0}]}

Query: "RVCE" ->
{"universities": [{"name": "R. V. College of Engineering", "loc": "Bengaluru, Karnataka", "country": "India", "pincode": "560059", "rank": 96}]}

Query: "JNTUK" ->
{"universities": [{"name": "Jawaharlal Nehru Technological University Kakinada", "loc": "Kakinada, Andhra Pradesh", "country": "India", "pincode": "533003", "rank": 100}]}

Now return ONLY a valid JSON object {"universities": [...]} for "${rawQuery}".`;

      const aiResponse: any = await this.openRouterService.getJson<any>(
        prompt,
        'google/gemini-2.5-flash',
        {
          maxTokens: 1000,
          timeoutMs: 12000,
          maxModels: 3,
          temperature: 0.1,
          preferredModels: ['google/gemini-2.5-flash', 'openai/gpt-4o-mini', 'google/gemini-2.0-flash-001'],
        },
      );
      const rawList = aiResponse?.universities || aiResponse?.results || (Array.isArray(aiResponse) ? aiResponse : []);

      if (Array.isArray(rawList) && rawList.length > 0) {
        const newlyDiscovered: DiscoveredUniversity[] = [];
        for (const item of rawList) {
          const rawName = typeof item === 'string' ? item : (item.name || item.university || '');
          if (!rawName || !rawName.trim()) continue;
          const uniName = rawName.trim();
          const uniLoc = (typeof item === 'object' && item.loc ? String(item.loc) : 'India').trim();
          const rankNum = typeof item === 'object' && typeof item.rank === 'number' && item.rank > 0 ? item.rank : undefined;

          const uniObj: DiscoveredUniversity & { pincode?: string } = {
            name: uniName,
            loc: uniLoc,
            country: 'India',
            rank: rankNum,
            loan: true,
            slug: uniName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            isAiDiscovered: true,
            ...(typeof item === 'object' && item.pincode ? { pincode: String(item.pincode).replace(/\D/g, '').slice(0, 6) } : {}),
          };

          const key = cleanKey(uniName);
          if (!dynamicAiStore.has(key)) {
            newlyDiscovered.push(uniObj);
          }
          dynamicAiStore.set(key, { ...(dynamicAiStore.get(key) || {}), ...uniObj });
          aiDiscoveredList.push(dynamicAiStore.get(key)!);
        }

        saveDiskCache();
        if (this.prisma && newlyDiscovered.length > 0) {
          void this.persistUniversitiesToDb(newlyDiscovered);
        }
      }
    } catch (err: any) {
      console.warn('[AiSearchController] Indian UG university AI search failed:', err?.message || err);
    }

    const mergedMap = new Map<string, DiscoveredUniversity>();
    for (const u of [...aiDiscoveredList, ...storeMatches]) {
      const k = cleanKey(u.name);
      if (!mergedMap.has(k)) mergedMap.set(k, u);
    }

    return {
      success: true,
      universities: Array.from(mergedMap.values()).slice(0, 12),
    };
  }

  private async persistUniversitiesToDb(unis: DiscoveredUniversity[]) {
    if (!this.prisma) return;
    for (const u of unis) {
      try {
        const existing = await this.prisma.university.findFirst({
          where: { name: { equals: u.name, mode: 'insensitive' } },
          select: { id: true },
        });
        if (!existing) {
          await this.prisma.university.create({
            data: {
              name: u.name,
              country: u.country || 'Global',
              city: u.loc ? u.loc.split(',')[0].trim() : null,
              ranking: u.rank && u.rank > 0 ? u.rank : null,
              type: 'Research',
              popularCourses: [],
            },
          });
        }
      } catch {
        // Ignore individual insert failures
      }
    }
  }

  private findFromStore(query: string, country: string): DiscoveredUniversity[] {
    const list = Array.from(dynamicAiStore.values());
    const isSpecificCountry = Boolean(country && country !== 'Any' && country !== 'Other');

    const countryFiltered = isSpecificCountry
      ? list.filter(u => doesCountryMatch(u.country, country) || doesCountryMatch(u.loc, country))
      : list;

    if (!query) {
      // Sort by rank ascending (top ranked first)
      return countryFiltered.sort((a, b) => (a.rank || 9999) - (b.rank || 9999));
    }

    const queryWords = query.split(' ').filter(Boolean);
    const scored: Array<{ uni: DiscoveredUniversity; score: number }> = [];

    for (const uni of countryFiltered) {
      const nameClean = cleanKey(uni.name);
      let score = 0;

      if (nameClean === query) {
        score += 2000;
      } else if (nameClean.startsWith(query)) {
        score += 1000;
      }

      const nameWords = nameClean.split(' ');
      let wordMatches = 0;

      for (const qw of queryWords) {
        if (nameWords.some(nw => nw === qw)) {
          score += 300;
          wordMatches++;
        } else if (nameWords.some(nw => nw.startsWith(qw))) {
          score += 180;
          wordMatches++;
        } else if (nameClean.includes(qw)) {
          score += 80;
          wordMatches++;
        }
      }

      if (score === 0 && wordMatches === 0) continue;

      if (uni.rank && uni.rank > 0) {
        score += Math.max(0, 50 - Math.floor(uni.rank / 20));
      }

      scored.push({ uni, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.map(s => s.uni);
  }

  private async handleUniversityDetail(universityName: string, country: string, course: string) {
    const prompt = `Provide a comprehensive, real-world detailed profile for the university: "${universityName}". 
Location context: ${country}. Program interest: ${course}.

CRITICAL: For the "websiteDomain" field, provide ONLY the real official domain of this university (official .edu, .ac.uk, or institutional domain). Do NOT invent domains.

Return a single JSON object with EXACTLY these fields:
{
  "name": "Full Official Name of the University",
  "shortName": "Common Short Name",
  "loc": "City, State/Province",
  "country": "Country",
  "countryCode": "2-letter ISO country code",
  "websiteDomain": "the real official domain WITHOUT https://",
  "founded": 1900,
  "rank": 123,
  "rankBy": "QS World Rankings",
  "acceptanceRate": 15,
  "tuition": 35000,
  "currency": "USD",
  "description": "Rich 2-3 paragraph history and academic standing.",
  "programs": [
    { "name": "M.S. in Computer Science", "degree": "Master's", "duration": "2 Years", "tuition": "$35,000/year", "icon": "code" },
    { "name": "MBA", "degree": "Master's", "duration": "18 Months", "tuition": "$45,000/year", "icon": "payments" }
  ],
  "requirements": { "gpa": "3.5/4.0 or 8.0/10", "ielts": "7.0 (no band < 6.5)", "toefl": "100+", "gre": "Optional but 320+ recommended" },
  "stats": { "totalStudents": "25,000+", "internationalStudents": "22%", "facultyRatio": "14:1", "employmentRate": "94%", "researchOutput": "Very High", "avgSalary": "$110k" },
  "loan": true,
  "pros": ["Point 1", "Point 2", "Point 3", "Point 4", "Point 5"],
  "facilities": [{ "name": "Robotics Lab", "icon": "smart_toy" }, { "name": "Olympic Pool", "icon": "pool" }],
  "funFacts": ["Fact 1", "Fact 2", "Fact 3"],
  "whyStudyHere": ["Reason 1", "Reason 2", "Reason 3"],
  "notableAlumni": [{ "name": "Full Name", "role": "Role description" }]
}

Respond ONLY with valid JSON. Data must be accurate and real.`;

    try {
      const parsed: any = await this.openRouterService.getJson<any>(prompt);
      const domain = (parsed.websiteDomain || parsed.website || '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '');
      parsed.website = domain ? `https://www.${domain}` : '';
      parsed.logo = domain ? `https://logo.clearbit.com/${domain}` : '';
      return { success: true, university: parsed };
    } catch (e: any) {
      console.warn('[handleUniversityDetail] detail fetch error:', e?.message || e);
      return { success: false, message: 'Failed to fetch details' };
    }
  }

  private async handleCourseSearch(query: string) {
    const prompt = `Search for courses/majors matching "${query}". 
Return a JSON object with a "courses" array of up to 15 specific course names.`;
    try {
      const parsed: any = await this.openRouterService.getJson<any>(prompt);
      return { success: true, results: Array.isArray(parsed) ? parsed : (parsed?.courses || parsed?.results || []) };
    } catch {
      return { success: true, results: ['B.Tech/B.E.', 'MS/M.Tech', 'MBA/PGDM', 'MBBS/Medicine', 'Data Science', 'Computer Science'] };
    }
  }
}
