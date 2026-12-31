
import { Injectable, Optional } from '@nestjs/common';
import { SiteSettingsService } from '../../site-settings/site-settings.service';

@Injectable()
export class OpenRouterService {
    private readonly apiUrl = 'https://openrouter.ai/api/v1/chat/completions';
    private readonly defaultApiKey = process.env.OPENROUTER_API_KEY || '';
    private readonly REQUEST_TIMEOUT_MS = 30_000; // 30 seconds
    private readonly adviceCache = new Map<string, { data: any[]; expiresAt: number }>();
    private readonly ADVICE_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

    constructor(@Optional() private readonly siteSettingsService?: SiteSettingsService) { }

    public async getApiKey(): Promise<string> {
        if (this.siteSettingsService) {
            try {
                const settings = await this.siteSettingsService.getSettings();
                if (settings?.openRouterApiKey && settings.openRouterApiKey.startsWith('sk-')) {
                    return settings.openRouterApiKey;
                }
            } catch (e) { }
        }
        return this.defaultApiKey;
    }

    public async getAiConfig(): Promise<{ model?: string; temperature?: number }> {
        if (this.siteSettingsService) {
            try {
                const settings = await this.siteSettingsService.getSettings();
                const model = typeof settings?.aiModel === 'string' && settings.aiModel.trim()
                    ? settings.aiModel.trim()
                    : undefined;
                const temperature = typeof settings?.aiTemperature === 'number'
                    ? settings.aiTemperature
                    : undefined;
                return { model, temperature };
            } catch (e) { }
        }
        return {};
    }

    // Fallback models to try if primary model fails (in order of preference)
    private readonly FALLBACK_MODELS = [
        'google/gemini-2.5-flash',
        'google/gemini-2.0-flash-001',
        'openai/gpt-4o-mini',
        'meta-llama/llama-3.3-70b-instruct',
        'mistralai/mistral-7b-instruct:free',
    ];

    private readonly VISION_FALLBACK_MODELS = [
        'google/gemini-2.5-flash',
        'google/gemini-2.0-flash-001',
        'openai/gpt-4o-mini',
    ];

    /** Create an AbortSignal that auto-aborts after the configured timeout. */
    private createTimeoutSignal(customTimeoutMs?: number): AbortSignal {
        return AbortSignal.timeout(customTimeoutMs || this.REQUEST_TIMEOUT_MS);
    }

    async chat(prompt: string, model?: string): Promise<string> {
        const apiKey = await this.getApiKey();
        if (!apiKey || apiKey === 'your_openrouter_api_key_here') {
            console.warn('OPENROUTER_API_KEY is not set. Using mock response or failing.');
            throw new Error('OPENROUTER_API_KEY is not configured in environment variables.');
        }

        const aiConfig = await this.getAiConfig();
        const selectedModel = aiConfig.model || model || 'google/gemini-2.5-flash';

        const requestBody: any = {
            model: selectedModel,
            messages: [
                { role: 'user', content: prompt }
            ],
            max_tokens: 2048,
            ...(aiConfig.temperature !== undefined ? { temperature: aiConfig.temperature } : {}),
        };

        const maskedKey = apiKey ? `${apiKey.slice(0, 4)}...${apiKey.slice(-4)} (len ${apiKey.length})` : '[NOT SET]';
        console.log('OpenRouter request:', {
            url: this.apiUrl,
            model: requestBody.model,
            promptLength: prompt.length,
            openRouterKey: maskedKey
        });

        try {
            const response = await fetch(this.apiUrl, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                    'HTTP-Referer': 'https://vidyaloan.com',
                    'X-Title': 'VidyaLoan',
                },
                body: JSON.stringify(requestBody),
                signal: this.createTimeoutSignal(),
            });

            if (!response.ok) {
                const errorBody = await response.text();
                console.error('OpenRouter API error details:', {
                    status: response.status,
                    statusText: response.statusText,
                    body: errorBody
                });
                throw new Error(`OpenRouter API error: ${response.statusText} - ${errorBody}`);
            }

            const data = await response.json();
            return data.choices?.[0]?.message?.content || '';
        } catch (error) {
            console.error('OpenRouter request failed:', error?.message || error);
            // Handle timeout errors
            if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || error?.message?.includes('timed out')) {
                console.warn('OpenRouter request timed out after', this.REQUEST_TIMEOUT_MS, 'ms');
                if (prompt.includes('universities')) {
                    return JSON.stringify({ universities: [] });
                }
                return "Our AI assistant is temporarily busy. Please try again in a few minutes.";
            }
            if (error?.message?.includes('429') || error?.message?.includes('rate_limit')) {
                console.warn('Rate limit hit. Returning mock response for stability.');
                if (prompt.includes('universities')) {
                    return JSON.stringify([{
                        name: "Stanford University (Mock)", loc: "California, USA", slug: "stanford",
                        rank: 3, accept: 4, tuition: 55000, country: "USA", description: "A top research university."
                    }]);
                }
                return "Our AI assistant is temporarily busy due to high demand. Please try again in a few minutes.";
            }
            throw error;
        }
    }

    async getJson<T>(
        prompt: string,
        model?: string,
        options?: { maxTokens?: number; timeoutMs?: number; maxModels?: number; temperature?: number; preferredModels?: string[] }
    ): Promise<T> {
        const jsonPrompt = `${prompt}\n\nIMPORTANT: Respond ONLY with valid JSON. Do not include markdown formatting.`;
        const apiKey = await this.getApiKey();
        if (!apiKey || apiKey === 'your_openrouter_api_key_here') throw new Error('OPENROUTER_API_KEY is not configured');

        const aiConfig = await this.getAiConfig();
        const effectiveTemp = options?.temperature ?? aiConfig.temperature;

        // Prioritize explicit preferredModels (if provided), then Admin Site Settings aiModel, explicit caller model, then fallback list
        const allModels = [
            ...(options?.preferredModels || []),
            model,
            aiConfig.model,
            ...this.FALLBACK_MODELS,
        ]
            .filter((m): m is string => Boolean(m && m.trim()))
            .filter((m, i, a) => a.indexOf(m) === i); // Remove duplicates
        const modelsToTry = options?.maxModels ? allModels.slice(0, options.maxModels) : allModels;
        let lastError: Error | null = null;
        let content = '';

        for (const currentModel of modelsToTry) {
            try {
                const response = await fetch(this.apiUrl, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                        'Content-Type': 'application/json',
                        'HTTP-Referer': 'https://vidyaloan.com',
                        'X-Title': 'VidyaLoan',
                    },
                    body: JSON.stringify({
                        model: currentModel,
                        messages: [{ role: 'user', content: jsonPrompt }],
                        response_format: { type: "json_object" },
                        max_tokens: options?.maxTokens ?? 2048,
                        ...(effectiveTemp !== undefined ? { temperature: effectiveTemp } : {}),
                    }),
                    signal: this.createTimeoutSignal(options?.timeoutMs),
                });

                if (response.ok) {
                    const data = await response.json();
                    content = data.choices?.[0]?.message?.content || '';
                    if (content) {
                        console.log(`[getJson] Successfully used model: ${currentModel}`);
                        break; // Successfully got content, exit loop
                    }
                } else {
                    const errorBody = await response.text();
                    if (
                        response.status === 404 &&
                        (errorBody.includes('No endpoints found') ||
                            errorBody.includes('does not exist') ||
                            errorBody.includes('no longer available') ||
                            errorBody.includes('no provider serves'))
                    ) {
                        console.warn(`Model ${currentModel} not found (404). Trying fallback model...`);
                        lastError = new Error(`Model not found: ${currentModel}`);
                        continue; // Try next model
                    } else if (response.status === 400 && errorBody.includes('json_validate_failed')) {
                        console.warn(`Model ${currentModel}: Native JSON mode failed. Retrying with standard mode...`);
                        content = await this.chat(jsonPrompt, currentModel);
                        if (content) break;
                    } else if (response.status === 429 || errorBody.includes('rate_limit')) {
                        console.warn(`Model ${currentModel}: Rate limited. Trying fallback...`);
                        lastError = new Error(`Rate limit hit for ${currentModel}`);
                        continue;
                    } else {
                        console.warn(`Model ${currentModel} failed with status ${response.status}. Trying fallback...`);
                        lastError = new Error(`OpenRouter error: ${response.statusText}`);
                        continue;
                    }
                }
            } catch (error) {
                console.warn(`[getJson] Model ${currentModel} attempt failed:`, error?.message || error);
                lastError = error as Error;

                // On timeout/abort, skip to next model
                if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || error?.message?.includes('timed out')) {
                    continue;
                }
                // For other errors, also continue to next model
                continue;
            }
        }

        if (!content && lastError) {
            console.error('All getJson models failed. Returning empty result.');
            // Return empty result for specific request types
            if (prompt.includes('universities')) return { universities: [] } as any;
            if (prompt.includes('courses')) return { courses: [] } as any;
            return {} as T;
        }

        try {
            let cleaned = content.replace(/```json/g, '').replace(/```/g, '').trim();
            const firstBrace = cleaned.indexOf('{');
            const firstBracket = cleaned.indexOf('[');
            let start = -1;
            let end = -1;

            if (firstBrace !== -1 && (firstBracket === -1 || (firstBrace < firstBracket && firstBrace !== -1))) {
                start = firstBrace;
                end = cleaned.lastIndexOf('}');
            } else if (firstBracket !== -1) {
                start = firstBracket;
                end = cleaned.lastIndexOf(']');
            }

            if (start === -1 || end === -1 || end < start) {
                if (prompt.includes('universities')) return { universities: [] } as any;
                throw new Error('No valid JSON structure found in response');
            }

            let jsonString = cleaned.slice(start, end + 1);
            jsonString = jsonString.replace(/:\s*(\d+)-(\d+)\s*(,|})/g, ': "$1-$2"$3');
            return JSON.parse(jsonString) as T;
        } catch (e) {
            console.error('Failed to parse JSON response:', content);
            if (prompt.includes('universities')) return { universities: [] } as any;
            throw new Error(`AI response was not valid JSON: ${e.message}`);
        }
    }

    async searchAdvice(query: string, type: 'university' | 'course' | 'ug_university', context?: any): Promise<any[]> {
        const cacheKey = JSON.stringify({
            type,
            query: (query || '').trim().toLowerCase(),
            country: (context?.country || '').trim().toLowerCase(),
            course: (context?.course || '').trim().toLowerCase(),
            degree: (context?.degree || '').trim().toLowerCase(),
        });
        const cached = this.adviceCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return cached.data;
        }

        let prompt = '';
        if (type === 'university') {
            const country = context?.country || '';
            const course = context?.course || '';

            prompt = `Search for REAL, ACCREDITED universities ${query ? `matching or relevant to "${query}"` : 'that are popular'} for international students.
            ${country ? `PRIORITY: Focus PRIMARILY on universities located in "${country}".` : ''}
            ${course ? `SECONDARY FOCUS: Universities strong in "${course}".` : ''}
            Rank returned universities in descending order of acceptance rates for international students.

            Context Details: ${JSON.stringify(context || {})}

            Requirement: Return a JSON object with a "universities" key containing up to 8 objects.
            For each university, provide:
            - name, loc, slug, rank (number), accept (number, e.g. 65), country (use standard short name like "USA", "UK", "Canada", "Australia", "Germany", "Ireland" when applicable), course, tuitionInr (annual tuition in INR integer), livingCostInr (annual living cost in INR integer), durationMonths (number, e.g. 24), requirements (concise string), intake (e.g. "Fall 2026"), description, website

            MUST respond ONLY with JSON.`;
        } else if (type === 'ug_university') {
            prompt = `Search for REAL undergraduate degree or engineering colleges/universities matching or relevant to "${query || ''}". 
            STRICT CRITICAL REQUIREMENT: Return ONLY colleges and universities located INSIDE THE COUNTRY OF INDIA. Do not include any university, college, or institution from any country other than India.
            Return a JSON object with a "universities" key.
            The "universities" key should be an array of up to 5 objects.
            For each university, provide:
            - name, loc (City, State, India), country: "India", pincode
            
            MUST respond ONLY with JSON.`;
        } else {
            prompt = `Search for valid courses/fields of study matching or relevant to "${query || ''}".
            Return a JSON object with a "courses" key.
            MUST respond ONLY with JSON.`;
        }

        const res = await this.getJson<any>(prompt, undefined, {
            maxTokens: 1600,
            timeoutMs: 12000,
            maxModels: 2,
        });
        const list = ((res && (res.universities || res.courses)) || []) as any[];
        if (list.length > 0) {
            this.adviceCache.set(cacheKey, {
                data: list,
                expiresAt: Date.now() + this.ADVICE_CACHE_TTL_MS,
            });
        }
        return list;
    }

    async chatWithVision(prompt: string, imageUrl: string, model: string = 'google/gemini-2.5-flash'): Promise<string> {
        const apiKey = await this.getApiKey();
        if (!apiKey || apiKey === 'your_openrouter_api_key_here') {
            throw new Error('OPENROUTER_API_KEY is not configured');
        }

        const aiConfig = await this.getAiConfig();
        const isPdf = imageUrl.startsWith('data:application/pdf');
        const modelsToTry = Array.from(new Set(
            (isPdf
                ? [aiConfig.model, ...this.VISION_FALLBACK_MODELS, model]
                : [aiConfig.model, model, ...this.VISION_FALLBACK_MODELS]
            ).filter((m): m is string => Boolean(m && m.trim())),
        ));

        let lastError: Error | null = null;
        for (const currentModel of modelsToTry) {
            console.log(`[OpenRouter Vision] Attempting extraction with model: ${currentModel}...`);

            // Use OpenRouter's standard file block for PDFs and image_url for images
            const contentItems: any[] = [
                { type: 'text', text: prompt },
                isPdf
                    ? {
                        type: 'file',
                        file: {
                            filename: 'document.pdf',
                            file_data: imageUrl,
                        },
                    }
                    : {
                        type: 'image_url',
                        image_url: { url: imageUrl },
                    },
            ];

            const requestBody = {
                model: currentModel,
                messages: [
                    {
                        role: 'user',
                        content: contentItems
                    }
                ],
                max_tokens: 2048,
                temperature: 0,
            };

            try {
                const response = await fetch(this.apiUrl, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                        'Content-Type': 'application/json',
                        'HTTP-Referer': 'https://vidyaloan.com',
                        'X-Title': 'VidyaLoan',
                    },
                    body: JSON.stringify(requestBody),
                    signal: this.createTimeoutSignal(90_000), // 90 seconds timeout for vision/PDF tasks
                });

                if (!response.ok) {
                    const errorBody = await response.text();
                    if (
                        response.status === 404 &&
                        (errorBody.includes('No endpoints found') ||
                            errorBody.includes('does not exist') ||
                            errorBody.includes('no longer available') ||
                            errorBody.includes('no provider serves'))
                    ) {
                        console.warn(`[OpenRouter Vision] Model ${currentModel} not found (404). Trying next model...`);
                        lastError = new Error(`Model not found: ${currentModel}`);
                        continue;
                    }
                    throw new Error(`OpenRouter Vision API error: ${response.status} - ${errorBody}`);
                }

                const data = await response.json();
                const content = data.choices?.[0]?.message?.content;
                if (content) {
                    console.log(`[OpenRouter Vision] Successfully extracted details using model: ${currentModel}`);
                    return content;
                }
            } catch (err: any) {
                console.warn(`[OpenRouter Vision] Model ${currentModel} failed: ${err.message || err}`);
                lastError = err;
                // Continue to next model on error
                continue;
            }
        }
        throw lastError || new Error('All vision endpoints failed to respond.');
    }

    async transcribeAndSummarizeAudio(
        audioBuffer: Buffer,
        filename: string,
        context?: { leadName?: string; phoneNumber?: string; callerName?: string },
    ): Promise<{
        transcript: string;
        summary: string;
        sentiment: 'positive' | 'neutral' | 'negative';
        actionItems: string[];
    }> {
        const apiKey = await this.getApiKey();
        if (!apiKey || apiKey === 'your_openrouter_api_key_here') {
            throw new Error('OPENROUTER_API_KEY is not configured in environment variables.');
        }

        const extMatch = (filename || '').toLowerCase().match(/\.([a-z0-9]+)$/);
        const rawExt = extMatch ? extMatch[1] : 'mp3';
        const formatMap: Record<string, string> = {
            mp3: 'mp3',
            mpeg: 'mp3',
            wav: 'wav',
            ogg: 'ogg',
            oga: 'ogg',
            opus: 'ogg',
            m4a: 'm4a',
            mp4: 'mp4',
            aac: 'aac',
            webm: 'webm',
            flac: 'flac',
        };
        const format = formatMap[rawExt] || 'mp3';
        const base64Audio = audioBuffer.toString('base64');

        const contextLines = [
            context?.leadName ? `Student/Lead: ${context.leadName}` : null,
            context?.phoneNumber ? `Phone: ${context.phoneNumber}` : null,
            context?.callerName ? `Agent/Caller: ${context.callerName}` : null,
        ]
            .filter(Boolean)
            .join(' | ');

        const prompt = `You are an education loan call quality analyst for VidyaLoans.
Listen carefully to the attached call recording audio${contextLines ? ` (${contextLines})` : ''}.
1. Transcribe the conversation accurately (if spoken in Hindi, Telugu, Tamil, or mixed English, transcribe clearly and provide English clarity where helpful). Label speakers (e.g. Agent:, Student:).
2. Write a concise 2-4 sentence call summary covering the main topic, loan/document discussion, and outcome.
3. Classify overall sentiment as "positive", "neutral", or "negative".
4. Extract concrete next action items as a string array (empty array if none).

Respond ONLY with valid JSON in this exact shape (no markdown fences):
{
  "transcript": "...",
  "summary": "...",
  "sentiment": "positive",
  "actionItems": ["..."]
}`;

        const audioModels = ['google/gemini-2.5-flash', 'google/gemini-2.0-flash-001'];
        let lastError: any = null;

        for (const currentModel of audioModels) {
            try {
                const response = await fetch(this.apiUrl, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                        'Content-Type': 'application/json',
                        'HTTP-Referer': 'https://vidyaloan.com',
                        'X-Title': 'VidyaLoan',
                    },
                    body: JSON.stringify({
                        model: currentModel,
                        messages: [
                            {
                                role: 'user',
                                content: [
                                    { type: 'text', text: prompt },
                                    {
                                        type: 'input_audio',
                                        input_audio: {
                                            data: base64Audio,
                                            format,
                                        },
                                    },
                                ],
                            },
                        ],
                        max_tokens: 4096,
                        temperature: 0.1,
                    }),
                    signal: this.createTimeoutSignal(120_000),
                });

                if (!response.ok) {
                    const errorBody = await response.text();
                    throw new Error(`OpenRouter Audio API error (${response.status}): ${errorBody}`);
                }

                const data = await response.json();
                const content: string = data?.choices?.[0]?.message?.content || '';
                if (!content) {
                    throw new Error(`Empty response from ${currentModel}`);
                }

                const cleaned = content
                    .replace(/^```json\s*/i, '')
                    .replace(/^```\s*/i, '')
                    .replace(/```\s*$/i, '')
                    .trim();

                let parsed: any = null;
                try {
                    parsed = JSON.parse(cleaned);
                } catch {
                    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
                    if (jsonMatch) {
                        parsed = JSON.parse(jsonMatch[0]);
                    }
                }

                const sentimentRaw = String(parsed?.sentiment || 'neutral').toLowerCase();
                const sentiment: 'positive' | 'neutral' | 'negative' =
                    sentimentRaw === 'positive' || sentimentRaw === 'negative' ? sentimentRaw : 'neutral';

                return {
                    transcript: String(parsed?.transcript || cleaned).trim(),
                    summary: String(parsed?.summary || 'Call recording transcribed.').trim(),
                    sentiment,
                    actionItems: Array.isArray(parsed?.actionItems)
                        ? parsed.actionItems.map((x: any) => String(x)).filter(Boolean)
                        : [],
                };
            } catch (err: any) {
                lastError = err;
                console.warn(`[OpenRouter Audio] Model ${currentModel} failed: ${err?.message || err}`);
                continue;
            }
        }

        throw lastError || new Error('All audio transcription models failed.');
    }
}
