import { api } from '@/services/api';
import { storage, DEFAULT_AGENT_SYSTEM_PROMPTS, DEFAULT_NEW_AGENT_PLANNER_PROMPT, DEFAULT_JARVIS_CONFIG, DEFAULT_SPECIALIST_CONFIG, DEFAULT_SPECIALIST_SLOT_CONFIGS, DEFAULT_IMAGE_PROVIDERS } from '@/lib/storage';
import { getLocation } from '@/services/location';
import {
  searchWikipedia,
  getWikipediaSummary,
  wikipediaToSearchResult,
  extractWikipediaSubject,
} from '@/services/wikipedia';
import {
  getWikidataEntity,
  formatWikidataForReport,
  wikidataToSearchResult,
  extractLastCapitalizedPhrase,
} from '@/services/wikidata';
import { stripConversationalMetaText } from '@/lib/format';
import { logToJarvisTerminal } from '@/lib/jarvisTerminalLogger';
import { formatCandidateBullet } from '@/lib/factFormatter';
import {
  hasPromptAttachments,
  extractUserQueryWithoutAttachments,
  isExplicitOutsideResearchQuery,
  isExplicitOutsideDocumentQuery,
} from '@/services/jarvisAttachmentService';
import { searchDocumentLibrary } from '@/services/documentLibraryService';
import { generatePuterImage, DEFAULT_PUTER_MODEL } from '@/services/puterImageService';
import {
  buildImageRequestBody,
  buildImageRequestHeaders,
  extractImageUrlFromJson,
} from '@/lib/imageProviderUtils';
import { applyReasoningConfig } from '@/lib/reasoningConfig';
import { appendSkillsToMessages } from '@/lib/skills';
import type {
  AIProviderConfig,
  AISource,
  JarvisAgentConfig,
  JarvisAgentId,
  JarvisChartData,
  JarvisExecutionStep,
  JarvisImageResult,
  JarvisPlannerOutput,
  JarvisSystemConfig,
  JarvisDynamicSpecialist,
  JarvisDynamicSpecialistTool,
  SearchResult,
  WikidataEntity,
  DocumentRetrievalResult,
} from '@/types';

export interface JarvisExecutionResult {
  answer: string;
  steps: JarvisExecutionStep[];
  sources: AISource[];
  diagramSvg?: string;
  chartData?: JarvisChartData | null;
  images?: JarvisImageResult[];
  retrievedDocChunks?: DocumentRetrievalResult[];
  promptImageVariations?: string[];
  promptImageRoughIdea?: string;
  dynamicSpecialists?: JarvisDynamicSpecialist[];
  error?: string;
}

export interface StepUpdateCallback {
  (step: JarvisExecutionStep): void;
}

export function extractImageQueryFromText(text: string): string | null {
  if (!text || typeof text !== 'string') return null;

  let raw = text.trim();
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch && fenceMatch[1]) {
    raw = fenceMatch[1].trim();
  }

  const startIdx = raw.indexOf('{');
  const endIdx = raw.lastIndexOf('}');
  if (startIdx >= 0 && endIdx > startIdx) {
    raw = raw.slice(startIdx, endIdx + 1);
  }

  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const q = parsed.searchQuery || parsed.query || parsed.imageQuery || parsed.search_query;
      if (q && typeof q === 'string' && q.trim().length > 0) {
        return q.trim();
      }
    }
  } catch {
    // If JSON parsing fails, continue to string match
  }

  // Fallback: Check if regex finds "searchQuery": "..."
  const regexMatch = text.match(/"searchQuery"\s*:\s*"([^"]+)"/i);
  if (regexMatch && regexMatch[1]) {
    return regexMatch[1].trim();
  }

  // Fallback: If returned a short single line query without JSON braces
  if (raw.length > 0 && raw.length < 120 && !raw.includes('{') && !raw.includes('}') && !raw.includes('\n')) {
    return raw.replace(/^["']|["']$/g, '').trim();
  }

  return null;
}

/**
 * Executes a real image search using NEXUS's existing search infrastructure
 * and official educational media APIs (Wikimedia Commons & Wikipedia) to retrieve
 * actual photos with real source URLs and attribution - NEVER fabricated.
 */
export async function fetchJarvisRealImages(
  searchQuery: string,
  limit = 4,
): Promise<JarvisImageResult[]> {
  const trimmed = searchQuery.trim();
  if (!trimmed) return [];

  const results: JarvisImageResult[] = [];
  const seenUrls = new Set<string>();

  // 1. First attempt: NEXUS search API with category "IMAGES"
  try {
    const apiResults = await api.search(trimmed, 'IMAGES');
    if (Array.isArray(apiResults) && apiResults.length > 0) {
      for (const item of apiResults) {
        const imgUrl = item.image || item.thumbnail;
        if (imgUrl && !seenUrls.has(imgUrl) && !imgUrl.endsWith('.svg') && !imgUrl.endsWith('.ico')) {
          seenUrls.add(imgUrl);
          results.push({
            title: item.title || trimmed,
            url: imgUrl,
            sourceUrl: item.url,
            domain: item.domain || 'web',
            thumbnailUrl: item.thumbnail || imgUrl,
            author: item.channel,
          });
        }
        if (results.length >= limit) break;
      }
    }
  } catch (err) {
    console.warn('[JARVIS Image Finder] Backend image search unavailable, falling back to Wikimedia/Wikipedia:', err);
  }

  // 2. Second attempt / supplement: Wikimedia Commons Search API for real photographic media
  if (results.length < limit) {
    try {
      const wikiCommonsUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
        trimmed,
      )}&gsrnamespace=6&gsrlimit=${limit * 2}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=800&format=json&origin=*`;

      const response = await fetch(wikiCommonsUrl, {
        headers: {
          'Api-User-Agent': 'NEXUS-Intelligence/1.0 (https://nexus.app; contact: support@nexus.app)',
        },
      });

      if (response.ok) {
        const data = (await response.json()) as {
          query?: {
            pages?: Record<
              string,
              {
                title?: string;
                imageinfo?: Array<{
                  url?: string;
                  thumburl?: string;
                  descriptionshorturl?: string;
                  descriptionurl?: string;
                  mime?: string;
                  extmetadata?: {
                    ObjectName?: { value?: string };
                    ImageDescription?: { value?: string };
                    Artist?: { value?: string };
                    LicenseShortName?: { value?: string };
                  };
                }>;
              }
            >;
          };
        };

        const pages = data.query?.pages ? Object.values(data.query.pages) : [];
        for (const page of pages) {
          const info = page.imageinfo?.[0];
          const imgUrl = info?.thumburl || info?.url;
          const mime = info?.mime || '';

          // Only accept standard photographic bitmap mime types (jpeg, png, webp)
          if (
            imgUrl &&
            !seenUrls.has(imgUrl) &&
            !mime.includes('svg') &&
            !mime.includes('pdf') &&
            !mime.includes('ogg') &&
            !mime.includes('audio') &&
            !mime.includes('video')
          ) {
            seenUrls.add(imgUrl);

            // Clean title: remove "File:" prefix and file extensions
            const cleanTitle = (page.title || trimmed)
              .replace(/^File:/i, '')
              .replace(/\.(jpg|jpeg|png|webp|tiff|gif)$/i, '')
              .replace(/_/g, ' ')
              .trim();

            const artistRaw = info.extmetadata?.Artist?.value;
            const cleanArtist = artistRaw ? artistRaw.replace(/<[^>]*>/g, '').trim() : undefined;
            const license = info.extmetadata?.LicenseShortName?.value;

            results.push({
              title: cleanTitle || trimmed,
              url: imgUrl,
              sourceUrl: info.descriptionshorturl || info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title || '')}`,
              domain: 'commons.wikimedia.org',
              thumbnailUrl: imgUrl,
              author: cleanArtist,
              license: license || 'Wikimedia Commons',
            });

            if (results.length >= limit) break;
          }
        }
      }
    } catch (wikiErr) {
      console.warn('[JARVIS Image Finder] Wikimedia Commons image fetch failed:', wikiErr);
    }
  }

  // 3. Third attempt / supplement: Wikipedia article thumbnail search
  if (results.length < limit) {
    try {
      const wikiArticles = await searchWikipedia(trimmed, limit);
      for (const article of wikiArticles) {
        if (article.thumbnail && !seenUrls.has(article.thumbnail)) {
          seenUrls.add(article.thumbnail);
          results.push({
            title: article.title,
            url: article.thumbnail,
            sourceUrl: article.url,
            domain: 'wikipedia.org',
            thumbnailUrl: article.thumbnail,
            license: 'Wikipedia',
          });
          if (results.length >= limit) break;
        }
      }
    } catch (artErr) {
      console.warn('[JARVIS Image Finder] Wikipedia article image fetch failed:', artErr);
    }
  }

  return results;
}

/**
 * Synthesizes an AI-generated image of the requested topic using the user's
 * currently active Image AI Provider (Pollinations GET, Hugging Face POST, etc.).
 */
export async function generateJarvisAiImage(
  prompt: string,
): Promise<JarvisImageResult | null> {
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt) return null;

  try {
    const activeProvider = storage.getActiveImageProvider() || DEFAULT_IMAGE_PROVIDERS[0];
    if (!activeProvider) return null;

    if (activeProvider.requestType === 'sdk') {
      try {
        const puterResult = await generatePuterImage(cleanPrompt, activeProvider.model || DEFAULT_PUTER_MODEL);
        if (puterResult?.url) {
          return {
            title: cleanPrompt,
            url: puterResult.url,
            thumbnailUrl: puterResult.url,
            domain: activeProvider.name || 'Puter.js',
            source: '🎨 AI Generated',
            imageType: 'ai',
            label: '🎨 AI Generated',
            author: activeProvider.name,
            description: `Generated using Puter.js (${puterResult.model}).`,
          };
        }
      } catch (sdkErr) {
        console.warn('[JARVIS Image Finder] Puter SDK generation failed, falling back to Pollinations GET:', sdkErr);
      }
    }

    const isCloudflare =
      activeProvider.url.toLowerCase().includes('cloudflare') ||
      (activeProvider.name && activeProvider.name.toLowerCase().includes('cloudflare'));
    const isPost =
      activeProvider.requestType === 'post' ||
      isCloudflare ||
      activeProvider.url.toLowerCase().includes('huggingface') ||
      activeProvider.url.toLowerCase().includes('hf-inference');

    const seed = Math.floor(Math.random() * 1000000);

    // Resolve active API key if configured
    let apiKey = '';
    if (activeProvider.keys && activeProvider.keys.length > 0) {
      if (activeProvider.keyStrategy === 'manual' && activeProvider.preferredKeyId) {
        apiKey = activeProvider.keys.find((k) => k.id === activeProvider.preferredKeyId)?.key?.trim() || '';
      }
      if (!apiKey) {
        const valid = activeProvider.keys.filter((k) => k.key && k.key.trim().length > 0);
        const healthy = valid.find((k) => k.status === 'healthy') || valid[0];
        apiKey = healthy?.key?.trim() || '';
      }
    }

    if (isPost) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 25000);

        const targetFetchUrl = isCloudflare ? '/api/proxy/cloudflare-image' : activeProvider.url.trim();
        const requestPayload = isCloudflare
          ? {
              prompt: cleanPrompt,
              url: activeProvider.url.trim(),
              model: activeProvider.model,
              apiKey,
              apiToken: apiKey,
            }
          : activeProvider.requestBodyTemplate
          ? buildImageRequestBody(activeProvider.requestBodyTemplate, cleanPrompt, 1024, 1024)
          : { inputs: cleanPrompt, prompt: cleanPrompt };

        const requestHeaders = buildImageRequestHeaders(activeProvider, apiKey);

        const response = await fetch(targetFetchUrl, {
          method: 'POST',
          headers: requestHeaders,
          body: JSON.stringify(requestPayload),
          signal: controller.signal,
          mode: 'cors',
        });
        clearTimeout(timeoutId);

        if (response.ok) {
          let base64Data = '';
          const contentType = (response.headers.get('content-type') || '').toLowerCase();

          if (contentType.includes('application/json') || contentType.includes('+json')) {
            const json = await response.json();
            const extracted = extractImageUrlFromJson(json);
            if (extracted) {
              base64Data = extracted;
            }
          } else {
            const blob = await response.blob();
            if (blob.type.includes('json')) {
              try {
                const text = await blob.text();
                const json = JSON.parse(text);
                const extracted = extractImageUrlFromJson(json);
                if (extracted) {
                  base64Data = extracted;
                }
              } catch {
                // Not JSON, continue with blob reader
              }
            }

            if (!base64Data) {
              base64Data = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result as string);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
              });
            }
          }

          if (base64Data) {
            return {
              title: cleanPrompt,
              url: base64Data,
              thumbnailUrl: base64Data,
              domain: activeProvider.name || 'AI Generator',
              source: '🎨 AI Generated',
              imageType: 'ai',
              label: '🎨 AI Generated',
              author: activeProvider.name,
              description: `Generated using ${activeProvider.name} neural visual engine.`,
            };
          }
        }
      } catch (postErr) {
        console.warn('[JARVIS Image Finder] POST AI generation failed, falling back to Pollinations GET:', postErr);
      }
    }

    // Default Pollinations GET generation
    const base = (activeProvider.requestType === 'get' && activeProvider.url
      ? activeProvider.url
      : 'https://image.pollinations.ai/prompt/'
    ).trim().replace(/\/+$/, '');

    const encodedPrompt = encodeURIComponent(cleanPrompt);
    const params = new URLSearchParams({
      width: '1024',
      height: '1024',
      seed: String(seed),
      nologo: 'true',
    });
    if (apiKey) {
      params.append('key', apiKey);
    }
    const fullUrl = `${base}/${encodedPrompt}?${params.toString()}`;

    return {
      title: cleanPrompt,
      url: fullUrl,
      thumbnailUrl: fullUrl,
      domain: activeProvider.name || 'Pollinations AI',
      source: '🎨 AI Generated',
      imageType: 'ai',
      label: '🎨 AI Generated',
      author: activeProvider.name || 'Pollinations',
      description: `Synthesized with ${activeProvider.name || 'Pollinations'} neural visual model.`,
    };
  } catch (err) {
    console.warn('[JARVIS Image Finder] AI Image synthesis error:', err);
    return null;
  }
}

function parseCellNumber(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return isNaN(val) ? null : val;
  const clean = String(val).replace(/[*_`~]/g, '').trim();
  if (!clean) return null;
  // Match numbers with commas, decimals, units (e.g. "3,349 mAh", "$799", "128 GB", "50 MP", "120 Hz", "25 W")
  const match = clean.match(/([+-]?\d{1,3}(?:,\d{3})*(?:\.\d+)?|[+-]?\d+(?:\.\d+)?)/);
  if (match && match[1]) {
    const num = parseFloat(match[1].replace(/,/g, ''));
    return isNaN(num) ? null : num;
  }
  return null;
}

export function extractChartDataFromMarkdownTable(
  text: string,
  titleHint?: string,
): JarvisChartData | null {
  if (!text || typeof text !== 'string') return null;

  const lines = text.split(/\r?\n/);
  let tableLines: string[] = [];
  const tables: string[][] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.includes('|')) {
      tableLines.push(trimmed);
    } else {
      if (tableLines.length >= 3) {
        tables.push([...tableLines]);
      }
      tableLines = [];
    }
  }
  if (tableLines.length >= 3) {
    tables.push([...tableLines]);
  }

  for (const table of tables) {
    if (table.length < 3) continue;

    // Line 0: Header
    const rawHeaderCells = table[0]
      .split('|')
      .map((c) => c.trim().replace(/[*_`]/g, ''))
      .filter((_, idx, arr) => idx > 0 && idx < arr.length - 1);

    // Filter out delimiter line (usually index 1)
    const dataRows = table
      .slice(1)
      .filter((row) => {
        const withoutPipes = row.replace(/[|\s]/g, '');
        return !/^[:-]+$/.test(withoutPipes);
      })
      .map((row) =>
        row
          .split('|')
          .map((c) => c.trim())
          .filter((_, idx, arr) => idx > 0 && idx < arr.length - 1),
      )
      .filter((row) => row.length >= 2 && !row.every((c) => /^[:-]+$/.test(c.replace(/[*_`]/g, ''))));

    if (rawHeaderCells.length < 2 || dataRows.length < 1) continue;

    const col0Values = dataRows.map((r) => r[0].replace(/[*_`]/g, '').trim());
    const entityCandidatesInHeader = rawHeaderCells.slice(1);

    // Case 1: Header contains entities (e.g. ['iPhone 15', 'Galaxy S24', 'Pixel 8']), rows contain specs/metrics
    let numericRowHits = 0;
    const rowSeriesList: Array<{ name: string; values: number[] }> = [];

    dataRows.forEach((row) => {
      const rowName = row[0].replace(/[*_`]/g, '').trim();
      const cells = row.slice(1);
      const nums = cells.map(parseCellNumber);
      const validNumsCount = nums.filter((n): n is number => n !== null).length;

      if (validNumsCount >= 1) {
        numericRowHits++;
        rowSeriesList.push({
          name: rowName,
          values: nums.map((n) => (n !== null ? n : 0)),
        });
      }
    });

    // Case 2: Header contains metrics/specs (e.g. ['Battery (mAh)', 'RAM (GB)']), col 0 contains entities
    let numericColHits = 0;
    const colSeriesList: Array<{ name: string; values: number[] }> = [];

    for (let cIdx = 1; cIdx < rawHeaderCells.length; cIdx++) {
      const colName = rawHeaderCells[cIdx];
      const colVals = dataRows.map((r) => parseCellNumber(r[cIdx]));
      const validCount = colVals.filter((n): n is number => n !== null).length;
      if (validCount >= 1) {
        numericColHits++;
        colSeriesList.push({
          name: colName,
          values: colVals.map((n) => (n !== null ? n : 0)),
        });
      }
    }

    // Determine best structure:
    if (numericRowHits >= 1 && entityCandidatesInHeader.length >= 2) {
      return {
        chartType: 'bar',
        title: titleHint ? `${titleHint.replace(/^compare\s+/i, '').trim()} Specifications` : 'Comparative Specifications',
        labels: entityCandidatesInHeader,
        series: rowSeriesList,
      };
    } else if (numericColHits >= 1 && col0Values.length >= 2) {
      const isTimeSeries = col0Values.some((v) =>
        /\b(19\d\d|20\d\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|q[1-4]|20[2-3]\d)\b/i.test(v),
      );
      return {
        chartType: isTimeSeries ? 'line' : 'bar',
        title: titleHint ? `${titleHint.replace(/^compare\s+/i, '').trim()} Specifications` : 'Comparative Specifications',
        labels: col0Values,
        series: colSeriesList,
      };
    }
  }

  return null;
}

export function extractChartDataFromBulletPoints(
  text: string,
  titleHint?: string,
): JarvisChartData | null {
  if (!text || typeof text !== 'string') return null;

  const lines = text.split(/\r?\n/);
  const itemEntries: Array<{ entity: string; specs: Record<string, number> }> = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('-') && !trimmed.startsWith('*') && !/^\d+\./.test(trimmed)) continue;

    // Pattern: - **Entity Name**: spec 1 (val), spec 2 (val)
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;

    const rawEntity = trimmed.slice(0, colonIdx).replace(/^[-*\d.]+\s*/, '').replace(/[*_`]/g, '').trim();
    const rawContent = trimmed.slice(colonIdx + 1);

    if (!rawEntity) continue;

    // Look for spec key-values e.g. "Battery: 3,349 mAh", "48 MP camera", "6 GB RAM"
    const specs: Record<string, number> = {};
    const clauses = rawContent.split(/[,;]/);

    for (const clause of clauses) {
      const num = parseCellNumber(clause);
      if (num !== null) {
        let metricName = clause.replace(/([+-]?\d{1,3}(?:,\d{3})*(?:\.\d+)?|[+-]?\d+(?:\.\d+)?)/g, '').replace(/[*_`]/g, '').trim();
        metricName = metricName.replace(/^[:\s-]+/, '').replace(/[:\s-]+$/, '');
        if (!metricName) metricName = 'Value';
        specs[metricName] = num;
      }
    }

    if (Object.keys(specs).length > 0) {
      itemEntries.push({ entity: rawEntity, specs });
    }
  }

  if (itemEntries.length >= 2) {
    const allMetrics = Array.from(new Set(itemEntries.flatMap((e) => Object.keys(e.specs))));
    if (allMetrics.length > 0) {
      const labels = itemEntries.map((e) => e.entity);
      const series = allMetrics.map((metric) => ({
        name: metric,
        values: itemEntries.map((e) => e.specs[metric] ?? 0),
      }));

      return {
        chartType: 'bar',
        title: titleHint ? `${titleHint.replace(/^compare\s+/i, '').trim()} Comparison` : 'Comparative Data Analysis',
        labels,
        series,
      };
    }
  }

  return null;
}

export function extractChartDataFromText(
  text: string,
  fallbackContextText?: string,
  titleHint?: string,
): JarvisChartData | null {
  if (!text || typeof text !== 'string') {
    if (fallbackContextText) {
      return (
        extractChartDataFromMarkdownTable(fallbackContextText, titleHint) ||
        extractChartDataFromBulletPoints(fallbackContextText, titleHint)
      );
    }
    return null;
  }

  // 1. Strip markdown code fences if present: ```json ... ```
  let raw = text.trim();
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch && fenceMatch[1]) {
    raw = fenceMatch[1].trim();
  }

  // 2. Find outermost JSON boundary ({ ... } or [ ... ])
  const firstBrace = raw.indexOf('{');
  const lastBrace = raw.lastIndexOf('}');
  const firstBracket = raw.indexOf('[');
  const lastBracket = raw.lastIndexOf(']');

  let toParse = raw;
  if (firstBrace >= 0 && lastBrace > firstBrace && (firstBracket < 0 || firstBrace < firstBracket)) {
    toParse = raw.slice(firstBrace, lastBrace + 1);
  } else if (firstBracket >= 0 && lastBracket > firstBracket) {
    toParse = raw.slice(firstBracket, lastBracket + 1);
  }

  try {
    const parsed = JSON.parse(toParse);

    // Format A: Object with series & labels
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      const rawChartType = String(obj.chartType || obj.type || '').toLowerCase();
      const chartType: 'bar' | 'line' = rawChartType === 'line' ? 'line' : 'bar';
      const title = String(obj.title || obj.name || obj.heading || (titleHint ? `${titleHint} Comparison` : 'Data Comparison'));

      // Extract labels / categories
      const rawLabels =
        obj.labels ||
        obj.categories ||
        obj.xAxis ||
        obj.x_axis ||
        obj.columns ||
        obj.keys ||
        [];
      const labels: string[] = Array.isArray(rawLabels) ? rawLabels.map((l: unknown) => String(l ?? '')) : [];

      // Extract series / datasets
      const rawSeries = obj.series || obj.datasets || obj.data || obj.metrics;
      let series: Array<{ name: string; values: number[] }> = [];

      if (Array.isArray(rawSeries)) {
        series = rawSeries
          .filter((s: unknown): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
          .map((s) => {
            const name = String(s.name || s.label || s.title || 'Series');
            const vals = Array.isArray(s.values)
              ? s.values
              : Array.isArray(s.data)
              ? s.data
              : Array.isArray(s.points)
              ? s.points
              : [];
            const values = vals.map((v: unknown) => {
              const num = parseCellNumber(v);
              return num !== null ? num : 0;
            });
            return { name, values };
          })
          .filter((s) => s.values.length > 0);
      }

      if (series.length > 0 && labels.length > 0) {
        // Equalize series values length with labels length if needed
        const normalizedSeries = series.map((s) => {
          const values = [...s.values];
          while (values.length < labels.length) values.push(0);
          return { name: s.name, values: values.slice(0, labels.length) };
        });
        return {
          chartType,
          title,
          series: normalizedSeries,
          labels,
        };
      }
    }

    // Format B: Array of row objects e.g. [{ year: '2020', itemA: 10, itemB: 20 }, ...]
    if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null) {
      const rows = parsed as Array<Record<string, unknown>>;
      const keys = Object.keys(rows[0]);
      const labelKey = keys.find((k) => typeof rows[0][k] === 'string') || keys[0];
      const numericKeys = keys.filter((k) => k !== labelKey && rows.some((r) => parseCellNumber(r[k]) !== null));

      if (numericKeys.length > 0) {
        const labels = rows.map((r, i) => String(r[labelKey] ?? `Point ${i + 1}`));
        const series = numericKeys.map((k) => ({
          name: k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' '),
          values: rows.map((r) => {
            const num = parseCellNumber(r[k]);
            return num !== null ? num : 0;
          }),
        }));

        return {
          chartType: 'bar',
          title: titleHint ? `${titleHint} Comparison` : 'Comparative Data Analysis',
          series,
          labels,
        };
      }
    }
  } catch {
    // If JSON parsing fails, fall through to table extraction
  }

  // 3. Fallback to Markdown Table extraction on the model output itself
  const tableData = extractChartDataFromMarkdownTable(text, titleHint);
  if (tableData) return tableData;

  // 4. Fallback to Bullet Points extraction on the model output itself
  const bulletData = extractChartDataFromBulletPoints(text, titleHint);
  if (bulletData) return bulletData;

  // 5. Fallback to Markdown Table extraction on fallbackContextText (e.g. finalAnswer or facts)
  if (fallbackContextText) {
    const fallbackTableData = extractChartDataFromMarkdownTable(fallbackContextText, titleHint);
    if (fallbackTableData) return fallbackTableData;

    const fallbackBulletData = extractChartDataFromBulletPoints(fallbackContextText, titleHint);
    if (fallbackBulletData) return fallbackBulletData;
  }

  return null;
}

export function extractSvgFromText(text: string): string | undefined {
  if (!text || typeof text !== 'string') return undefined;

  let candidate = text.trim();

  // Strip xml declarations and doctypes
  candidate = candidate.replace(/<\?xml[\s\S]*?\?>/gi, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '');

  // 1. Check if enclosed in markdown code fences ```xml / ```svg / ```html / ```
  const fenceMatch = candidate.match(/```(?:xml|svg|html)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch && fenceMatch[1]) {
    candidate = fenceMatch[1].trim();
  }

  // 2. Direct regex match for <svg ... </svg>
  const svgMatch = candidate.match(/<svg[\s\S]*?<\/svg>/i);
  if (svgMatch && svgMatch[0]) {
    return cleanSvg(svgMatch[0]);
  }

  // 3. Match from first <svg to last </svg>
  const startIdx = candidate.indexOf('<svg');
  const lastEndIdx = candidate.lastIndexOf('</svg>');
  if (startIdx >= 0 && lastEndIdx > startIdx) {
    const slice = candidate.slice(startIdx, lastEndIdx + 6).trim();
    return cleanSvg(slice);
  }

  // 4. Fallback: starts with <svg but truncated before closing </svg>
  if (startIdx >= 0) {
    let slice = candidate.slice(startIdx).trim();
    if (slice.lastIndexOf('<') > slice.lastIndexOf('>')) {
      slice = slice.slice(0, slice.lastIndexOf('<')).trim();
    }
    if (!slice.endsWith('</svg>')) {
      if (slice.includes('<defs>') && !slice.includes('</defs>')) {
        slice += '\n</defs>';
      }
      if (slice.includes('<g') && (slice.match(/<g\b/g) || []).length > (slice.match(/<\/g>/g) || []).length) {
        const diff = (slice.match(/<g\b/g) || []).length - (slice.match(/<\/g>/g) || []).length;
        slice += '\n' + '</g>\n'.repeat(diff);
      }
      slice += '\n</svg>';
    }
    return cleanSvg(slice);
  }

  return undefined;
}

function cleanSvg(svg: string): string {
  let cleaned = svg.trim();

  // Strip xml declarations and markdown ticks
  cleaned = cleaned
    .replace(/^```(?:svg|xml|html)?/i, '')
    .replace(/```$/, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .trim();

  // Ensure xmlns is present if missing
  if (!cleaned.includes('xmlns="http://www.w3.org/2000/svg"')) {
    cleaned = cleaned.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }

  // Ensure viewBox is present
  if (!cleaned.includes('viewBox=')) {
    cleaned = cleaned.replace(/<svg\b/i, '<svg viewBox="0 0 800 480"');
  }

  // Ensure width/height are responsive
  if (!cleaned.includes('width="') && !cleaned.includes("width='")) {
    cleaned = cleaned.replace(/<svg\b/i, '<svg width="100%" height="100%"');
  }

  return cleaned;
}

function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function extractTimestampFromVerifiedItem(item: unknown): number {
  if (!item) return -1;
  let dateStr = '';
  if (typeof item === 'object' && item !== null) {
    const obj = item as Record<string, unknown>;
    dateStr = String(obj.eventDate || obj.publishedAt || obj.updatedAt || '').trim();
  } else if (typeof item === 'string') {
    const match = item.match(/\b(20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
    if (match) {
      dateStr = match[0];
    } else {
      const matchYear = item.match(/\b(20\d\d)\b/);
      if (matchYear) {
        dateStr = matchYear[1];
      }
    }
  }

  if (!dateStr || dateStr.toLowerCase().includes('unknown')) return -1;
  const ms = Date.parse(dateStr);
  return !isNaN(ms) && ms > 0 ? ms : -1;
}

export function generateConceptBlueprintSvg(query: string, contextText: string): string {
  const cleanTitle = query.replace(/[?.,!]+$/, '').trim();
  const lines = contextText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 10 && !l.startsWith('#') && !l.startsWith('---'));

  const points: Array<{ title: string; desc: string }> = [];
  for (const line of lines) {
    const bulletMatch = line.match(/^[-*•\d.]+\s*(?:\*\*(.*?)\*\*|([A-Za-z0-9\s-]+):)\s*(.*)/);
    if (bulletMatch) {
      const stepTitle = (bulletMatch[1] || bulletMatch[2] || 'Stage').trim().slice(0, 24);
      const stepDesc = (bulletMatch[3] || line).replace(/[*_`]/g, '').trim().slice(0, 70);
      points.push({ title: stepTitle, desc: stepDesc });
    } else if (line.includes('**') && points.length < 4) {
      const strongMatch = line.match(/\*\*(.*?)\*\*(.*)/);
      if (strongMatch) {
        points.push({
          title: strongMatch[1].trim().slice(0, 24),
          desc: strongMatch[2].replace(/^[:\s-]+/, '').trim().slice(0, 70),
        });
      }
    }
    if (points.length >= 4) break;
  }

  if (points.length < 3) {
    const words = cleanTitle.split(' ').filter((w) => w.length > 3);
    points.length = 0;
    points.push({ title: 'Inception & Input', desc: `Initiating core ${words[0] || 'system'} elements` });
    points.push({ title: 'Dynamics & Flow', desc: `Active transformations for ${cleanTitle.slice(0, 30)}` });
    points.push({ title: 'Resolution & Output', desc: `Stabilization, cyclic balance & final outcomes` });
  }

  const colors = ['#00f0ff', '#38bdf8', '#818cf8', '#34d399'];
  const count = points.length;
  const nodeWidth = 200;
  const nodeHeight = 110;
  const startX = 60;
  const gap = count > 1 ? (740 - startX - nodeWidth) / (count - 1) : 0;
  const nodeY = 190;

  let nodesSvg = '';
  let arrowsSvg = '';

  points.forEach((p, idx) => {
    const x = startX + idx * gap;
    const col = colors[idx % colors.length];

    nodesSvg += `
      <g>
        <rect x="${x}" y="${nodeY}" width="${nodeWidth}" height="${nodeHeight}" rx="12" fill="#0f172a" stroke="${col}" stroke-width="1.8"/>
        <circle cx="${x + 24}" cy="${nodeY + 28}" r="12" fill="${col}" fill-opacity="0.2" stroke="${col}" stroke-width="1.5"/>
        <text x="${x + 24}" y="${nodeY + 33}" font-family="system-ui, sans-serif" font-size="12" font-weight="bold" fill="${col}" text-anchor="middle">${idx + 1}</text>
        <text x="${x + 44}" y="${nodeY + 33}" font-family="system-ui, sans-serif" font-size="13" font-weight="bold" fill="#ffffff">${escapeXml(p.title)}</text>
        <text x="${x + 16}" y="${nodeY + 62}" font-family="system-ui, sans-serif" font-size="11" fill="#94a3b8">
          <tspan x="${x + 16}" dy="0">${escapeXml(p.desc.slice(0, 30))}</tspan>
          <tspan x="${x + 16}" dy="16">${escapeXml(p.desc.slice(30, 62))}</tspan>
        </text>
      </g>
    `;

    if (idx < count - 1) {
      const arrowStartX = x + nodeWidth + 6;
      const arrowEndX = x + gap - 6;
      const arrowY = nodeY + nodeHeight / 2;
      arrowsSvg += `
        <path d="M ${arrowStartX} ${arrowY} L ${arrowEndX} ${arrowY}" stroke="#38bdf8" stroke-width="2" stroke-dasharray="4,4" marker-end="url(#arrow)" />
      `;
    }
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 480" width="100%" height="100%">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#070d19" />
      <stop offset="50%" stop-color="#0a1329" />
      <stop offset="100%" stop-color="#050814" />
    </linearGradient>
    <marker id="arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
    </marker>
  </defs>
  <rect width="100%" height="100%" rx="16" fill="url(#bgGrad)" stroke="#1e293b" stroke-width="1.5"/>
  <text x="400" y="55" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="bold" fill="#f8fafc" text-anchor="middle" letter-spacing="0.5">
    ${escapeXml(cleanTitle.toUpperCase())}
  </text>
  <text x="400" y="80" font-family="system-ui, -apple-system, sans-serif" font-size="12" fill="#64748b" text-anchor="middle">
    ARCHITECTURAL VECTOR BLUEPRINT • JARVIS INTELLIGENCE
  </text>
  <line x1="120" y1="105" x2="680" y2="105" stroke="#334155" stroke-width="1" stroke-dasharray="6,6"/>
  ${arrowsSvg}
  ${nodesSvg}
  <rect x="250" y="380" width="300" height="34" rx="17" fill="#0b1528" stroke="#38bdf8" stroke-width="1" stroke-opacity="0.4"/>
  <text x="400" y="402" font-family="system-ui, sans-serif" font-size="11" fill="#38bdf8" text-anchor="middle">
    ⚡ Continuous Execution Flow &amp; Systemic Balance
  </text>
</svg>`;
}

function resolveProviderConfig(
  agentConfig: JarvisAgentConfig,
  isFallback = false,
  overrideMaxTokens?: number,
): { provider: AIProviderConfig | null; model: string; reasoningParams?: Record<string, unknown> | null; error?: string } {
  const providerId = isFallback ? agentConfig.fallbackProviderId : agentConfig.providerId;
  const modelId = isFallback ? agentConfig.fallbackModelId : agentConfig.modelId;
  const effectiveMaxTokens = overrideMaxTokens !== undefined ? overrideMaxTokens : agentConfig.maxTokens;

  const state = storage.getAIProvidersState();
  const activeCustom = storage.getActiveAIProvider();

  let resolvedConfig: AIProviderConfig | null = null;
  let liveModel = modelId || 'deepseek/deepseek-chat';

  if (!providerId || providerId === 'existing') {
    if (activeCustom) {
      liveModel =
        activeCustom.model && activeCustom.model.trim()
          ? activeCustom.model.trim()
          : modelId || 'deepseek/deepseek-chat';
      resolvedConfig = {
        ...activeCustom,
        model: liveModel,
        maxTokens: effectiveMaxTokens,
      };
    } else {
      resolvedConfig = {
        id: 'existing',
        name: 'Built-in AI',
        url: '',
        model: modelId || 'deepseek/deepseek-chat',
        keyStrategy: 'failover',
        keys: [],
        capabilities: { text: true, tools: true, web: true, wikipedia: true, memory: true },
        maxTokens: effectiveMaxTokens,
      };
    }
  } else {
    const matched = state.providers.find((p) => p.id === providerId);

    if (!matched) {
      if (activeCustom) {
        liveModel =
          activeCustom.model && activeCustom.model.trim()
            ? activeCustom.model.trim()
            : modelId || 'deepseek/deepseek-chat';
        resolvedConfig = {
          ...activeCustom,
          model: liveModel,
          maxTokens: effectiveMaxTokens,
        };
      } else {
        return {
          provider: null,
          model: modelId || '',
          error: `Configured provider "${providerId}" not found in AI Providers settings.`,
        };
      }
    } else {
      // When a custom provider is matched, prioritize the provider's live configured model ID
      liveModel =
        matched.model && matched.model.trim()
          ? matched.model.trim()
          : modelId || 'deepseek/deepseek-chat';

      resolvedConfig = {
        ...matched,
        model: liveModel,
        maxTokens: effectiveMaxTokens,
      };
    }
  }

  // Apply explicit provider-aware reasoning control based on agent role and model support
  const { config: reasoningEnhancedConfig, spec: reasoningSpec, params: reasoningParams, desiredLevel } =
    applyReasoningConfig(resolvedConfig, agentConfig);

  if (reasoningSpec && reasoningParams) {
    console.log(
      `[JARVIS Reasoning Control] Agent "${agentConfig.name}" (${agentConfig.id}) -> Provider: "${reasoningEnhancedConfig.name}" (${reasoningEnhancedConfig.id}) | Model: "${liveModel}" | Level: "${desiredLevel}" | Reasoning Params:`,
      reasoningParams,
    );
  } else {
    console.log(
      `[JARVIS Reasoning Control] Agent "${agentConfig.name}" (${agentConfig.id}) -> Provider: "${reasoningEnhancedConfig.name}" (${reasoningEnhancedConfig.id}) | Model: "${liveModel}" | No reasoning config applied (unsupported or not in config map)`,
    );
  }

  console.log(
    `[JARVIS resolveProviderConfig] Agent "${agentConfig.name}" -> Provider "${reasoningEnhancedConfig.name}" (${reasoningEnhancedConfig.id}) | model: "${liveModel}" | keys configured: ${reasoningEnhancedConfig.keys?.length || 0}`,
  );

  return {
    provider: reasoningEnhancedConfig,
    model: liveModel,
    reasoningParams,
  };
}

function safeJsonParse<T>(text: string, fallback: T): T {
  if (!text || typeof text !== 'string') return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    // Pass A: Strip markdown codeblock fences
    let candidate = text.trim();
    const fenceMatch = candidate.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (fenceMatch && fenceMatch[1]) {
      candidate = fenceMatch[1].trim();
    }

    // Pass B: Extract outer JSON boundary (curly braces or square brackets)
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    const firstBracket = candidate.indexOf('[');
    const lastBracket = candidate.lastIndexOf(']');

    let toParse = candidate;
    if (firstBrace >= 0 && lastBrace > firstBrace && (firstBracket < 0 || firstBrace < firstBracket)) {
      toParse = candidate.slice(firstBrace, lastBrace + 1);
    } else if (firstBracket >= 0 && lastBracket > firstBracket) {
      toParse = candidate.slice(firstBracket, lastBracket + 1);
    }

    // Pass C: Strip comments, trailing commas and normalize smart quotes
    const sanitized = toParse
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
      .replace(/[\u2018\u2019]/g, "'");

    try {
      return JSON.parse(sanitized) as T;
    } catch {
      try {
        return JSON.parse(toParse) as T;
      } catch {
        return fallback;
      }
    }
  }
}

export interface ResearcherCandidate {
  title?: string;
  fact: string;
  sourceIndex?: number;
  domain?: string;
  url?: string;
  eventDate?: string | null;
  publishedAt?: string | null;
  updatedAt?: string | null;
  location?: string | null;
  category?: string | null;
  confirmedBy?: string[];
}

export interface FactCheckVerifiedItem {
  claim: string;
  dateStatus: 'today' | 'published today' | 'updated today' | 'yesterday' | 'older' | 'unknown';
  eventDate?: string | null;
  publishedAt?: string | null;
  updatedAt?: string | null;
  domain?: string;
  url?: string;
  confirmedBy?: string[];
  notes?: string;
}

export interface ResearcherParsedOutput {
  facts: string[];
  candidates?: ResearcherCandidate[];
  sources: Array<{ title: string; url: string; domain?: string; publishedAt?: string | null }>;
  notes?: string;
}

export interface RawSearchResultCandidate {
  title: string;
  url: string;
  domain?: string;
  description: string;
  date?: string;
  publishedAt?: string;
  updatedAt?: string;
  location?: string;
  category?: string;
  type: 'wikipedia' | 'wikidata' | 'web' | 'news';
}

/**
 * Validates and classifies date status based on actual source dates (never assuming current time is event time)
 */
export function classifyDateStatus(
  eventDate?: string | null,
  publishedAt?: string | null,
  updatedAt?: string | null,
): 'today' | 'published today' | 'updated today' | 'yesterday' | 'older' | 'unknown' {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayStr = yesterday.toISOString().slice(0, 10);

  const getDayStr = (dStr?: string | null): string | null => {
    if (!dStr) return null;
    try {
      const parsed = new Date(dStr);
      if (!isNaN(parsed.getTime())) {
        return parsed.toISOString().slice(0, 10);
      }
      const m = String(dStr).match(/\b\d{4}-\d{2}-\d{2}\b/);
      return m ? m[0] : null;
    } catch {
      return null;
    }
  };

  const eventDay = getDayStr(eventDate);
  const pubDay = getDayStr(publishedAt);
  const updDay = getDayStr(updatedAt);

  if (eventDay) {
    if (eventDay === todayStr) return 'today';
    if (eventDay === yesterdayStr) return 'yesterday';
    return 'older';
  }

  if (pubDay) {
    if (pubDay === todayStr) return 'published today';
    if (pubDay === yesterdayStr) return 'yesterday';
    return 'older';
  }

  if (updDay) {
    if (updDay === todayStr) return 'updated today';
    if (updDay === yesterdayStr) return 'yesterday';
    return 'older';
  }

  return 'unknown';
}

/**
 * Deduplicates news candidates covering the same underlying event, merging sources and confirmed outlets
 */
export function deduplicateNewsCandidates(
  candidates: ResearcherCandidate[],
  allSources: AISource[] = [],
): ResearcherCandidate[] {
  if (!candidates || candidates.length === 0) return [];

  const merged: ResearcherCandidate[] = [];

  const GENERIC_NEWS_STOPWORDS = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
    'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'about',
    'and', 'or', 'not', 'but', 'so', 'yet', 'as', 'if', 'then', 'this',
    'that', 'it', 'its', 'they', 'them', 'their', 'what', 'which', 'who',
    'news', 'world', 'today', 'breaking', 'latest', 'report', 'reports',
    'reported', 'reporting', 'update', 'updates', 'updated', 'live',
    'announces', 'announced', 'announcement', 'statement', 'says', 'said',
    'according', 'sources', 'source', 'official', 'officials', 'government',
    'minister', 'president', 'country', 'state', 'states', 'international',
    'reuters', 'apnews', 'bbc', 'cnn', 'bloomberg', 'times', 'post', 'daily',
    'august', 'september', 'october', 'november', 'december', 'january',
    'february', 'march', 'april', 'may', 'june', 'july', 'monday', 'tuesday',
    'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'year', 'month',
    'week', 'day', 'time', 'first', 'new', 'after', 'over', 'more',
  ]);

  for (const cand of candidates) {
    if (!cand || (!cand.fact && !cand.title)) continue;

    const normText = `${cand.title || ''} ${cand.fact || ''}`
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const candTokens = normText
      .split(' ')
      .filter((w) => w.length > 2 && !GENERIC_NEWS_STOPWORDS.has(w));

    let matchIdx = -1;
    for (let i = 0; i < merged.length; i++) {
      const existing = merged[i];

      // If both candidates have distinct locations/countries (e.g. Norway vs Germany), NEVER merge them
      if (
        cand.location &&
        existing.location &&
        cand.location.trim().toLowerCase() !== existing.location.trim().toLowerCase()
      ) {
        continue;
      }

      const existingNorm = `${existing.title || ''} ${existing.fact || ''}`
        .toLowerCase()
        .replace(/[^\w\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const existingTokens = existingNorm
        .split(' ')
        .filter((w) => w.length > 2 && !GENERIC_NEWS_STOPWORDS.has(w));

      if (candTokens.length >= 4 && existingTokens.length >= 4) {
        const overlap = candTokens.filter((t) => existingTokens.includes(t)).length;
        const totalUniqueTokens = new Set([...candTokens, ...existingTokens]).size;
        const jaccard = overlap / (totalUniqueTokens || 1);

        // Require at least 55% Jaccard overlap on specific content words AND at least 4 shared meaningful words
        if (jaccard >= 0.55 && overlap >= 4) {
          matchIdx = i;
          break;
        }
      }
    }

    if (matchIdx !== -1) {
      const existing = merged[matchIdx];
      const newConfirmed = new Set(existing.confirmedBy || []);
      if (cand.domain) newConfirmed.add(cand.domain);
      if (Array.isArray(cand.confirmedBy)) {
        cand.confirmedBy.forEach((c) => newConfirmed.add(c));
      }
      existing.confirmedBy = Array.from(newConfirmed);

      if ((cand.fact && cand.fact.length > (existing.fact || '').length && !existing.title) || (!existing.title && cand.title)) {
        if (cand.title) existing.title = cand.title;
      }
      if (!existing.eventDate && cand.eventDate) existing.eventDate = cand.eventDate;
      if (!existing.publishedAt && cand.publishedAt) existing.publishedAt = cand.publishedAt;
      if (!existing.location && cand.location) existing.location = cand.location;
      if (!existing.category && cand.category) existing.category = cand.category;
    } else {
      const confirmed = new Set(cand.confirmedBy || []);
      if (cand.domain) confirmed.add(cand.domain);

      let exactUrl = cand.url;
      if (!exactUrl && cand.sourceIndex && allSources[cand.sourceIndex - 1]?.url) {
        exactUrl = allSources[cand.sourceIndex - 1].url;
      } else if (!exactUrl && cand.domain) {
        const matchSrc = allSources.find((s) => s.domain === cand.domain || (s.url && s.url.includes(cand.domain!)));
        if (matchSrc) exactUrl = matchSrc.url;
      }

      merged.push({
        ...cand,
        url: exactUrl,
        confirmedBy: Array.from(confirmed),
      });
    }
  }

  return merged;
}

/**
 * Extracts essential topic terms and phrases from a user query / task.
 * Strips generic question words, command prefixes, and common stop words.
 */
export function isSearchOverrideQuery(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return /^\/search(?:\s+|$)/i.test(text.trim());
}

export function stripSearchOverridePrefix(text: string): string {
  if (!text || typeof text !== 'string') return text;
  return text.trim().replace(/^\/search\s*/i, '').trim();
}

export function isWebFetchQuery(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return /^\/web(?:\s+|$)/i.test(text.trim());
}

export function extractWebFetchUrl(text: string): string {
  if (!text || typeof text !== 'string') return '';
  let url = text.trim().replace(/^\/web\s*/i, '').trim();
  url = url.replace(/^["'`<]+|[>"'`]+$/g, '').trim();
  if (url && !/^https?:\/\//i.test(url)) {
    url = `https://${url}`;
  }
  return url;
}

export function stripWebFetchPrefix(text: string): string {
  if (!text || typeof text !== 'string') return text;
  return text.trim().replace(/^\/web\s*/i, '').trim().replace(/^["'`<]+|[>"'`]+$/g, '').trim();
}

export function isCodeSlashCommand(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return /^\/code(?:\s+|$)/i.test(text.trim());
}

export function stripCodePrefix(text: string): string {
  if (!text || typeof text !== 'string') return text;
  return text.trim().replace(/^\/code\s*/i, '').trim().replace(/^["'`<]+|[>"'`]+$/g, '').trim();
}

export function isCodeOnlineCommand(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return /^\/codeonline(?:\s+|$)/i.test(text.trim());
}

export function stripCodeOnlinePrefix(text: string): string {
  if (!text || typeof text !== 'string') return text;
  return text.trim().replace(/^\/codeonline\s*/i, '').trim().replace(/^["'`<]+|[>"'`]+$/g, '').trim();
}

export function isImageSlashCommand(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return /^\/(?:image|images)(?:\s+|$)/i.test(text.trim());
}

export function stripImagePrefix(text: string): string {
  if (!text || typeof text !== 'string') return text;
  return text.trim().replace(/^\/(?:image|images)\s*/i, '').trim().replace(/^["'`<]+|[>"'`]+$/g, '').trim();
}

export function isImageAiSlashCommand(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return /^\/(?:imageai|imagesai|image_ai|images_ai)(?:\s+|$)/i.test(text.trim());
}

export function stripImageAiPrefix(text: string): string {
  if (!text || typeof text !== 'string') return text;
  return text.trim().replace(/^\/(?:imageai|imagesai|image_ai|images_ai)\s*/i, '').trim().replace(/^["'`<]+|[>"'`]+$/g, '').trim();
}

export function isPromptImageSlashCommand(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return /^\/(?:promptimage|promptimages|prompt_image|prompt_images|promptimg)(?:\s+|$)/i.test(text.trim());
}

export function stripPromptImagePrefix(text: string): string {
  if (!text || typeof text !== 'string') return text;
  return text.trim().replace(/^\/(?:promptimage|promptimages|prompt_image|prompt_images|promptimg)\s*/i, '').trim().replace(/^["'`<]+|[>"'`]+$/g, '').trim();
}

export function isNewAgentSlashCommand(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return /^\/(?:newagent|new_agent)(?:\s+|$)/i.test(text.trim());
}

export function stripNewAgentPrefix(text: string): string {
  if (!text || typeof text !== 'string') return text;
  return text.trim().replace(/^\/(?:newagent|new_agent)\s*/i, '').trim().replace(/^["'`<]+|[>"'`]+$/g, '').trim();
}

export function generateFallbackPromptVariations(roughIdea: string): string[] {
  const idea = (roughIdea || '').trim() || 'futuristic cosmic concept';
  return [
    `Hyperrealistic cinematic 8k photo of ${idea}, dramatic volumetric god rays, detailed natural lighting, rich photorealistic textures, masterwork photography, shot on 35mm lens.`,
    `Vibrant digital concept art of ${idea}, dynamic composition, intricate fine details, glowing ethereal ambient atmosphere, trending on ArtStation.`,
    `Moody cyberpunk dark aesthetic depiction of ${idea}, vivid neon rim lighting, reflections on wet asphalt, octane render, ultra-detailed.`,
    `Minimalist elegant vector illustration of ${idea}, clean geometric lines, pastel color palette, sleek modern graphic design aesthetic.`,
    `Surrealist ethereal fantasy painting of ${idea}, swirling mystical stardust, celestial cosmic lighting, soft dreamlike bokeh, studio quality.`
  ];
}

export function extractPromptImageVariations(text: string, fallbackIdea: string): string[] {
  if (!text || typeof text !== 'string') return generateFallbackPromptVariations(fallbackIdea);

  const lines = text.split(/\r?\n/);
  const results: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // Match numbered list like "1. ...", "1) ...", "1: ...", "- ...", "* ..."
    const numMatch = line.match(/^(?:(?:\d+[.):]|#{1,2}\s*\d+[.):]?|[-*])\s*)(.*)$/);
    if (numMatch && numMatch[1]) {
      let content = numMatch[1].trim();
      // Remove enclosing quotes
      content = content.replace(/^["'`]|["'`]$/g, '').trim();
      if (content.length > 10) {
        results.push(content);
      }
    }
  }

  // If line matching gave at least 3 variations, take up to 5
  if (results.length >= 3) {
    return results.slice(0, 5);
  }

  // Fallback: try paragraph split
  const paragraphs = text
    .split(/\n\n+/)
    .map((p) => p.replace(/^(?:(?:\d+[.):]|[-*])\s*)/, '').trim().replace(/^["'`]|["'`]$/g, ''))
    .filter((p) => p.length > 15 && !p.toLowerCase().startsWith('here are') && !p.toLowerCase().startsWith('the user gave') && !p.toLowerCase().startsWith('###'));

  if (paragraphs.length >= 3) {
    return paragraphs.slice(0, 5);
  }

  // Otherwise return generated fallback variations
  return generateFallbackPromptVariations(fallbackIdea);
}

export function isCustomApiCommand(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return /^\/customapi(?:\s+|$)/i.test(text.trim());
}

export function extractAnyUrlFromQuery(text: string): string | null {
  if (!text || typeof text !== 'string') return null;
  const match = text.match(/https?:\/\/[^\s"'`<>()]+/i);
  if (match) {
    return match[0].replace(/[.,;:!?)]+$/, '');
  }
  return null;
}

export function extractJsonFromDynamicPlannerResponse(rawText: string): {
  task?: string;
  plan?: string[];
  specialists?: JarvisDynamicSpecialist[];
} | null {
  if (!rawText || !rawText.trim()) return null;

  // 1. Clean markdown code blocks
  const text = rawText.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();

  // 2. Try direct parse first
  try {
    const direct = JSON.parse(text);
    if (direct && typeof direct === 'object') {
      return direct;
    }
  } catch {
    // Continue
  }

  // 3. Find outermost { ... }
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const jsonCandidate = text.slice(firstBrace, lastBrace + 1);
    try {
      const parsed = JSON.parse(jsonCandidate);
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    } catch {
      // Continue
    }
  }

  // 4. Auto-repair unclosed quotes and brackets
  if (firstBrace !== -1) {
    const partial = text.slice(firstBrace);
    const openCurly = (partial.match(/\{/g) || []).length;
    const closeCurly = (partial.match(/\}/g) || []).length;
    const openSquare = (partial.match(/\[/g) || []).length;
    const closeSquare = (partial.match(/\]/g) || []).length;

    let repaired = partial;
    const quoteCount = (repaired.match(/(?<!\\)"/g) || []).length;
    if (quoteCount % 2 !== 0) {
      repaired += '"';
    }
    for (let i = 0; i < openSquare - closeSquare; i++) {
      repaired += ']';
    }
    for (let i = 0; i < openCurly - closeCurly; i++) {
      repaired += '}';
    }

    try {
      const parsed = JSON.parse(repaired);
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    } catch {
      // ignore
    }
  }

  return null;
}

export function generateFallbackSpecialists(
  query: string,
  targetUrl?: string | null,
): JarvisDynamicSpecialist[] {
  const cleanQ = query.replace(/[?.,!]+$/, '').trim();
  const hasUrl = Boolean(targetUrl);
  const now = new Date();
  const currentMonthYear = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); // e.g. "September 2026"
  const isUpdateQuery = /\b(update|updates|patch|changelog|version|season|release|releases|new features|latest)\b/i.test(cleanQ);

  if (isUpdateQuery) {
    return [
      {
        id: 'specialist_1',
        name: 'Patch & Version Changes Specialist',
        role: 'Official changelog, core mechanics, new features, and technical updates',
        systemPrompt: `You are the Patch & Version Changes Specialist. Analyze official release notes, system mechanics changes, and technical updates with deep domain rigor. Provide evidence-based technical explanations without superficial summaries.
DATE VERIFICATION MANDATE: Every factual claim gathered from search or news tools must include the source's actual publish date when available (e.g. "(Published: YYYY-MM-DD)"). If no clear date is found, explicitly mark that claim as "undated/unverified" rather than presenting it as current fact.`,
        assignedTools: hasUrl ? ['webFetch', 'search'] : ['search', 'news'],
        searchQuery: `${cleanQ} official patch notes changelog ${currentMonthYear}`,
        newsQuery: `${cleanQ} patch notes ${currentMonthYear}`,
        targetUrl: targetUrl || undefined,
        icon: '🔧',
        accentColor: '#38bdf8',
      },
      {
        id: 'specialist_2',
        name: 'Meta & Balance Impact Analyst',
        role: 'Competitive tier lists, balance buffs/nerfs, empirical performance metrics, and strategy shift',
        systemPrompt: `You are the Meta & Balance Impact Analyst. Your objective is to evaluate balance changes, buffs and nerfs, competitive meta shifts, benchmark metrics, and community feedback.
DATE VERIFICATION MANDATE: Every factual claim gathered from search or news tools must include the source's actual publish date when available (e.g. "(Published: YYYY-MM-DD)"). If no clear date is found, explicitly mark that claim as "undated/unverified" rather than presenting it as current fact.`,
        assignedTools: ['search'],
        searchQuery: `${cleanQ} balance changes buffs nerfs meta ${currentMonthYear}`,
        icon: '📊',
        accentColor: '#c084fc',
      },
      {
        id: 'specialist_3',
        name: 'Live Events & Seasonal Content Specialist',
        role: 'Active live events, seasonal content, collaborations, battle passes, and limited-time promotions',
        systemPrompt: `You are the Live Events & Seasonal Content Specialist. Your objective is to investigate current and upcoming live events, seasonal content, collaborations, limited-time modes, rewards, and promotions.
DATE VERIFICATION MANDATE: Every factual claim gathered from search or news tools must include the source's actual publish date when available (e.g. "(Published: YYYY-MM-DD)"). If no clear date is found, explicitly mark that claim as "undated/unverified" rather than presenting it as current fact.`,
        assignedTools: ['search', 'news'],
        searchQuery: `${cleanQ} live events collaborations season rewards ${currentMonthYear}`,
        newsQuery: `${cleanQ} events update ${currentMonthYear}`,
        icon: '🎉',
        accentColor: '#34d399',
      },
    ];
  }

  return [
    {
      id: 'specialist_1',
      name: 'Technical & Architecture Specialist',
      role: 'Core domain mechanisms, systems architecture, and foundational principles',
      systemPrompt: `You are the Technical & Architecture Specialist. Your objective is to dissect the user inquiry with deep domain rigor, analyzing underlying architecture, mechanics, specifications, and foundational concepts. Provide evidence-based technical explanations without superficial summaries.
DATE VERIFICATION MANDATE: Every factual claim gathered from search or news tools must include the source's actual publish date when available (e.g. "(Published: YYYY-MM-DD)"). If no clear date is found, explicitly mark that claim as "undated/unverified" rather than presenting it as current fact.`,
      assignedTools: hasUrl ? ['webFetch', 'search'] : ['search', 'wikipedia'],
      searchQuery: `${cleanQ} ${currentMonthYear}`,
      wikipediaQuery: cleanQ,
      targetUrl: targetUrl || undefined,
      icon: '🔬',
      accentColor: '#38bdf8',
    },
    {
      id: 'specialist_2',
      name: 'Empirical & Comparative Analyst',
      role: 'Cross-examination of evidence, benchmark metrics, and market/historical context',
      systemPrompt: `You are the Empirical & Comparative Analyst. Your objective is to gather live data, evaluate trade-offs, identify empirical evidence or counter-arguments, and present comparative breakdowns with precise data points.
DATE VERIFICATION MANDATE: Every factual claim gathered from search or news tools must include the source's actual publish date when available (e.g. "(Published: YYYY-MM-DD)"). If no clear date is found, explicitly mark that claim as "undated/unverified" rather than presenting it as current fact.`,
      assignedTools: ['search', 'news'],
      searchQuery: `${cleanQ} analysis comparison ${currentMonthYear}`,
      newsQuery: `${cleanQ} ${currentMonthYear}`,
      icon: '📊',
      accentColor: '#c084fc',
    },
    {
      id: 'specialist_3',
      name: 'Practical Implementation & Strategy Specialist',
      role: 'Actionable execution pathways, modern best practices, and strategic synthesis',
      systemPrompt: `You are the Practical Implementation & Strategy Specialist. Your objective is to formulate actionable takeaways, real-world execution considerations, best practices, and practical implications derived from findings.
DATE VERIFICATION MANDATE: Every factual claim gathered from search or news tools must include the source's actual publish date when available (e.g. "(Published: YYYY-MM-DD)"). If no clear date is found, explicitly mark that claim as "undated/unverified" rather than presenting it as current fact.`,
      assignedTools: ['search'],
      searchQuery: `${cleanQ} guide best practices ${currentMonthYear}`,
      icon: '💡',
      accentColor: '#34d399',
    },
  ];
}

export function parseCustomApiCommand(text: string): { apiName: string; customQuery: string } | null {
  if (!text || typeof text !== 'string') return null;
  const match = text.trim().match(/^\/customapi\s+([^\s]+)(?:\s+(.*))?$/i);
  if (!match) return null;
  return {
    apiName: match[1].trim(),
    customQuery: (match[2] || '').trim(),
  };
}

export function stripCustomApiPrefix(text: string): string {
  if (!text || typeof text !== 'string') return text;
  const parsed = parseCustomApiCommand(text);
  if (!parsed) return text.trim().replace(/^\/customapi\s*/i, '').trim();
  return parsed.customQuery ? `${parsed.apiName} ${parsed.customQuery}` : parsed.apiName;
}

export function isCodingQuery(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  if (isWebFetchQuery(text) || isSearchOverrideQuery(text) || isCodeSlashCommand(text) || isCodeOnlineCommand(text) || isCustomApiCommand(text) || isPromptImageSlashCommand(text)) return false;

  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();

  // 1. Markdown code block check
  if (/```(?:[a-z0-9_-]+)?\s*[\r\n][\s\S]*?```/i.test(trimmed)) {
    return true;
  }

  // 2. Explicit code creation / programming keywords
  if (
    /\b(?:write|create|implement|build|generate|develop|code|script|program)\s+(?:a\s+|an\s+|some\s+)?(?:clean\s+|simple\s+|fast\s+|production\s+|unit\s+)?(?:code|script|function|algorithm|class|method|component|hook|endpoint|api|query|regex|solution|module|decorator|parser|generator|middleware)\b/i.test(
      lower,
    )
  ) {
    return true;
  }

  // 3. Programming language or framework + coding terms
  const languagesOrFrameworks =
    'python|javascript|typescript|react|vue|angular|svelte|next\\.?js|node\\.?js|express|html|css|c\\+\\+|c#|java|golang|go lang|rust|php|ruby|swift|kotlin|sql|postgresql|mysql|sqlite|mongodb|bash|shell|powershell|regex|regular expression|dockerfile|yaml|json|graphql';

  const codeNouns =
    'code|script|function|program|algorithm|class|method|component|hook|endpoint|query|api|regex|snippet|syntax|module|decorator|test case|unit test|solution';

  const langRegex = new RegExp(
    `\\b(?:${languagesOrFrameworks})\\b.*\\b(?:${codeNouns})\\b`,
    'i',
  );
  const nounThenLangRegex = new RegExp(
    `\\b(?:${codeNouns})\\b.*\\b(?:in|with|using|for)\\b.*\\b(?:${languagesOrFrameworks})\\b`,
    'i',
  );

  if (langRegex.test(lower) || nounThenLangRegex.test(lower)) {
    return true;
  }

  // 4. Debugging / bug fixing / refactoring
  if (
    /\b(?:fix|debug|troubleshoot|refactor|optimize)\s+(?:this|the|my)?\s*(?:bug|error|issue|code|script|function|exception|syntax|typeerror|referenceerror)\b/i.test(
      lower,
    ) ||
    /\bwhy is this code (?:failing|crashing|broken|not working|throwing)\b/i.test(lower)
  ) {
    return true;
  }

  // 5. Code syntax heuristics
  if (
    /\b(?:def\s+[a-z_][a-z0-9_]*\s*\(|function\s+[a-z_][a-z0-9_]*\s*\(|const\s+[a-z_][a-z0-9_]*\s*=|let\s+[a-z_][a-z0-9_]*\s*=|class\s+[a-z_][a-z0-9_]*\s*(?:extends|\{|:)|import\s+.*?from\s+['"]|export\s+(?:default\s+)?(?:function|class|const)|SELECT\s+.*?\s+FROM\s+[a-z0-9_]+|public\s+static\s+void\s+main)\b/i.test(
      trimmed,
    )
  ) {
    return true;
  }

  // 6. Common LeetCode / algorithmic problems
  if (
    /\b(?:leetcode|two sum|binary search|quicksort|mergesort|depth first search|breadth first search|dfs|bfs|dynamic programming|linked list|binary tree|trie)\b/i.test(
      lower,
    ) &&
    /\b(?:solve|solution|implement|code|in python|in javascript|in c\+\+|in java|in rust)\b/i.test(
      lower,
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Detects whether a query has "PRODUCT/MODEL LINEUP" intent:
 * Queries asking what current models/versions/products exist for a subject
 * (e.g. "latest Claude models", "current Claude model lineup", "what models does Claude have now", "current iPhone lineup").
 * These queries seek official model/product listings and specs, NOT general news, controversies, or lawsuits.
 */
export function isProductLineupInquiry(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const lower = text.toLowerCase().trim();

  // If query explicitly asks for news, scandals, lawsuits, controversies, or breaking happenings, it is RECENT NEWS intent
  if (/\b(news|headlines|breaking|lawsuit|lawsuits|controversy|controversies|scandal|investigation|crime|arrest|accident)\b/i.test(lower)) {
    return false;
  }

  // Check for product / model lineup nouns
  const hasLineupNoun = /\b(models?|lineup|line-up|line\s+up|variants?|editions?|family|tiers?|versions?|portfolio|catalog|catalogue|offerings?)\b/i.test(lower);

  // Check for catalog / inquiry intent patterns
  const hasLineupIntent =
    /\b(latest|current|newest|all|available|existing|what|which|list|overview|compare|tell|show|explain|now|hierarchy|specs?)\b/i.test(lower) ||
    /what\s+(?:are\s+the\s+)?(?:latest\s+|current\s+|newest\s+)?(?:models?|versions?|lineup)/i.test(lower) ||
    /what\s+models?\s+does\s+/i.test(lower) ||
    /models?\s+(?:available|now|currently|list|overview)/i.test(lower);

  return hasLineupNoun && hasLineupIntent;
}

/**
 * Detects whether a query is asking for "latest updates" or general entity/topic updates
 * (e.g. "what is latest update from x", "what is letest update from x", "what are the latest updates on OpenAI", "latest update on React", "any updates from Apple", "what's the update with Google").
 * These queries seek general web research/status updates (needsResearch: true), NOT the news headlines API (needsNews: false).
 */
export function isLatestUpdatesInquiry(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const lower = text.toLowerCase().trim();

  // Exclude if explicitly asking for news/breaking/headlines
  if (/\b(breaking\s+news|top\s+headlines?|world\s+news)\b/i.test(lower)) {
    return false;
  }

  // Check for update keywords including common typos like "letest"
  const hasUpdateKeyword = /\b(updates?|updation)\b/i.test(lower);
  if (!hasUpdateKeyword) return false;

  // Match patterns like:
  // - "latest/letest/recent/current/new/newest update(s)"
  if (/\b(latest|letest|recent|current|new|newest)\s+updates?\b/i.test(lower)) {
    return true;
  }

  // - "update(s) from/on/about/for/of/regarding/in/with <something>"
  if (/\bupdates?\s+(from|on|about|for|of|regarding|in|with)\b/i.test(lower)) {
    return true;
  }

  // - "what is / what are / what's / any / give me ... update(s)"
  if (/\b(what\s+is|what\s+are|what's|whats|any|give\s+me|tell\s+me\s+about)\s+(the\s+)?(latest\s+|letest\s+|recent\s+|new\s+)?updates?\b/i.test(lower)) {
    return true;
  }

  // - Generic update query without explicit news words
  if (!/\b(news|headlines)\b/i.test(lower)) {
    return true;
  }

  return false;
}

export function extractTopicKeywords(query: string, task?: string): {
  coreTerms: string[];
  keyPhrases: string[];
  cleanedSearchQuery: string;
} {
  const combined = `${query} ${task || ''}`;

  // 1. Identify specific numbers, percentages, acronyms, or quoted phrases
  const keyPhrases: string[] = [];
  const percentMatches = combined.match(/\b\d+%\b/g);
  if (percentMatches) {
    percentMatches.forEach((m) => {
      const lower = m.toLowerCase();
      if (!keyPhrases.includes(lower)) keyPhrases.push(lower);
    });
  }
  const percentWordMatches = combined.match(/\b\d+\s+(?:percent|pct)\b/gi);
  if (percentWordMatches) {
    percentWordMatches.forEach((m) => {
      const lower = m.toLowerCase();
      if (!keyPhrases.includes(lower)) keyPhrases.push(lower);
    });
  }

  // 2. Remove command & question prefix filler
  const cleanedSearchQuery = query
    .replace(/^\/search\s+/i, '')
    .replace(
      /^(?:fact-?check|investigate|debunk|verify|research|analyze|tell me about|explain|what is|how does|why is|why does|who was|who is|compare|comar|comparing|comparison between|diff between|difference between)\s+/i,
      '',
    )
    .trim();

  // 3. Stop words list
  const STOP_WORDS = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
    'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'about',
    'into', 'through', 'during', 'before', 'after', 'above', 'below',
    'and', 'or', 'not', 'but', 'nor', 'so', 'yet', 'as', 'if', 'then',
    'this', 'that', 'these', 'those', 'it', 'its',
    'i', 'me', 'my', 'myself', 'mine',
    'you', 'your', 'yours', 'yourself',
    'we', 'us', 'our', 'ours', 'ourselves',
    'he', 'him', 'his', 'himself',
    'she', 'her', 'hers', 'herself',
    'they', 'them', 'their', 'theirs', 'themselves',
    'what', 'which', 'who', 'whom', 'whose', 'when', 'where', 'why', 'how',
    'can', 'could', 'should', 'would', 'will', 'shall', 'may', 'might', 'must',
    'do', 'does', 'did', 'have', 'has', 'had', 'having',
    'fact', 'check', 'factcheck', 'fact-check', 'debunk', 'verify',
    'please', 'tell', 'explain', 'show', 'give', 'overview', 'summary',
  ]);

  const rawTokens = combined
    .toLowerCase()
    .replace(/[^\w\s%]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const coreTerms: string[] = [];
  rawTokens.forEach((t) => {
    if (t.length >= 2 && !STOP_WORDS.has(t) && !coreTerms.includes(t)) {
      coreTerms.push(t);
    }
  });

  if (/\bmyths?\b/i.test(combined) && !coreTerms.includes('myth')) {
    coreTerms.push('myth');
  }

  return { coreTerms, keyPhrases, cleanedSearchQuery: cleanedSearchQuery || query };
}

/**
 * Scores and filters search results to ensure only high-relevance, on-topic sources reach the Researcher agent.
 * Eliminates broad list pages with unrelated snippets, false matches, and duplicates.
 */
export function scoreAndFilterSearchResults(
  candidates: RawSearchResultCandidate[],
  query: string,
  task?: string,
): RawSearchResultCandidate[] {
  if (!candidates || candidates.length === 0) return [];

  const { coreTerms, keyPhrases } = extractTopicKeywords(query, task);
  const isLineupQuery = isProductLineupInquiry(query) || (task ? isProductLineupInquiry(task) : false);
  const normalizedSeenUrls = new Set<string>();

  const scoredList: Array<{ candidate: RawSearchResultCandidate; score: number }> = [];

  for (const c of candidates) {
    if (!c.url || !c.title) continue;

    // Normalize URL to prevent duplicates
    const normUrl = c.url
      .toLowerCase()
      .replace(/[?#].*$/, '')
      .replace(/\/+$/, '');

    if (normalizedSeenUrls.has(normUrl)) continue;
    normalizedSeenUrls.add(normUrl);

    const titleLower = c.title.toLowerCase();
    const snippetLower = (c.description || '').toLowerCase();
    const fullContent = `${titleLower} ${snippetLower}`;

    let score = 0;
    let snippetTermMatches = 0;
    let titleTermMatches = 0;

    // Check key phrases (e.g. "10%", "10 percent")
    for (const kp of keyPhrases) {
      if (titleLower.includes(kp)) score += 35;
      if (snippetLower.includes(kp)) {
        score += 30;
        snippetTermMatches += 2;
      }
    }

    // Check core terms
    for (const term of coreTerms) {
      if (titleLower.includes(term)) {
        score += 15;
        titleTermMatches++;
      }
      if (snippetLower.includes(term)) {
        score += 10;
        snippetTermMatches++;
      }
    }

    // Term coverage ratio
    if (coreTerms.length > 0) {
      const matchedCount = coreTerms.filter((t) => fullContent.includes(t)).length;
      const coverageRatio = matchedCount / coreTerms.length;
      score += Math.round(coverageRatio * 25);
    }

    // Source Prioritization for Authority, Freshness & Quality:
    // Tier 1: Official company/product announcement and news pages - HIGHEST PRIORITY
    const domainLower = (c.domain || '').toLowerCase();
    const urlLower = (c.url || '').toLowerCase();

    const isOfficialDomain =
      coreTerms.some((term) => term.length >= 3 && (domainLower.includes(term) || urlLower.includes(`/${term}`))) ||
      urlLower.includes('anthropic.com') ||
      urlLower.includes('claude.ai') ||
      urlLower.includes('openai.com') ||
      urlLower.includes('deepmind.google') ||
      urlLower.includes('ai.google') ||
      urlLower.includes('github.com') ||
      urlLower.includes('microsoft.com') ||
      urlLower.includes('meta.com') ||
      urlLower.includes('apple.com') ||
      urlLower.includes('google.com') ||
      urlLower.includes('aws.amazon.com') ||
      urlLower.includes('nvidia.com') ||
      urlLower.includes('mistral.ai') ||
      urlLower.includes('cohere.com');

    if (isOfficialDomain) {
      score += 70;
    }

    // Tier 2: Wikipedia, Wikidata & major reference encyclopedias/documentation
    if (domainLower.includes('wikipedia.org') || c.type === 'wikipedia' || domainLower.includes('wikidata.org') || c.type === 'wikidata' || domainLower.includes('britannica.com') || domainLower.startsWith('docs.') || domainLower.startsWith('developer.')) {
      score += 50;
    }

    // Tier 3: Established tier-1 tech and major global news outlets
    const isTier1TechAndGlobalNews =
      domainLower.includes('techcrunch.com') ||
      domainLower.includes('theverge.com') ||
      domainLower.includes('arstechnica.com') ||
      domainLower.includes('venturebeat.com') ||
      domainLower.includes('wired.com') ||
      domainLower.includes('zdnet.com') ||
      domainLower.includes('engadget.com') ||
      domainLower.includes('reuters.com') ||
      domainLower.includes('bloomberg.com') ||
      domainLower.includes('wsj.com') ||
      domainLower.includes('nytimes.com') ||
      domainLower.includes('bbc.com') ||
      domainLower.includes('bbc.co.uk') ||
      domainLower.includes('apnews.com') ||
      domainLower.includes('cnbc.com') ||
      domainLower.includes('theinformation.com') ||
      domainLower.includes('tomshardware.com') ||
      domainLower.includes('9to5google.com') ||
      domainLower.includes('9to5mac.com') ||
      domainLower.includes('technologyreview.com') ||
      domainLower.includes('nature.com') ||
      domainLower.includes('science.org');

    if (isTier1TechAndGlobalNews) {
      score += 40;
    }

    // Tier 4: Credible secondary news/tech press
    const isCredibleSecondaryPress =
      domainLower.includes('forbes.com') ||
      domainLower.includes('theguardian.com') ||
      domainLower.includes('ft.com') ||
      domainLower.includes('economist.com') ||
      domainLower.includes('time.com') ||
      domainLower.includes('axios.com') ||
      domainLower.includes('politico.com') ||
      domainLower.includes('cnet.com') ||
      domainLower.includes('digitaltrends.com') ||
      domainLower.includes('mashable.com') ||
      domainLower.includes('siliconangle.com') ||
      domainLower.includes('thenextweb.com') ||
      domainLower.includes('readwrite.com');

    if (isCredibleSecondaryPress) {
      score += 20;
    }

    // Secondary Factor: Modest recency bonus if source has an explicit recent date
    const dateStr = c.publishedAt || (c as { date?: string }).date || '';
    const currentYearStr = String(new Date().getFullYear());
    const prevYearStr = String(new Date().getFullYear() - 1);
    if (dateStr.includes(currentYearStr) || (c.type === 'news' && (dateStr.includes(prevYearStr) || !dateStr))) {
      score += 10;
    }

    // Penalty: Unverified user-generated blogging platforms (Medium, Substack, etc.)
    const isUserBlogPlatform =
      domainLower.includes('medium.com') ||
      domainLower.includes('substack.com') ||
      domainLower.includes('dev.to') ||
      domainLower.includes('hashnode.dev') ||
      domainLower.includes('blogger.com') ||
      domainLower.includes('blogspot.com') ||
      domainLower.includes('wordpress.com') ||
      domainLower.includes('tumblr.com') ||
      urlLower.includes('linkedin.com/pulse');

    if (isUserBlogPlatform) {
      score -= 40;
    }

    // Penalty: SEO content farms, AI aggregators, tool review spam, rumor blogs, generic explainer blogs
    const isSeoOrSpeculativeBlog =
      domainLower.includes('aitoolsreview') ||
      domainLower.includes('the-ai-corner') ||
      domainLower.includes('suprmind') ||
      domainLower.includes('topai') ||
      domainLower.includes('futurepedia') ||
      domainLower.includes('toolify') ||
      domainLower.includes('geeky-gadgets') ||
      domainLower.includes('gizchina') ||
      domainLower.includes('wccftech') ||
      domainLower.includes('bgr.com') ||
      domainLower.includes('zapier.com') ||
      domainLower.includes('grammarly.com') ||
      domainLower.includes('hubspot.com') ||
      domainLower.includes('simplilearn.com') ||
      domainLower.includes('geeksforgeeks.org') ||
      domainLower.includes('investopedia.com') ||
      domainLower.includes('tutorialspoint.com') ||
      domainLower.includes('quora.com') ||
      domainLower.includes('pinterest.com') ||
      domainLower.includes('scribd.com') ||
      urlLower.includes('/blog/') ||
      urlLower.includes('roadmap-leak') ||
      urlLower.includes('specs-leaked') ||
      urlLower.includes('free-download') ||
      urlLower.includes('tool-review') ||
      /what-is-|what-are-|guide-to-|explained/i.test(urlLower);

    if (isSeoOrSpeculativeBlog) {
      score -= 50;
    }

    // Penalize generic broad index / list pages if their snippet doesn't strongly hit the query terms
    const isBroadListPage = /^(?:list of|index of|outline of|glossary of|category:)/i.test(titleLower);
    if (isBroadListPage) {
      if (snippetTermMatches < 2) {
        // Snippet discusses elephants, etc. on a giant list page -> heavily penalize and discard
        score = -100;
      } else {
        // Demote list pages in favor of dedicated topic articles
        score -= 20;
      }
    }

    // Penalize completely unrelated snippet contents where snippet has 0 core topic matches
    if (snippetTermMatches === 0 && coreTerms.length >= 2) {
      score -= 30;
    }

    // Specific Scoring Adjustments for Product/Model Lineup Queries:
    if (isLineupQuery) {
      // Bonus: Official model overview, pricing, developer docs, or product lineup pages
      const isOfficialDocOrModelPage =
        urlLower.includes('/models') ||
        urlLower.includes('/pricing') ||
        urlLower.includes('/docs') ||
        urlLower.includes('/about') ||
        urlLower.includes('/overview') ||
        urlLower.includes('/specs') ||
        urlLower.includes('/product') ||
        urlLower.includes('wikipedia.org/wiki/claude') ||
        urlLower.includes('wikipedia.org/wiki/gpt') ||
        urlLower.includes('wikipedia.org/wiki/gemini') ||
        urlLower.includes('wikipedia.org/wiki/llama') ||
        urlLower.includes('wikipedia.org/wiki/iphone');

      if (isOfficialDocOrModelPage) {
        score += 35;
      }

      // Bonus: Explicit mentions of known product model tiers or versions
      const mentionsModelTiers = /\b(opus|sonnet|haiku|gpt-4|gpt-4o|o1|o3|gemini|flash|pro|ultra|deepseek|llama|mini|max|plus|tier|model family)\b/i.test(
        fullContent,
      );
      if (mentionsModelTiers) {
        score += 30;
      }

      // Penalty: Off-topic articles focusing on lawsuits, legal battles, stock prices, executive crimes with zero model specs
      const isOffTopicLawsuitOrDrama =
        /\b(lawsuit|copyright|sued|suing|legal battle|antitrust|investigation|indictment|arrested|shares fall|stock drops)\b/i.test(fullContent) &&
        !mentionsModelTiers;

      if (isOffTopicLawsuitOrDrama) {
        score -= 40;
      }
    }

    // Strict Relevance Threshold
    const hasKeyPhraseMatch = keyPhrases.length > 0 && keyPhrases.some((kp) => fullContent.includes(kp));
    const hasSufficientTermMatches = snippetTermMatches >= 1 || titleTermMatches >= 1;

    if (score >= 20 && (hasKeyPhraseMatch || hasSufficientTermMatches)) {
      scoredList.push({ candidate: c, score });
    }
  }

  // Sort descending by score
  scoredList.sort((a, b) => b.score - a.score);

  return scoredList.map((item) => item.candidate);
}

/**
 * Resiliently extracts facts and sources from any LLM output (JSON, malformed JSON, lists, or markdown)
 */
export function parseResearcherOutput(
  rawText: string,
  fallbackSources: AISource[] = [],
): ResearcherParsedOutput {
  const result: ResearcherParsedOutput = {
    facts: [],
    candidates: [],
    sources: [],
    notes: '',
  };

  if (!rawText || !rawText.trim()) {
    // If no output, use fallback facts from gathered sources if available
    if (fallbackSources.length > 0) {
      fallbackSources.forEach((s) => {
        if (s.description && s.description.trim().length > 15) {
          result.facts.push(`[${s.title}] ${s.description.trim()}`);
        }
      });
    }
    return result;
  }

  const text = rawText.trim();

  // Helper to extract clean string from fact item (handles strings, objects, numbers)
  const cleanFactItem = (item: unknown): string => {
    return formatCandidateBullet(item, { markdown: false }).replace(/^- /, '');
  };

  const rawCandidateList: ResearcherCandidate[] = [];

  // Helper to process candidate items (both objects and strings)
  const processCandidateItem = (item: unknown) => {
    if (!item) return;
    if (typeof item === 'object' && item !== null) {
      const obj = item as Record<string, unknown>;
      const factText = String(obj.fact || obj.claim || obj.description || obj.title || '').trim();
      if (!factText) return;

      const sourceIdx = typeof obj.sourceIndex === 'number' ? obj.sourceIndex : undefined;
      let domain = typeof obj.domain === 'string' ? obj.domain.trim() : undefined;
      let url = typeof obj.url === 'string' ? obj.url.trim() : undefined;
      const title = typeof obj.title === 'string' ? obj.title.trim() : undefined;
      const eventDate = typeof obj.eventDate === 'string' ? obj.eventDate.trim() : null;
      let publishedAt = typeof obj.publishedAt === 'string' ? obj.publishedAt.trim() : null;
      const updatedAt = typeof obj.updatedAt === 'string' ? obj.updatedAt.trim() : null;
      const location = typeof obj.location === 'string' ? obj.location.trim() : null;
      const category = typeof obj.category === 'string' ? obj.category.trim() : null;
      const confirmedBy = Array.isArray(obj.confirmedBy)
        ? (obj.confirmedBy as string[]).map((c) => String(c).trim()).filter(Boolean)
        : [];

      // If URL is missing or just a homepage, resolve against fallback sources
      if (sourceIdx && fallbackSources[sourceIdx - 1]) {
        const matched = fallbackSources[sourceIdx - 1];
        if (!url || !url.startsWith('http') || url.replace(/^https?:\/\//, '').split('/')[1]?.length === 0) {
          if (matched.url) url = matched.url;
        }
        if (!domain && matched.domain) domain = matched.domain;
        if (!publishedAt && matched.date) publishedAt = matched.date;
      } else if (domain) {
        const matched = fallbackSources.find((s) => s.domain === domain || (s.url && s.url.includes(domain!)));
        if (matched) {
          if (!url || !url.startsWith('http') || url.replace(/^https?:\/\//, '').split('/')[1]?.length === 0) {
            if (matched.url) url = matched.url;
          }
          if (!publishedAt && matched.date) publishedAt = matched.date;
        }
      }

      rawCandidateList.push({
        title,
        fact: factText,
        sourceIndex: sourceIdx,
        domain,
        url,
        eventDate,
        publishedAt,
        updatedAt,
        location,
        category,
        confirmedBy,
      });
    } else if (typeof item === 'string' && item.trim().length > 3) {
      rawCandidateList.push({
        fact: item.trim(),
      });
    }
  };

  // Helper to inspect parsed object
  const extractFromObject = (data: Record<string, unknown>) => {
    // Check candidates first
    const possibleCandidateKeys = ['candidates', 'news_candidates', 'newsCandidates', 'items', 'articles', 'stories'];
    for (const key of possibleCandidateKeys) {
      if (Array.isArray(data[key]) && (data[key] as unknown[]).length > 0) {
        (data[key] as unknown[]).forEach((item) => processCandidateItem(item));
        break;
      }
    }

    const possibleFactKeys = [
      'facts',
      'core_facts',
      'coreFacts',
      'key_facts',
      'keyFacts',
      'findings',
      'results',
      'points',
      'claims',
      'extracted_facts',
      'fact_list',
      'insights',
      'data',
      'verified_facts',
    ];

    if (rawCandidateList.length === 0) {
      for (const key of possibleFactKeys) {
        if (Array.isArray(data[key]) && (data[key] as unknown[]).length > 0) {
          (data[key] as unknown[]).forEach((item) => processCandidateItem(item));
          break;
        }
      }
    }

    // If facts is a string with newlines or bullets
    if (rawCandidateList.length === 0) {
      for (const key of possibleFactKeys) {
        if (typeof data[key] === 'string' && (data[key] as string).trim()) {
          const lines = (data[key] as string)
            .split(/\r?\n/)
            .map((l) => l.replace(/^[\s*•\-#\d.)\]:]+/, '').trim())
            .filter((l) => l.length > 8);
          if (lines.length > 0) {
            lines.forEach((l) => processCandidateItem(l));
            break;
          }
        }
      }
    }

    // Check nested objects (e.g. data.research.facts or data.researcher.facts)
    if (rawCandidateList.length === 0) {
      const nestedContainers = ['research', 'researcher', 'output', 'response', 'result'];
      for (const containerKey of nestedContainers) {
        if (typeof data[containerKey] === 'object' && data[containerKey] !== null) {
          extractFromObject(data[containerKey] as Record<string, unknown>);
          if (rawCandidateList.length > 0) break;
        }
      }
    }

    // Extract sources
    const possibleSourceKeys = ['sources', 'references', 'citations', 'links', 'source_list'];
    for (const key of possibleSourceKeys) {
      if (Array.isArray(data[key])) {
        for (const s of data[key] as unknown[]) {
          if (typeof s === 'object' && s !== null) {
            const sobj = s as Record<string, unknown>;
            const title = String(sobj.title || sobj.name || sobj.domain || 'Source').trim();
            let url = String(sobj.url || sobj.link || sobj.uri || '').trim();
            const domain = String(sobj.domain || '').trim();
            const publishedAt = typeof sobj.publishedAt === 'string' ? sobj.publishedAt.trim() : null;

            // Restore exact full URL from fallbackSources if LLM truncated it to root domain
            if (domain || title) {
              const matchedFallback = fallbackSources.find(
                (fs) => (domain && fs.domain === domain) || (fs.title && fs.title.toLowerCase().includes(title.toLowerCase())),
              );
              if (matchedFallback && matchedFallback.url) {
                if (!url || !url.startsWith('http') || url.replace(/^https?:\/\//, '').split('/')[1]?.length === 0) {
                  url = matchedFallback.url;
                }
              }
            }

            if (title || url) {
              result.sources.push({
                title: title || domain || url,
                url: url || (domain ? `https://${domain}` : ''),
                domain: domain || (url && url.startsWith('http') ? new URL(url).hostname.replace(/^www\./, '') : undefined),
                publishedAt,
              });
            }
          } else if (typeof s === 'string' && s.trim()) {
            const sText = s.trim();
            result.sources.push({
              title: sText,
              url: sText.startsWith('http') ? sText : '',
              domain: sText.startsWith('http') ? new URL(sText).hostname.replace(/^www\./, '') : undefined,
            });
          }
        }
        if (result.sources.length > 0) break;
      }
    }

    if (typeof data.notes === 'string') {
      result.notes = data.notes;
    }
  };

  // 1. Try structured JSON parsing
  const parsed = safeJsonParse<unknown>(text, null);
  if (parsed) {
    if (Array.isArray(parsed)) {
      parsed.forEach((item) => processCandidateItem(item));
    } else if (typeof parsed === 'object' && parsed !== null) {
      extractFromObject(parsed as Record<string, unknown>);
    }
  }

  // 2. Fallback text parsing if JSON returned 0 items (e.g. model output plain text with bullets)
  if (rawCandidateList.length === 0) {
    const lines = text.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      const bulletMatch = line.match(/^(?:(?:\d+[.)]|[*•–—-]|\s*-)\s+|fact\s*\d*\s*[:-]\s*)(.*)$/i);
      if (bulletMatch && bulletMatch[1]) {
        const candidate = bulletMatch[1].replace(/^["']|["']$/g, '').trim();
        if (
          candidate.length > 8 &&
          !/^(sources?|references?|notes?|summary|context|tasks?|guidance)\b/i.test(candidate)
        ) {
          processCandidateItem(candidate);
        }
      }
    }

    // If still empty and text is substantial, split into clean sentences
    if (rawCandidateList.length === 0 && text.length > 25) {
      const stripped = text
        .replace(/```[\s\S]*?```/g, '')
        .replace(/[{}[\]"]/g, '')
        .replace(/facts?:/gi, '')
        .replace(/sources?:[\s\S]*$/gi, '');
      const sentences = stripped
        .split(/(?<=[.!?])\s+/)
        .map((s) => cleanFactItem(s))
        .filter(
          (s) =>
            s.length > 15 &&
            !/^(here are|i have|in summary|based on|as an ai|below are)/i.test(s),
        );
      if (sentences.length > 0) {
        sentences.slice(0, 7).forEach((s) => processCandidateItem(s));
      }
    }
  }

  // 3. Fallback / Supplement: If LLM produced fewer than 4 candidates but we have richer gathered search sources, supplement from fallbackSources
  if (fallbackSources.length > 0 && rawCandidateList.length < Math.min(fallbackSources.length, 6)) {
    fallbackSources.forEach((s, idx) => {
      const alreadyPresent = rawCandidateList.some(
        (c) => (c.url && s.url && c.url === s.url) || (c.domain && s.domain && c.domain === s.domain && c.title && s.title && c.title.toLowerCase().includes(s.title.toLowerCase().slice(0, 15))),
      );
      if (!alreadyPresent && s.description && s.description.trim().length > 15) {
        rawCandidateList.push({
          title: s.title,
          fact: s.description.trim(),
          sourceIndex: idx + 1,
          domain: s.domain,
          url: s.url,
          publishedAt: s.date || null,
        });
      }
    });
  }

  // Deduplicate candidates covering the same story
  const deduplicatedCandidates = deduplicateNewsCandidates(rawCandidateList, fallbackSources);
  result.candidates = deduplicatedCandidates;

  // Populate formatted facts
  for (const cand of deduplicatedCandidates) {
    const cleaned = cleanFactItem(cand);
    if (cleaned && cleaned.length > 3 && !result.facts.includes(cleaned)) {
      result.facts.push(cleaned);
    }
  }

  // Ensure fallback sources are preserved if result.sources was empty
  if (result.sources.length === 0 && fallbackSources.length > 0) {
    fallbackSources.forEach((fs) => {
      result.sources.push({
        title: fs.title || fs.domain || 'Source',
        url: fs.url || '',
        domain: fs.domain,
        publishedAt: fs.date || null,
      });
    });
  }

  return result;
}

function findNewestSourceDateInfo(sources: Array<Record<string, unknown>>): { dateStr: string; daysOld: number } | null {
  if (!Array.isArray(sources) || sources.length === 0) return null;
  const nowMs = Date.now();
  let newestMs = 0;
  let newestDateStr = '';

  for (const s of sources) {
    if (!s || typeof s !== 'object') continue;
    const raw = String(s.publishedAt || s.date || s.eventDate || s.updatedAt || '').trim();
    if (!raw) continue;

    const isoMatch = raw.match(/\b(20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
    if (isoMatch) {
      const ms = Date.parse(isoMatch[0]);
      if (!isNaN(ms) && ms > 0 && ms <= nowMs + 86400000 && ms > newestMs) {
        newestMs = ms;
        newestDateStr = isoMatch[0];
      }
      continue;
    }

    const ms = Date.parse(raw);
    if (!isNaN(ms) && ms > 0 && ms <= nowMs + 86400000 && ms > newestMs) {
      newestMs = ms;
      try {
        newestDateStr = new Date(ms).toISOString().slice(0, 10);
      } catch {
        newestDateStr = raw;
      }
    }
  }

  if (newestMs === 0 || !newestDateStr) return null;
  const daysOld = (nowMs - newestMs) / (1000 * 60 * 60 * 24);
  return { dateStr: newestDateStr, daysOld };
}

export async function runJarvisPipeline(
  query: string,
  config: JarvisSystemConfig,
  deepResearch = false,
  diagramMode = false,
  chartMode = false,
  imageMode = false,
  onStepUpdate?: StepUpdateCallback,
  userTimeZone?: string,
  coderMode?: boolean,
  documentRagOptions?: {
    enabled: boolean;
    mode?: 'all' | 'specific';
    selectedDocId?: string;
    selectedDocName?: string;
  },
  newAgentMode = false,
  skillsText?: string,
  signal?: AbortSignal,
): Promise<JarvisExecutionResult> {
  // Safely resolve and validate user's local timezone with fallback to Europe/London
  let effectiveTimeZone = 'Europe/London';
  const candidateTz =
    userTimeZone && typeof userTimeZone === 'string' && userTimeZone.trim()
      ? userTimeZone.trim()
      : undefined;

  if (candidateTz) {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: candidateTz });
      effectiveTimeZone = candidateTz;
    } catch {
      effectiveTimeZone = 'Europe/London';
    }
  } else {
    try {
      const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (resolved) {
        Intl.DateTimeFormat(undefined, { timeZone: resolved });
        effectiveTimeZone = resolved;
      }
    } catch {
      effectiveTimeZone = 'Europe/London';
    }
  }

  // Generate real-time date and time fresh on every single request using user's timezone
  let currentDateTime: string;
  try {
    currentDateTime = new Date().toLocaleString('en-US', {
      timeZone: effectiveTimeZone,
      dateStyle: 'full',
      timeStyle: 'long',
    });
  } catch {
    try {
      currentDateTime = new Date().toLocaleString('en-US', {
        timeZone: 'Europe/London',
        dateStyle: 'full',
        timeStyle: 'long',
      });
    } catch {
      currentDateTime = new Date().toLocaleString();
    }
  }

  const steps: JarvisExecutionStep[] = [];
  const sourcesCollected: AISource[] = [];
  const customAgentOutputs: Array<{ id: string; name: string; output: string }> = [];

  const updateStep = (step: JarvisExecutionStep) => {
    const existingIdx = steps.findIndex((s) => s.agentId === step.agentId);
    if (existingIdx >= 0) {
      steps[existingIdx] = step;
    } else {
      steps.push(step);
    }
    onStepUpdate?.(step);
  };

  // Always load the live stored configuration at the moment of execution to prevent stale React state/closure snapshots
  const liveStoredConfig = storage.getJarvisConfig();
  const effectiveConfig: JarvisSystemConfig = {
    ...liveStoredConfig,
    ...(config || {}),
    agents: {
      ...liveStoredConfig.agents,
    },
    customAgents:
      Array.isArray(liveStoredConfig.customAgents) && liveStoredConfig.customAgents.length > 0
        ? liveStoredConfig.customAgents
        : config?.customAgents || [],
  };

  const agentConfigs = { ...effectiveConfig.agents };
  if (coderMode !== undefined && agentConfigs.coder) {
    agentConfigs.coder = {
      ...agentConfigs.coder,
      enabled: coderMode,
    };
  }
  const customAgents = (effectiveConfig.customAgents || []).filter((ca) => ca && ca.id);

  const getAgentConfig = (agentId: string): JarvisAgentConfig | null => {
    if (agentId === 'coder' && coderMode !== undefined) {
      const liveFresh = storage.getJarvisConfig();
      const baseCoder =
        liveFresh?.agents?.coder || agentConfigs.coder || DEFAULT_JARVIS_CONFIG.agents.coder;
      return { ...baseCoder, enabled: coderMode };
    }
    if (agentId === 'dynamicSpecialists' || agentId.startsWith('specialist_')) {
      const liveFresh = storage.getJarvisConfig();
      const slots =
        liveFresh?.specialistSlots ||
        effectiveConfig?.specialistSlots ||
        DEFAULT_JARVIS_CONFIG.specialistSlots ||
        DEFAULT_SPECIALIST_SLOT_CONFIGS;

      let slotIdx = 0;
      if (agentId === 'specialist_2' || agentId === 'specialist_slot_2') {
        slotIdx = 1;
      } else if (agentId === 'specialist_3' || agentId === 'specialist_slot_3') {
        slotIdx = 2;
      } else if (agentId.startsWith('specialist_')) {
        const num = parseInt(agentId.replace(/\D/g, ''), 10);
        if (!isNaN(num) && num >= 1 && num <= 3) {
          slotIdx = num - 1;
        }
      }

      return (
        slots[slotIdx] ||
        slots[0] ||
        liveFresh?.specialistConfig ||
        effectiveConfig?.specialistConfig ||
        DEFAULT_SPECIALIST_SLOT_CONFIGS[slotIdx] ||
        DEFAULT_SPECIALIST_CONFIG
      );
    }
    const liveFresh = storage.getJarvisConfig();
    if (liveFresh.agents && liveFresh.agents[agentId as keyof typeof liveFresh.agents]) {
      return liveFresh.agents[agentId as keyof typeof liveFresh.agents];
    }
    if (agentConfigs[agentId as keyof typeof agentConfigs]) {
      return agentConfigs[agentId as keyof typeof agentConfigs];
    }
    const custom = (liveFresh.customAgents || customAgents).find((c) => c.id === agentId);
    return custom || null;
  };

  // Initialize step statuses for default pipeline agents
  const defaultAgentOrder: JarvisAgentId[] = [
    'planner',
    'coder',
    'researcher',
    'factChecker',
    'advisor',
    'reviewer',
    'finalSynthesizer',
  ];

  defaultAgentOrder.forEach((agentId) => {
    const cfg = agentConfigs[agentId as keyof typeof agentConfigs];
    if (cfg) {
      const provInfo = resolveProviderConfig(cfg);
      const isOnlinePipelineAgent =
        isCodeOnlineCommand(query) &&
        (agentId === 'planner' || agentId === 'researcher' || agentId === 'coder');
      const isCodeSlashAgent =
        isCodeSlashCommand(query) && (agentId === 'planner' || agentId === 'coder');
      steps.push({
        agentId,
        name: cfg.name,
        icon: cfg.icon,
        status: cfg.enabled || isOnlinePipelineAgent || isCodeSlashAgent ? 'pending' : 'skipped',
        providerName: provInfo.provider?.name || 'Unconfigured',
        model: provInfo.model || cfg.modelId,
      });
    }
  });

  // Initialize step statuses for custom agents
  customAgents.forEach((cAgent) => {
    const provInfo = resolveProviderConfig(cAgent);
    steps.push({
      agentId: cAgent.id,
      name: cAgent.name,
      icon: cAgent.icon || '🤖',
      status: cAgent.enabled ? 'pending' : 'skipped',
      providerName: provInfo.provider?.name || 'Unconfigured',
      model: provInfo.model || cAgent.modelId,
    });
  });

  // Helper to execute single agent (default or custom)
  const callAgent = async (
    agentId: string,
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    overrideMaxTokens?: number,
  ): Promise<{
    ok: boolean;
    text: string;
    error?: string;
    providerName: string;
    model: string;
    usedFallback?: boolean;
  }> => {
    if (signal?.aborted) {
      throw new DOMException('Request aborted by user', 'AbortError');
    }
    const cfg = getAgentConfig(agentId);
    if (!cfg) {
      return { ok: false, text: '', error: `Agent ${agentId} not found in configuration`, providerName: '', model: '' };
    }
    const isCodeOnline = isCodeOnlineCommand(query);
    const isCodeCommandInvocation =
      agentId === 'coder' && (isCodeSlashCommand(query) || isCodeOnline);
    const isOnlinePipelineAgentInvocation =
      (agentId === 'planner' || agentId === 'researcher') && isCodeOnline;
    if (!cfg.enabled && !isCodeCommandInvocation && !isOnlinePipelineAgentInvocation) {
      return { ok: false, text: '', error: 'Agent disabled in configuration', providerName: '', model: '' };
    }

    const effectiveMaxTokens =
      overrideMaxTokens !== undefined
        ? overrideMaxTokens
        : agentId === 'architect'
        ? Math.max(cfg.maxTokens || 4500, 4500)
        : agentId === 'coder'
        ? Math.max(cfg.maxTokens || 2500, 2500)
        : agentId === 'researcher'
        ? (deepResearch ? Math.max(cfg.maxTokens || 3200, 3200) : cfg.maxTokens)
        : agentId === 'reviewer'
        ? (deepResearch ? Math.max(cfg.maxTokens || 900, 900) : cfg.maxTokens)
        : agentId === 'factChecker'
        ? (deepResearch ? Math.max(cfg.maxTokens || 1500, 1500) : Math.max(cfg.maxTokens || 1200, 1000))
        : agentId === 'advisor'
        ? (deepResearch ? 800 : 400)
        : agentId === 'finalSynthesizer'
        ? (deepResearch ? Math.max(cfg.maxTokens || 2800, 2800) : cfg.maxTokens)
        : cfg.maxTokens;
    const effectiveTimeoutMs =
      agentId === 'architect' || agentId === 'coder'
        ? 75000
        : deepResearch && (agentId === 'researcher' || agentId === 'finalSynthesizer')
        ? 55000
        : 35000;

    const primary = resolveProviderConfig(cfg, false, effectiveMaxTokens);
    if (primary.error) {
      return {
        ok: false,
        text: '',
        error: `❌ ${cfg.name} provider unavailable: ${primary.error}`,
        providerName: cfg.providerId,
        model: cfg.modelId,
      };
    }

    let fallbackConfig: AIProviderConfig | null = null;
    if (cfg.enableFailover && cfg.fallbackProviderId) {
      const fb = resolveProviderConfig(cfg, true, effectiveMaxTokens);
      if (!fb.error && fb.provider) {
        fallbackConfig = fb.provider;
      }
    }

    const shouldInjectSkills =
      Boolean(skillsText && skillsText.trim()) &&
      (agentId === 'coder' ||
        agentId === 'architect' ||
        agentId === 'dataAnalyst' ||
        agentId === 'finalSynthesizer');

    const effectiveMessages = shouldInjectSkills
      ? appendSkillsToMessages(messages, skillsText)
      : messages;

    try {
      const res = await api.jarvisAgentCall({
        agentId,
        messages: effectiveMessages,
        providerConfig: primary.provider,
        fallbackConfig,
        enableFailover: cfg.enableFailover,
        temperature: agentId === 'architect' || agentId === 'coder' ? 0.1 : 0.2,
        maxTokens: effectiveMaxTokens,
        timeoutMs: effectiveTimeoutMs,
        signal,
      });

      return {
        ok: res.ok,
        text: res.text || '',
        error: res.error,
        providerName: res.providerName || primary.provider?.name || 'Configured AI',
        model: res.model || primary.model,
        usedFallback: res.usedFallback,
      };
    } catch (err: unknown) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw err;
      }
      const errorMsg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        text: '',
        error: errorMsg,
        providerName: primary.provider?.name || 'Configured AI',
        model: primary.model,
      };
    }
  };

  // Helper to extract JSON data fields from agent text
  const extractDataFieldsFromAgentOutput = (output: string): Record<string, string> => {
    const fields: Record<string, string> = {};
    if (!output || typeof output !== 'string') return fields;

    try {
      const jsonMatch = output.match(/```(?:json)?\s*([\s\S]*?)```/) || [null, output];
      const rawCandidate = (jsonMatch[1] || output).trim();

      let parsed: Record<string, unknown> | unknown[] | null = null;
      try {
        parsed = JSON.parse(rawCandidate);
      } catch {
        const objMatch = rawCandidate.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
        if (objMatch) {
          try {
            parsed = JSON.parse(objMatch[1]);
          } catch {
            parsed = null;
          }
        }
      }

      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed)) {
          fields['data'] = JSON.stringify(parsed, null, 2);
        } else {
          for (const [key, val] of Object.entries(parsed)) {
            const valFormatted = typeof val === 'string' ? val : JSON.stringify(val, null, 2);
            fields[key] = valFormatted;
          }
        }
      }
    } catch {
      // Ignore JSON parse errors
    }
    return fields;
  };

  // Helper to apply dynamic template variables to system and user prompts
  const applyTemplateVariables = (template: string, mapping: Record<string, string>): string => {
    if (!template || typeof template !== 'string') return '';
    let result = template;
    for (const [key, value] of Object.entries(mapping)) {
      if (!value) continue;
      const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`\\{\\s*${escapedKey}\\s*\\}`, 'gi');
      result = result.replace(regex, value);
    }
    return result;
  };

  // Helper to execute custom agent
  const executeCustomAgent = async (cAgent: typeof customAgents[0]) => {
    if (!cAgent.enabled) return;

    const provInfo = resolveProviderConfig(cAgent);
    const start = Date.now();

    updateStep({
      agentId: cAgent.id,
      name: cAgent.name,
      icon: cAgent.icon || '🤖',
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model,
    });

    const rawSysPrompt =
      cAgent.systemPrompt && cAgent.systemPrompt.trim()
        ? cAgent.systemPrompt.trim()
        : `You are the ${cAgent.name} agent (${cAgent.role || 'Specialized Agent'}). ${cAgent.description || ''}`;

    const factsList = Array.isArray(researcherOutput?.facts) ? researcherOutput.facts : [];
    const verifiedList = Array.isArray(factCheckOutput?.verified) ? factCheckOutput.verified : [];
    const issuesList = Array.isArray(factCheckOutput?.issues) ? factCheckOutput.issues : [];

    const promptContextMapping: Record<string, string> = {
      task: plannerOutput.task || query,
      query: query,
      facts: factsList.map((f, i) => `${i + 1}. ${f}`).join('\n'),
      research: factsList.map((f, i) => `${i + 1}. ${f}`).join('\n'),
      claims: factsList.map((f, i) => `${i + 1}. ${f}`).join('\n'),
      verified: verifiedList.map((c) => `- ${c}`).join('\n'),
      issues: issuesList.map((i) => `- ${i}`).join('\n'),
    };

    const sysPrompt = `Current date and time: ${currentDateTime}\n\n${applyTemplateVariables(rawSysPrompt, promptContextMapping)}`;

    const contextPayload = `User Query: "${query}"
Task Context: "${plannerOutput.task || query}"
${factsList.length > 0 ? `Collected Research Facts:\n${factsList.map((f, i) => `${i + 1}. ${f}`).join('\n')}` : ''}
${verifiedList.length > 0 ? `Verified Claims:\n${verifiedList.map((c) => `- ${c}`).join('\n')}` : ''}

Please perform your specialized processing for this inquiry. Provide clear, concise insights or outputs.`;

    const res = await callAgent(cAgent.id, [
      { role: 'system', content: sysPrompt },
      { role: 'user', content: contextPayload },
    ]);

    const duration = Date.now() - start;

    if (res.ok && res.text) {
      customAgentOutputs.push({
        id: cAgent.id,
        name: cAgent.name,
        output: res.text,
      });

      updateStep({
        agentId: cAgent.id,
        name: cAgent.name,
        icon: cAgent.icon || '🤖',
        status: 'completed',
        providerName: res.providerName,
        model: res.model,
        durationMs: duration,
        summary: `${cAgent.name} completed successfully.`,
        outputPreview: res.text,
        rawOutput: res.text,
        usedFallback: res.usedFallback,
      });
    } else {
      updateStep({
        agentId: cAgent.id,
        name: cAgent.name,
        icon: cAgent.icon || '🤖',
        status: 'failed',
        providerName: res.providerName,
        model: res.model,
        durationMs: duration,
        error: res.error || `${cAgent.name} execution failed.`,
      });
    }
  };

  // Helper to detect comparison inquiries involving the user ("me", "myself", "you and me", "us", "I") vs AI or asking personal questions about the user
  const isPersonalOrHumanAiComparison = (text: string): boolean => {
    if (!text || typeof text !== 'string') return false;
    if (isWebFetchQuery(text)) return false;
    if (isSearchOverrideQuery(text)) return false;
    if (isCustomApiCommand(text)) return false;
    const lower = text.toLowerCase().trim().replace(/[?!.,]+$/g, '');
    return (
      /\b(?:compare|comar|comparing|comparison between|diff|difference between)\s+(?:me|myself|i|us|you and me|me and you)\b/i.test(lower) ||
      /\b(?:compare|comar|comparing|comparison between|diff|difference between)\s+.*?\s+(?:and|with|to|vs|versus)\s+(?:me|myself|i|us)\b/i.test(lower) ||
      /\b(?:me|myself|i|us)\s+(?:and|with|vs|versus)\s+(?:deepseek|chatgpt|openai|claude|gemini|jarvis|ai|llm|robot|machine|bot|technology)\b/i.test(lower) ||
      /\b(?:deepseek|chatgpt|openai|claude|gemini|jarvis|ai|llm|robot|machine|bot|technology)\s+(?:and|with|vs|versus)\s+(?:me|myself|i|us)\b/i.test(lower) ||
      /\b(?:how do i compare to|how do i stack up against|how am i different from|how do you compare to me)\b/i.test(lower) ||
      /\b(?:what do you think of me|how do you see me|tell me about me|who am i|rate me)\b/i.test(lower) ||
      (/\byou and me\b/i.test(lower) && /\b(?:compare|difference|better|vs|versus|similar)\b/i.test(lower))
    );
  };

  // Helper to detect genuine self-referential / meta / greeting inquiries about JARVIS itself
  const isSelfReferentialInquiry = (text: string): boolean => {
    if (!text || typeof text !== 'string') return false;
    if (isWebFetchQuery(text)) return false;
    if (isSearchOverrideQuery(text)) return false;
    if (isCustomApiCommand(text)) return false;
    if (isCodeSlashCommand(text)) return false;
    if (isImageSlashCommand(text)) return false;
    if (isImageAiSlashCommand(text)) return false;
    if (isPromptImageSlashCommand(text)) return false;
    const lower = text.toLowerCase().trim().replace(/[?!.,]+$/g, '');
    return (
      /^(hi|hello|hey|greetings|howdy|good (morning|afternoon|evening))\b/i.test(lower) ||
      /\b(what (can|do) you do|what are your capabilities|who are you|what is your name|how do you work|tell me about yourself|what is jarvis|what can jarvis do|who made you|are you an ai|help me)\b/i.test(lower) ||
      isPersonalOrHumanAiComparison(text)
    );
  };

  // ==========================================
  // STEP 1: 🧭 PLANNER
  // ==========================================
  const promptHasAttachments = hasPromptAttachments(query);
  const userExtractedQuery = extractUserQueryWithoutAttachments(query);
  const isExplicitOutside = isExplicitOutsideResearchQuery(userExtractedQuery);
  const isPureFileAnalysis = promptHasAttachments && !isExplicitOutside;

  const isDocRagActive = Boolean(documentRagOptions?.enabled);
  const isExplicitOutsideDocResearch = isDocRagActive && isExplicitOutsideDocumentQuery(userExtractedQuery || query);
  const isPureDocRagQuery = isDocRagActive && !isExplicitOutsideDocResearch;

  const isCustomApi = isCustomApiCommand(query);
  const customApiParsed = isCustomApi ? parseCustomApiCommand(query) : null;
  const isWebFetch = isWebFetchQuery(query);
  const targetWebUrl = isWebFetch ? extractWebFetchUrl(query) : '';
  const isSearchOverride = isSearchOverrideQuery(query);
  const isImageSlash = isImageSlashCommand(query);
  const isImageAiSlash = isImageAiSlashCommand(query);
  const isPromptImageSlash = isPromptImageSlashCommand(query);
  const promptImageIdea = isPromptImageSlash ? stripPromptImagePrefix(query) : '';
  const isNewAgentSlash = isNewAgentSlashCommand(query);
  const newAgentTask = isNewAgentSlash ? stripNewAgentPrefix(query) : '';
  const strippedQuery = isCustomApi
    ? (customApiParsed ? `${customApiParsed.apiName} ${customApiParsed.customQuery}`.trim() : query)
    : isWebFetch
      ? targetWebUrl
      : isSearchOverride
        ? stripSearchOverridePrefix(query)
        : isImageSlash
          ? stripImagePrefix(query)
          : isImageAiSlash
            ? stripImageAiPrefix(query)
            : isPromptImageSlash
              ? promptImageIdea
              : isNewAgentSlash
                ? newAgentTask
                : query;

  // -------------------------------------------------------------
  // NEW AGENT 5-NODE DYNAMIC PIPELINE MODE (Planner → 3 Specialists → Final Synthesizer)
  // -------------------------------------------------------------
  const isDynamicSpecialistActive = Boolean(newAgentMode || isNewAgentSlash);
  const effectiveSpecialistQuery = (isNewAgentSlash ? newAgentTask : query) || query;

  if (isDynamicSpecialistActive) {
    const detectedUrl = extractAnyUrlFromQuery(effectiveSpecialistQuery) || (isWebFetchQuery(effectiveSpecialistQuery) ? extractWebFetchUrl(effectiveSpecialistQuery) : null);

    const initialSpecialists: JarvisDynamicSpecialist[] = [
      {
        id: 'specialist_1',
        name: 'Specialist 1 (Initializing...)',
        role: 'Dynamic Domain Specialist',
        systemPrompt: '',
        assignedTools: [],
        icon: '🔬',
      },
      {
        id: 'specialist_2',
        name: 'Specialist 2 (Initializing...)',
        role: 'Dynamic Domain Specialist',
        systemPrompt: '',
        assignedTools: [],
        icon: '📊',
      },
      {
        id: 'specialist_3',
        name: 'Specialist 3 (Initializing...)',
        role: 'Dynamic Domain Specialist',
        systemPrompt: '',
        assignedTools: [],
        icon: '💡',
      },
    ];

    const pCfg = agentConfigs.planner || DEFAULT_JARVIS_CONFIG.agents.planner;
    const provInfo = resolveProviderConfig(pCfg);
    const specSlots =
      effectiveConfig.specialistSlots ||
      storage.getJarvisConfig().specialistSlots ||
      DEFAULT_JARVIS_CONFIG.specialistSlots ||
      DEFAULT_SPECIALIST_SLOT_CONFIGS;
    const sCfg = agentConfigs.finalSynthesizer || DEFAULT_JARVIS_CONFIG.agents.finalSynthesizer;
    const sProvInfo = resolveProviderConfig(sCfg);

    // Initialize the exact 5 HUD / Diagnostic steps
    steps.length = 0;
    steps.push({
      agentId: 'planner',
      name: pCfg.name || 'Planner',
      icon: pCfg.icon || '🧭',
      status: 'pending',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model || pCfg.modelId,
    });
    initialSpecialists.forEach((sp, idx) => {
      const slotCfg = specSlots[idx] || specSlots[0] || DEFAULT_SPECIALIST_SLOT_CONFIGS[idx] || DEFAULT_SPECIALIST_CONFIG;
      const slotProvInfo = resolveProviderConfig(slotCfg);
      steps.push({
        agentId: sp.id as JarvisAgentId,
        name: sp.name,
        icon: sp.icon || '🤖',
        status: 'pending',
        providerName: slotProvInfo.provider?.name || 'Primary',
        model: slotProvInfo.model || slotCfg.modelId,
        specialistRole: sp.role,
      });
    });
    steps.push({
      agentId: 'finalSynthesizer',
      name: sCfg.name || 'Synthesizer',
      icon: sCfg.icon || '✨',
      status: 'pending',
      providerName: sProvInfo.provider?.name || 'Primary',
      model: sProvInfo.model || sCfg.modelId,
    });

    // Notify initial step states
    steps.forEach((s) => onStepUpdate?.(s));

    // ==========================================
    // NODE 1: 🧭 DYNAMIC PLANNER
    // ==========================================
    const planStart = Date.now();
    updateStep({
      agentId: 'planner',
      name: pCfg.name || 'Planner',
      icon: pCfg.icon || '🧭',
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model || pCfg.modelId,
    });

    // =========================================================================
    // ISOLATED PROMPT ARCHITECTURE: NEW AGENT / DYNAMIC SPECIALIST PLANNER PROMPT
    // =========================================================================
    // CRITICAL ARCHITECTURAL ISOLATION RULE:
    // This prompt is STRICTLY and EXCLUSIVELY executed for New Agent mode (the 5-node
    // dynamic pipeline: Planner -> 3 Specialists -> Synthesizer).
    // It contains ONLY instructions for analyzing the inquiry, formulating 3 domain
    // specialists, assigning tools (search, wikipedia, news, weather, webFetch), and
    // returning the specialist JSON schema.
    //
    // DO NOT MERGE standard routing rules (needsResearch, needsNews, needsCode, needsFactCheck,
    // needsReview, needsDiagram, needsChart, needsImage, etc.) into this prompt.
    // Standard routing is completely bypassed in New Agent mode for maximum token savings.
    // =========================================================================
    let currentMonthYear: string;
    try {
      currentMonthYear = new Date().toLocaleString('en-US', {
        timeZone: effectiveTimeZone,
        month: 'long',
        year: 'numeric',
      });
    } catch {
      currentMonthYear = new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' });
    }

    const dynamicPromptTemplate = pCfg.newAgentSystemPrompt || DEFAULT_NEW_AGENT_PLANNER_PROMPT;
    let dynamicPlannerSystemPrompt = dynamicPromptTemplate
      .replace(/\{query\}/g, effectiveSpecialistQuery)
      .replace(/\{currentMonthYear\}/g, currentMonthYear);
    dynamicPlannerSystemPrompt = `Current date and time: ${currentDateTime} (Current Month & Year: ${currentMonthYear})\n\n${dynamicPlannerSystemPrompt}`;

    if (detectedUrl) {
      dynamicPlannerSystemPrompt += `\n\n[DETECTED URL IN USER QUERY]: "${detectedUrl}" -> You may assign "webFetch" with targetUrl: "${detectedUrl}" to specialist(s) that need to inspect this webpage.`;
    }

    const planRes = await callAgent('planner', [
      { role: 'system', content: dynamicPlannerSystemPrompt },
      { role: 'user', content: `Construct the 3-specialist dynamic pipeline for task: "${effectiveSpecialistQuery}"` },
    ]);

    const planDuration = Date.now() - planStart;

    const dynamicParsed = planRes.ok ? extractJsonFromDynamicPlannerResponse(planRes.text) : null;
    let generatedSpecialists: JarvisDynamicSpecialist[] = [];

    if (dynamicParsed?.specialists && Array.isArray(dynamicParsed.specialists) && dynamicParsed.specialists.length >= 3) {
      generatedSpecialists = dynamicParsed.specialists.slice(0, 3).map((s, idx) => ({
        id: `specialist_${idx + 1}`,
        name: s.name || `Specialist ${idx + 1}`,
        role: s.role || 'Domain Specialist',
        systemPrompt: s.systemPrompt || `Analyze the topic from specialized domain perspective. DATE VERIFICATION MANDATE: Every factual claim gathered from search or news tools must include the source's actual publish date when available (e.g. "(Published: YYYY-MM-DD)"). If no clear date is found, explicitly mark that claim as "undated/unverified" rather than presenting it as current fact.`,
        assignedTools: Array.isArray(s.assignedTools) ? (s.assignedTools as JarvisDynamicSpecialistTool[]) : ['search'],
        searchQuery: s.searchQuery || `${effectiveSpecialistQuery} ${currentMonthYear}`,
        wikipediaQuery: s.wikipediaQuery || effectiveSpecialistQuery,
        newsQuery: s.newsQuery || `${effectiveSpecialistQuery} ${currentMonthYear}`,
        weatherLocation: s.weatherLocation,
        targetUrl: s.targetUrl || detectedUrl || undefined,
        icon: idx === 0 ? '🔬' : idx === 1 ? '📊' : '💡',
        accentColor: idx === 0 ? '#38bdf8' : idx === 1 ? '#c084fc' : '#34d399',
      }));
    } else {
      generatedSpecialists = generateFallbackSpecialists(effectiveSpecialistQuery, detectedUrl);
    }

    const taskDescription = dynamicParsed?.task || effectiveSpecialistQuery;
    const planItems = Array.isArray(dynamicParsed?.plan) ? dynamicParsed.plan : [
      `Deploy ${generatedSpecialists[0].name} for deep investigation`,
      `Deploy ${generatedSpecialists[1].name} for comparative empirical analysis`,
      `Deploy ${generatedSpecialists[2].name} for practical synthesis and strategic execution`,
    ];

    updateStep({
      agentId: 'planner',
      name: pCfg.name || 'Planner',
      icon: pCfg.icon || '🧭',
      status: 'completed',
      providerName: planRes.providerName || provInfo.provider?.name || 'Primary',
      model: planRes.model || provInfo.model,
      durationMs: planDuration,
      summary: `Created 3 dynamic specialists: ${generatedSpecialists.map((s) => s.name).join(', ')}`,
      outputPreview: JSON.stringify({ task: taskDescription, plan: planItems, specialists: generatedSpecialists.map((s) => ({ name: s.name, role: s.role, tools: s.assignedTools })) }, null, 2),
      rawOutput: planRes.text || JSON.stringify(generatedSpecialists, null, 2),
      usedFallback: planRes.usedFallback,
    });

    // Update specialist step names in steps array
    generatedSpecialists.forEach((sp) => {
      const idx = steps.findIndex((s) => s.agentId === sp.id);
      if (idx >= 0) {
        steps[idx] = {
          ...steps[idx],
          name: sp.name,
          icon: sp.icon || '🤖',
          specialistRole: sp.role,
          assignedTools: sp.assignedTools,
        };
        onStepUpdate?.(steps[idx]);
      }
    });

    // ==========================================
    // NODES 2, 3, 4: 🔬 3 SPECIALIST AGENTS
    // ==========================================
    const specialistOutputs: Array<{ specialist: JarvisDynamicSpecialist; output: string }> = [];

    for (let i = 0; i < generatedSpecialists.length; i++) {
      const spec = generatedSpecialists[i];
      const liveSlots = storage.getJarvisConfig().specialistSlots || specSlots;
      const slotCfg = liveSlots[i] || specSlots[i] || DEFAULT_SPECIALIST_SLOT_CONFIGS[i] || DEFAULT_SPECIALIST_CONFIG;
      const slotProvInfo = resolveProviderConfig(slotCfg);
      const specStart = Date.now();

      logToJarvisTerminal(
        `[Specialist Slot ${i + 1}] Deploying "${spec.name}" (${spec.role}) using Slot ${i + 1} model: ${slotProvInfo.provider?.name || 'Primary'} / ${slotProvInfo.model || slotCfg.modelId}`
      );
      console.log(`[Specialist Execution] Specialist ${i + 1} (${spec.name}) -> Slot ${i + 1} config:`, {
        providerId: slotCfg.providerId,
        modelId: slotCfg.modelId,
        providerName: slotProvInfo.provider?.name,
        modelResolved: slotProvInfo.model,
        maxTokens: slotCfg.maxTokens,
        assignedTools: spec.assignedTools,
      });

      updateStep({
        agentId: spec.id as JarvisAgentId,
        name: spec.name,
        icon: spec.icon || '🤖',
        status: 'running',
        providerName: slotProvInfo.provider?.name || 'Primary',
        model: slotProvInfo.model || slotCfg.modelId,
        specialistRole: spec.role,
        assignedTools: spec.assignedTools,
      });

      // Execute Assigned Tools
      const gatheredContextChunks: string[] = [];
      const toolDetailsList: Array<{ tool: string; query?: string; targetUrl?: string }> = [];

      if (Array.isArray(spec.assignedTools) && spec.assignedTools.length > 0) {
        logToJarvisTerminal(
          `[Specialist ${i + 1}: ${spec.name}] Assigned tools to execute: ${spec.assignedTools.join(', ')}`
        );
      } else {
        logToJarvisTerminal(
          `[Specialist ${i + 1}: ${spec.name}] No external tools assigned. Proceeding with specialized direct reasoning.`
        );
      }

      for (const tool of spec.assignedTools) {
        if (tool === 'search') {
          const sQuery = spec.searchQuery || effectiveSpecialistQuery;
          toolDetailsList.push({ tool: 'Search', query: sQuery });
          logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Executing Search tool for: "${sQuery}"`);
          console.log(`[Dynamic Specialist Tool: Search] Running api.search("${sQuery}")...`);
          try {
            const sRes = await api.search(sQuery);
            const results: SearchResult[] = Array.isArray(sRes)
              ? sRes
              : sRes && Array.isArray((sRes as { data?: SearchResult[] }).data)
                ? (sRes as { data: SearchResult[] }).data
                : [];
            console.log(`[Dynamic Specialist Tool: Search] Raw results returned (${results.length} items):`, results);
            if (results.length > 0) {
              const formattedSearchResults = results
                .slice(0, 5)
                .map((r, rIdx) => {
                  const desc = r.snippet || (r as { description?: string }).description || '';
                  return `${rIdx + 1}. [${r.title}](${r.url})\n${desc}`;
                })
                .join('\n\n');
              gatheredContextChunks.push(`### Web Search Intelligence for "${sQuery}":\n${formattedSearchResults}`);
              logToJarvisTerminal(
                `[Specialist ${i + 1}: ${spec.name}] Search returned ${results.length} results (top ${Math.min(5, results.length)} added to context)`
              );
              results.slice(0, 5).forEach((r) => {
                if (!sourcesCollected.some((sc) => sc.url === r.url)) {
                  sourcesCollected.push({
                    title: r.title,
                    url: r.url,
                    domain: r.domain || (r.url.startsWith('http') ? new URL(r.url).hostname.replace(/^www\./, '') : undefined),
                    snippet: r.snippet || (r as { description?: string }).description || undefined,
                    description: r.snippet || (r as { description?: string }).description || undefined,
                    publishedAt: r.publishedAt || null,
                  });
                }
              });
            } else {
              logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Search returned 0 results for: "${sQuery}"`, 'warning');
            }
          } catch (toolErr) {
            const errMsg = toolErr instanceof Error ? toolErr.message : String(toolErr);
            console.warn(`[Specialist ${spec.name}] Search failed:`, errMsg);
            logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Search tool failed: ${errMsg}`, 'warning');
          }
        } else if (tool === 'wikipedia') {
          const wQuery = spec.wikipediaQuery || effectiveSpecialistQuery;
          toolDetailsList.push({ tool: 'Wikipedia', query: wQuery });
          logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Executing Wikipedia tool for: "${wQuery}"`);
          console.log(`[Dynamic Specialist Tool: Wikipedia] Fetching Wikipedia summary for "${wQuery}"...`);
          try {
            let summary = await getWikipediaSummary(wQuery);
            if (!summary) {
              const extractedSubject = extractWikipediaSubject(wQuery);
              if (extractedSubject && extractedSubject !== wQuery) {
                summary = await getWikipediaSummary(extractedSubject);
              }
            }
            console.log(`[Dynamic Specialist Tool: Wikipedia] Raw summary returned:`, summary);
            if (summary && summary.extract) {
              gatheredContextChunks.push(`### Wikipedia Reference (${summary.title}):\n${summary.extract}`);
              logToJarvisTerminal(
                `[Specialist ${i + 1}: ${spec.name}] Wikipedia returned article "${summary.title}" (${summary.extract.length} chars)`
              );
              if (!sourcesCollected.some((sc) => sc.url === summary.url)) {
                sourcesCollected.push({
                  title: summary.title,
                  url: summary.url,
                  domain: 'wikipedia.org',
                  snippet: summary.extract.slice(0, 200),
                  description: summary.extract.slice(0, 200),
                });
              }
            } else {
              logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Wikipedia found no matching article for "${wQuery}"`, 'warning');
            }
          } catch (toolErr) {
            const errMsg = toolErr instanceof Error ? toolErr.message : String(toolErr);
            console.warn(`[Specialist ${spec.name}] Wikipedia failed:`, errMsg);
            logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Wikipedia tool failed: ${errMsg}`, 'warning');
          }
        } else if (tool === 'news') {
          const nQuery = spec.newsQuery || effectiveSpecialistQuery;
          toolDetailsList.push({ tool: 'News', query: nQuery });
          logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Executing News tool for: "${nQuery}"`);
          console.log(`[Dynamic Specialist Tool: News] Querying news for "${nQuery}"...`);
          try {
            let newsResults: SearchResult[] = [];
            try {
              const res = await api.search(nQuery, 'NEWS', 1, 5, { newsMode: 'topic' });
              if (Array.isArray(res) && res.length > 0) {
                newsResults = res;
              }
            } catch {
              // Fallback to api.news
              const newsObj = await api.news({ query: nQuery });
              if (newsObj && Array.isArray(newsObj.data) && newsObj.data.length > 0) {
                newsResults = newsObj.data;
              }
            }
            console.log(`[Dynamic Specialist Tool: News] Raw news returned (${newsResults.length} items):`, newsResults);
            if (newsResults.length > 0) {
              const formattedNews = newsResults
                .slice(0, 5)
                .map((r, rIdx) => {
                  const desc = r.snippet || (r as { description?: string }).description || '';
                  return `${rIdx + 1}. [${r.title}](${r.url}) (${r.publishedAt || 'Recent'})\n${desc}`;
                })
                .join('\n\n');
              gatheredContextChunks.push(`### Recent News & Journalism for "${nQuery}":\n${formattedNews}`);
              logToJarvisTerminal(
                `[Specialist ${i + 1}: ${spec.name}] News returned ${newsResults.length} articles (top ${Math.min(5, newsResults.length)} added to context)`
              );
              newsResults.slice(0, 5).forEach((r) => {
                if (!sourcesCollected.some((sc) => sc.url === r.url)) {
                  sourcesCollected.push({
                    title: r.title,
                    url: r.url,
                    domain: r.domain || (r.url.startsWith('http') ? new URL(r.url).hostname.replace(/^www\./, '') : undefined),
                    snippet: r.snippet || (r as { description?: string }).description || undefined,
                    description: r.snippet || (r as { description?: string }).description || undefined,
                    publishedAt: r.publishedAt || null,
                  });
                }
              });
            } else {
              logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] News returned 0 articles for: "${nQuery}"`, 'warning');
            }
          } catch (toolErr) {
            const errMsg = toolErr instanceof Error ? toolErr.message : String(toolErr);
            console.warn(`[Specialist ${spec.name}] News search failed:`, errMsg);
            logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] News search tool failed: ${errMsg}`, 'warning');
          }
        } else if (tool === 'weather') {
          const wLoc = spec.weatherLocation || effectiveSpecialistQuery;
          toolDetailsList.push({ tool: 'Weather', query: wLoc });
          logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Executing Weather tool for: "${wLoc}"`);
          console.log(`[Dynamic Specialist Tool: Weather] Geocoding location "${wLoc}"...`);
          try {
            const geoRes = await api.geocode(wLoc);
            const places = Array.isArray(geoRes)
              ? geoRes
              : geoRes && Array.isArray((geoRes as { results?: typeof geoRes }).results)
                ? (geoRes as { results: typeof geoRes }).results
                : [];
            if (places.length > 0) {
              const place = places[0];
              console.log(`[Dynamic Specialist Tool: Weather] Geocoded to ${place.name} (${place.latitude}, ${place.longitude})`);
              const weatherData = await api.weather(`latitude=${place.latitude}&longitude=${place.longitude}`);
              console.log(`[Dynamic Specialist Tool: Weather] Raw weather data:`, weatherData);
              if (weatherData && weatherData.current) {
                const c = weatherData.current;
                const weatherSummary = `Location: ${c.location || place.name} | Temperature: ${c.temperature ?? (c as { temperature_2m?: number }).temperature_2m ?? 'N/A'}°C | Condition: ${c.conditionLabel || 'Observed'} | Humidity: ${c.humidity ?? 'N/A'}% | Wind: ${c.wind ?? (c as { wind_speed_10m?: number }).wind_speed_10m ?? 'N/A'} km/h`;
                gatheredContextChunks.push(`### Real-Time Weather (${place.name}, ${place.country || ''}):\n${weatherSummary}`);
                logToJarvisTerminal(
                  `[Specialist ${i + 1}: ${spec.name}] Weather retrieved for ${place.name}: ${c.temperature ?? 'N/A'}°C, ${c.conditionLabel || 'observed'}`
                );
                if (!sourcesCollected.some((sc) => sc.url === `/weather?city=${encodeURIComponent(place.name)}`)) {
                  sourcesCollected.push({
                    title: `Live Weather: ${place.name}`,
                    url: `/weather?city=${encodeURIComponent(place.name)}`,
                    domain: 'open-meteo.com',
                    snippet: weatherSummary,
                    description: weatherSummary,
                  });
                }
              }
            } else {
              // Direct weather call with city query string
              const weatherData = await api.weather(`city=${encodeURIComponent(wLoc)}`);
              if (weatherData && weatherData.current) {
                const c = weatherData.current;
                const weatherSummary = `Location: ${c.location || wLoc} | Temperature: ${c.temperature ?? 'N/A'}°C | Condition: ${c.conditionLabel || 'Observed'} | Humidity: ${c.humidity ?? 'N/A'}% | Wind: ${c.wind ?? 'N/A'} km/h`;
                gatheredContextChunks.push(`### Real-Time Weather (${c.location || wLoc}):\n${weatherSummary}`);
                logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Weather retrieved for ${c.location || wLoc}`);
              } else {
                logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Could not geocode weather location "${wLoc}"`, 'warning');
              }
            }
          } catch (toolErr) {
            const errMsg = toolErr instanceof Error ? toolErr.message : String(toolErr);
            console.warn(`[Specialist ${spec.name}] Weather fetch failed:`, errMsg);
            logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Weather tool failed: ${errMsg}`, 'warning');
          }
        } else if (tool === 'webFetch') {
          const fetchUrl = spec.targetUrl || detectedUrl;
          if (fetchUrl) {
            toolDetailsList.push({ tool: 'Web Fetcher', targetUrl: fetchUrl });
            logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Executing Web Fetcher tool for: "${fetchUrl}"`);
            console.log(`[Dynamic Specialist Tool: Web Fetcher] Fetching URL "${fetchUrl}"...`);
            try {
              const fetched = await api.webFetch(fetchUrl);
              console.log(`[Dynamic Specialist Tool: Web Fetcher] Raw web fetch result:`, fetched);
              if (fetched && fetched.ok && fetched.data) {
                const pageTitle = fetched.data.title || fetchUrl;
                const pageContent = fetched.data.textContent || (fetched.data as { text?: string }).text || '';
                if (pageContent) {
                  gatheredContextChunks.push(`### Fetched Webpage Content (${pageTitle}):\n${pageContent.slice(0, 3500)}`);
                  logToJarvisTerminal(
                    `[Specialist ${i + 1}: ${spec.name}] Web Fetcher retrieved ${pageContent.length} chars from ${pageTitle}`
                  );
                  if (!sourcesCollected.some((sc) => sc.url === (fetched.data?.finalUrl || fetchUrl))) {
                    sourcesCollected.push({
                      title: pageTitle,
                      url: fetched.data?.finalUrl || fetchUrl,
                      domain: fetched.data?.domain || (fetchUrl.startsWith('http') ? new URL(fetchUrl).hostname : 'web'),
                      snippet: pageContent.slice(0, 200),
                      description: pageContent.slice(0, 200),
                    });
                  }
                }
              } else {
                logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Web Fetcher returned no content for "${fetchUrl}"`, 'warning');
              }
            } catch (toolErr) {
              const errMsg = toolErr instanceof Error ? toolErr.message : String(toolErr);
              console.warn(`[Specialist ${spec.name}] WebFetch failed:`, errMsg);
              logToJarvisTerminal(`[Specialist ${i + 1}: ${spec.name}] Web Fetcher failed: ${errMsg}`, 'warning');
            }
          }
        }
      }

      const specialistSystemPrompt = `Current date and time: ${currentDateTime}

${spec.systemPrompt || 'You are an autonomous specialized domain expert.'}

You are ${spec.name} (${spec.role}).
Conduct a rigorous, authoritative analysis from your domain perspective.
Use evidence, facts, and structure. Bold key terms and outline specific technical or strategic insights.

DATE VERIFICATION & FACTUAL GROUNDING MANDATE:
Every factual claim gathered from search, news, or webFetch tools must include the source's actual publish date when available (e.g. "(Published: YYYY-MM-DD)"). If no clear date is found in the source, you MUST explicitly mark that claim as "undated/unverified" rather than presenting it as current fact.`;

      const specialistUserMessage = `Inquiry / Task: "${effectiveSpecialistQuery}"
Task: "${taskDescription}"

${gatheredContextChunks.length > 0 ? `[GATHERED TOOL DATA & RESEARCH INTELLIGENCE]\n${gatheredContextChunks.join('\n\n')}\n\n` : ''}Please provide your expert perspective, detailed findings, and domain-specific evidence.`;

      const specRes = await callAgent(spec.id, [
        { role: 'system', content: specialistSystemPrompt },
        { role: 'user', content: specialistUserMessage },
      ], slotCfg.maxTokens || 2400);

      const specDuration = Date.now() - specStart;
      const specOutputText = specRes.ok && specRes.text ? specRes.text : `[${spec.name}] Completed domain analysis with direct reasoning.`;

      specialistOutputs.push({
        specialist: spec,
        output: specOutputText,
      });

      const toolsSummary = spec.assignedTools.length > 0
        ? `Executed tools: ${spec.assignedTools.join(', ')}`
        : 'Completed direct specialized reasoning';

      updateStep({
        agentId: spec.id as JarvisAgentId,
        name: spec.name,
        icon: spec.icon || '🤖',
        status: specRes.ok ? 'completed' : 'failed',
        providerName: specRes.providerName || slotProvInfo.provider?.name || 'Primary',
        model: specRes.model || slotProvInfo.model || slotCfg.modelId,
        durationMs: specDuration,
        summary: toolsSummary,
        outputPreview: specOutputText,
        rawOutput: specOutputText,
        usedFallback: specRes.usedFallback,
        assignedTools: spec.assignedTools,
        assignedToolDetails: toolDetailsList,
        specialistRole: spec.role,
        error: specRes.ok ? undefined : specRes.error,
      });
    }

    // ==========================================
    // NODE 5: ✨ FINAL SYNTHESIZER (Dynamic Specialist Pipeline)
    // ==========================================
    // Prompt Selection for New Agent Mode:
    // Uses the dedicated, isolated New Agent Synthesizer prompt (sCfg.newAgentSystemPrompt || DEFAULT_AGENT_SYSTEM_PROMPTS.newAgentSynthesizer)
    // with cross-specialist contradiction detection and date integrity safeguards.
    const synthStart = Date.now();
    updateStep({
      agentId: 'finalSynthesizer',
      name: sCfg.name || 'Synthesizer',
      icon: sCfg.icon || '✨',
      status: 'running',
      providerName: sProvInfo.provider?.name || 'Primary',
      model: sProvInfo.model || sCfg.modelId,
    });

    const activeNewAgentSynthPrompt = (sCfg.newAgentSystemPrompt && sCfg.newAgentSystemPrompt.trim())
      ? sCfg.newAgentSystemPrompt.trim()
      : (DEFAULT_AGENT_SYSTEM_PROMPTS.newAgentSynthesizer || DEFAULT_NEW_AGENT_SYNTHESIZER_PROMPT);

    const synthSystemPrompt = `Current date and time: ${currentDateTime}

${activeNewAgentSynthPrompt}

You have received findings from a streamlined 5-node dynamic pipeline featuring 3 specialized domain agents created specifically for this query:

${generatedSpecialists.map((s, idx) => `${idx + 1}. **${s.name}** (${s.role})`).join('\n')}

SYNTHESIS DIRECTIVES:
1. Synthesize all 3 specialist perspectives into a unified, authoritative, comprehensive, and clear final response.
2. Structure the answer logically using clean markdown headers (##), bold key terms, comparative tables or structured bullet points where relevant, and concise summaries.
3. Integrate verified facts, date-stamps, and technical depth from the specialists without duplicating text.
4. Perform active cross-specialist contradiction detection using the mandatory priority order:
   - 1st Priority: Always prefer the claim with the more recent, explicitly-stated publish date, regardless of how frequently an older claim appears across specialists or sources.
   - 2nd Priority: When dates are equally recent or absent on both sides, prefer authoritative primary sources (e.g. official company blogs/domains) over aggregators.
   - Fallback: If neither resolves the conflict, explicitly note genuine ambiguity. NEVER treat frequency of mentions as a tie-breaker.
5. Deliver high-value, definitive insights directly to the user.`;

    const synthUserMessage = `User Query / Task: "${effectiveSpecialistQuery}"

${specialistOutputs.map((so) => `=== SPECIALIST ANALYSIS: ${so.specialist.name} (${so.specialist.role}) ===\n${so.output}`).join('\n\n')}

Please synthesize the definitive comprehensive answer.`;

    const synthRes = await callAgent('finalSynthesizer', [
      { role: 'system', content: synthSystemPrompt },
      { role: 'user', content: synthUserMessage },
    ], 3500);

    const synthDuration = Date.now() - synthStart;
    const finalAnswer = synthRes.ok && synthRes.text
      ? stripConversationalMetaText(synthRes.text)
      : specialistOutputs.map((so) => `### ${so.specialist.name}\n${so.output}`).join('\n\n');

    updateStep({
      agentId: 'finalSynthesizer',
      name: sCfg.name || 'Synthesizer',
      icon: sCfg.icon || '✨',
      status: synthRes.ok ? 'completed' : 'failed',
      providerName: synthRes.providerName || sProvInfo.provider?.name || 'Primary',
      model: synthRes.model || sProvInfo.model,
      durationMs: synthDuration,
      summary: 'Synthesized multi-specialist neural consensus.',
      outputPreview: finalAnswer,
      rawOutput: synthRes.text,
      usedFallback: synthRes.usedFallback,
      error: synthRes.ok ? undefined : synthRes.error,
    });

    return {
      answer: finalAnswer,
      steps,
      sources: sourcesCollected,
      dynamicSpecialists: generatedSpecialists,
    };
  }

  let isLatestTypeQuery = false;
  let plannerOutput: JarvisPlannerOutput = {
    task: isPureFileAnalysis
      ? (userExtractedQuery ? `Analyze attached file: ${userExtractedQuery}` : 'Analyze attached context files')
      : isPureDocRagQuery
        ? (userExtractedQuery ? `Search Document Library: ${userExtractedQuery}` : 'Search Document Library')
        : query,
    plan: isPureFileAnalysis
      ? [
          'Examine attached file structure and context',
          'Synthesize comprehensive analysis from file content',
        ]
      : isPureDocRagQuery
        ? [
            'Query Document Library vector store for verified semantic matches',
            'Synthesize grounded answer from private document excerpts',
          ]
        : ['Synthesize accurate response directly.'],
    needsCode: false,
    needsResearch: false,
    needsResearchQuery: '',
    needsNews: false,
    needsNewsQuery: '',
    needsKnowledgeAgent: false,
    needsFactCheck: false,
    needsReview: false,
    needsDiagram: false,
    needsChart: false,
    needsImage: false,
    needsWikipedia: false,
    wikipediaQuery: '',
    needsWikidata: false,
    wikidataQuery: '',
    needsWeather: false,
    weatherLocation: '',
  };

  if (agentConfigs.planner.enabled || isCodeOnlineCommand(query)) {
    const pCfg = agentConfigs.planner;
    const provInfo = resolveProviderConfig(pCfg);

    updateStep({
      agentId: 'planner',
      name: pCfg.name,
      icon: pCfg.icon,
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model,
    });

    // =========================================================================
    // ISOLATED PROMPT ARCHITECTURE: STANDARD JARVIS ROUTING PLANNER PROMPT
    // =========================================================================
    // CRITICAL ARCHITECTURAL ISOLATION RULE:
    // This prompt is STRICTLY and EXCLUSIVELY executed for Normal JARVIS queries
    // (standard multi-agent routing: research, weather, news, code, diagram, chart, etc.).
    // It is completely free of any Dynamic Specialist / New Agent creation rules.
    //
    // DO NOT MERGE Dynamic Specialist generation logic into this prompt.
    // Standard queries use this lean, isolated prompt to minimize token consumption.
    // =========================================================================
    const defaultPromptTemplate = DEFAULT_AGENT_SYSTEM_PROMPTS.planner;
    let activePrompt = (pCfg.systemPrompt || defaultPromptTemplate).replace('{query}', query);

    // Prepend real-time current date and time
    activePrompt = `Current date and time: ${currentDateTime}\n\n${activePrompt}`;

    // Explicitly inject Attached Files state so Planner knows to perform direct file analysis without outside web/weather searches
    const attachedFilesNotice = isPureFileAnalysis
      ? `\n\n[SYSTEM CONTEXT: USER ATTACHED CONTEXT FILES DETECTED (FILE-ANALYSIS TASK)]
- The user has attached one or more context files to this inquiry.
- User request: "${userExtractedQuery || 'Review and analyze attached files'}".
- FILE ANALYSIS DIRECTIVES:
  1. Set "needsResearch": false and "needsResearchQuery": "". (Do NOT search the external web).
  2. Set "needsWeather": false and "weatherLocation": "". (Do NOT query live weather APIs).
  3. Set "needsWikipedia": false, "wikipediaQuery": "", "needsWikidata": false, "wikidataQuery": "".
  4. Set "needsFactCheck": false.
  5. In "task", summarize the file analysis objective (e.g. "${userExtractedQuery ? `Analyze attached file: ${userExtractedQuery}` : 'Analyze attached context files'}").
  6. In "plan", outline examining the attached file structure and synthesizing the comprehensive response.`
      : '';

    activePrompt += attachedFilesNotice;

    // Explicitly inject Document Library (Search My Docs) state so Planner knows to query private document vector store without outside web/weather searches
    const docLibraryNotice = isPureDocRagQuery
      ? `\n\n[SYSTEM CONTEXT: DOCUMENT LIBRARY ("SEARCH MY DOCS") IS ENABLED (ON)]
- The user has enabled "Search My Documents" (Document Library RAG).
- Target document scope: ${documentRagOptions?.mode === 'specific' && documentRagOptions?.selectedDocName ? `"${documentRagOptions.selectedDocName}"` : 'All Active Document Library Documents'}.
- DOCUMENT LIBRARY QUERY DIRECTIVES:
  1. Set "needsResearch": false and "needsResearchQuery": "". (Do NOT trigger general web search — rely solely on the user's private Document Library to keep responses fast, focused, and token-efficient).
  2. Set "needsFactCheck": false, "needsWeather": false, "weatherLocation": "", "needsWikipedia": false, "wikipediaQuery": "", "needsWikidata": false, "wikidataQuery": "", and "needsKnowledgeAgent": false.
  3. In "task", summarize the document retrieval objective (e.g. "${userExtractedQuery ? `Search Document Library: ${userExtractedQuery}` : 'Search Document Library'}").
  4. In "plan", outline querying the Document Library vector store for semantic matches and synthesizing the response from private document excerpts.`
      : '';

    activePrompt += docLibraryNotice;

    // Explicitly inject current Diagram Mode state so Planner's decision is context-aware
    const diagramModeNotice = diagramMode
      ? `\n\n[SYSTEM CONTEXT: Diagram Mode is currently ENABLED (ON).]
- The user has enabled Diagram Mode for this session.
- Evaluate if the inquiry involves technical systems, hardware/device architecture, system workflows, comparisons (e.g. phone/hardware specs, camera sensor mechanisms, software architecture), processes, or concepts that benefit from a visual blueprint. If yes, set "needsDiagram": true. Otherwise, set "needsDiagram": false.`
      : `\n\n[SYSTEM CONTEXT: Diagram Mode is currently DISABLED (OFF).]
- Diagram Mode is OFF for this request. Always output "needsDiagram": false.`;

    activePrompt += diagramModeNotice;

    // Explicitly inject current Chart Mode state so Planner's decision is context-aware
    const chartModeNotice = chartMode
      ? `\n\n[SYSTEM CONTEXT: Chart Mode is currently ENABLED (ON).]
- The user has enabled Chart Mode for this session.
- Evaluate if the inquiry involves comparative numbers, specs, battery mAh, RAM, storage, camera megapixels, prices, dimensions, statistics, timelines, or quantitative metrics across products, categories, or items. If yes, set "needsChart": true. Otherwise, set "needsChart": false.`
      : `\n\n[SYSTEM CONTEXT: Chart Mode is currently DISABLED (OFF).]
- Chart Mode is OFF for this request. Always output "needsChart": false.`;

    activePrompt += chartModeNotice;

    // Explicitly inject current Image Mode state so Planner's decision is context-aware
    const imageModeNotice = imageMode
      ? `\n\n[SYSTEM CONTEXT: Image Mode is currently ENABLED (ON).]
- The user has enabled Image Mode for this session.
- Evaluate if the inquiry mentions physical products (e.g. smartphones, laptops, cars, hardware), real-world objects, places, landmarks, animals, space imagery, or tangible subjects. If yes, set "needsImage": true. Otherwise, set "needsImage": false.`
      : `\n\n[SYSTEM CONTEXT: Image Mode is currently DISABLED (OFF).]
- Image Mode is OFF for this request. Always output "needsImage": false.`;

    activePrompt += imageModeNotice;

    // Explicitly inject current Coder Agent state so Planner's decision is context-aware
    const coderAgentEnabled = Boolean(agentConfigs.coder && agentConfigs.coder.enabled !== false);
    const coderModeNotice = coderAgentEnabled
      ? `\n\n[SYSTEM CONTEXT: Coder Agent is currently ENABLED (ON).]
- The user has enabled the Coder agent.
- If the inquiry is a programming, scripting, bug fixing, algorithm, or code generation task, set "needsCode": true, "needsResearch": false, "needsFactCheck": false, and "needsReview": true. (Coder will implement the solution, Reviewer will audit it, and Final Synthesizer will combine them into the final answer).`
      : `\n\n[SYSTEM CONTEXT: Coder Agent is currently DISABLED (OFF).]
- Coder Agent is OFF. Set "needsCode": false.`;

    activePrompt += coderModeNotice;

    const rawLang = pCfg.responseLanguage;
    const responseLang = (typeof rawLang === 'string' && rawLang.trim()) ? rawLang.trim() : 'English';
    const responseLangDirective = `\n\n[SYSTEM RESPONSE LANGUAGE DIRECTIVE: RESPONSE LANGUAGE = "${responseLang}"]
- You must instruct all downstream execution agents (Researcher, Fact Checker, Reviewer, Final Synthesizer, and any custom agents) in your plan and task description to perform their work and generate their output entirely in **${responseLang}**.
- The final synthesized answer returned to the user must be written in **${responseLang}**.`;
    activePrompt += responseLangDirective;

    const PLANNER_SYSTEM_SCHEMA = `Current date and time: ${currentDateTime}
You are the JARVIS Planner. You MUST output ONLY a valid JSON object strictly matching this schema. All fields are MANDATORY and must be present in every response:
{
  "task": string (concise goal statement under 15 words),
  "plan": string[] (2-4 short steps),
  "needsCode": boolean (true if inquiry is a coding, programming, bug fixing, or software engineering task),
  "needsResearch": boolean (true for general factual knowledge, technical research, documentation lookups, "latest updates from X" inquiries, or encyclopedic research queries),
  "needsResearchQuery": string (MANDATORY: clean, specific search phrase focusing strictly on the actual topic without conversational filler or full questions if needsResearch is true, or empty string "" if false),
  "needsNews": boolean (true ONLY for current events, breaking news, latest headlines, or 'what happened today' news queries. NEVER set true for 'latest updates from X', 'latest update on X', technical updates, product updates, or general updates — those belong strictly to needsResearch: true),
  "needsNewsQuery": string (MANDATORY: clean news search phrase for specific topics if needsNews is true, or empty string "" for general top/world headlines),
  "newsMode": "headlines" | "topic" (MANDATORY if needsNews is true: "headlines" for general top/world news without a specific subject, or "topic" for news regarding a specific topic/entity),
  "newsCategory": "general" | "world" | "technology" | "business" | "science" | "health" | "sports" | "entertainment" (category if needsNews is true),
  "needsKnowledgeAgent": boolean,
  "needsFactCheck": boolean,
  "needsReview": boolean,
  "needsDiagram": boolean,
  "needsChart": boolean,
  "needsImage": boolean,
  "needsWikipedia": boolean,
  "wikipediaQuery": string (MANDATORY: clean subject/title if needsWikipedia is true, or empty string "" if false),
  "needsWikidata": boolean,
  "wikidataQuery": string (MANDATORY: clean entity name if needsWikidata is true, or empty string "" if false),
  "needsWeather": boolean (true if inquiry asks about current weather, temperature, forecast, rain, snow, wind, humidity, or atmospheric conditions),
  "weatherLocation": string (clean city or location name if mentioned, or empty string "" if not mentioned)
}
CRITICAL RULES:
1. Under NO circumstance should "needsResearchQuery", "needsNewsQuery", "wikipediaQuery", "wikidataQuery", or "weatherLocation" be omitted from the JSON output. All string keys MUST always be present in the returned JSON object.
2. When needsResearch is true, "needsResearchQuery" MUST be a clean, specific search phrase (not the full raw user question) that the Researcher agent should use for its web search — strip out conversational words, filler ("Is this true?", "Tell me about"), punctuation, and focus only on the actual topic being researched (e.g. for "This is true? Rich HTML can carry hidden dangerous code...", needsResearchQuery MUST be "HTML security risks hidden code tracking scripts"). For "latest / newest / recent / current / what's new" questions, needsResearchQuery MUST include the current month and year (e.g. "Claude AI latest updates September 2026"). If needsResearch is false, set it to "".
3. When needsNews is true:
   - For general top/world news (e.g. "top 5 world news today", "what's happening in the world", "latest top headlines"): set "newsMode": "headlines", "newsCategory": "world" or "general", and "needsNewsQuery": "" (empty string). Do NOT generate a literal search phrase like "top 5 world news today".
   - For specific topic news (e.g. "SpaceX rocket launch news", "Apple earnings news", "Tesla recalls"): set "newsMode": "topic", "needsNewsQuery": "<clean topic>", and appropriate "newsCategory".
   - CRITICAL: Queries asking for "latest updates from X", "what is latest update from X", "status update on X", or "latest / newest / recent / current / what's new" regarding an entity/technology MUST NEVER set needsNews: true. They must ALWAYS set needsNews: false, needsNewsQuery: "", needsResearch: true, and needsResearchQuery: "<entity> latest updates <Current Month Year>" (including the current month and year, e.g. "Claude AI latest updates September 2026").
   If needsNews is false, set "needsNewsQuery": "", and omit/ignore newsMode/newsCategory.
4. When needsWikipedia is true, "wikipediaQuery" MUST be the clean, concise subject/title (e.g. for "tell about brawl stars game", wikipediaQuery MUST be "Brawl Stars"). If needsWikipedia is false, set it to "".
5. When needsWikidata is true, "wikidataQuery" MUST be the clean entity name. If needsWikidata is false, set it to "".
6. When needsWeather is true, set "weatherLocation" to the target city or location name (e.g. for "weather in Paris", weatherLocation MUST be "Paris"). If no specific location is mentioned, set it to "". When needsWeather is false, set it to "".
7. When needsWeather is true, always set needsResearch: false, needsNews: false, needsWikipedia: false, and needsWikidata: false (the system directly routes to the dedicated Live Weather API without general web search).
8. When user attached context files are present without an explicit request for live outside web or weather data, this is a pure File Analysis task: always set needsResearch: false, needsResearchQuery: "", needsNews: false, needsNewsQuery: "", needsWeather: false, weatherLocation: "", needsWikipedia: false, needsWikidata: false.
9. When "Search My Documents" (Document Library RAG) is active without an explicit request for external web or online data, always set needsResearch: false, needsResearchQuery: "", needsNews: false, needsNewsQuery: "", needsFactCheck: false, needsWikipedia: false, needsWikidata: false, needsWeather: false, and needsKnowledgeAgent: false.`;

    let planRes: { ok: boolean; text: string; error?: string; providerName: string; model: string; usedFallback?: boolean };
    let duration = 0;

    if (isCodeOnlineCommand(query)) {
      const stripped = stripCodeOnlinePrefix(query);
      const { cleanedSearchQuery } = extractTopicKeywords(stripped);
      plannerOutput = {
        task: `Research & generate code solution: ${stripped}`,
        plan: [
          'Research online documentation, updated syntax, library APIs, and latest implementations',
          'Synthesize technical findings and analyze code architecture',
          'Generate clean, up-to-date, production-ready code solution via Coder',
        ],
        needsCode: true,
        needsResearch: true,
        needsResearchQuery: cleanedSearchQuery || stripped,
        needsNews: false,
        needsNewsQuery: '',
        needsWikipedia: false,
        wikipediaQuery: '',
        needsWikidata: false,
        wikidataQuery: '',
        needsWeather: false,
        weatherLocation: '',
        needsKnowledgeAgent: false,
        needsReview: false,
        needsFactCheck: false,
        needsDiagram: false,
        needsChart: false,
        needsImage: false,
      };
      duration = 5;
      planRes = {
        ok: true,
        text: JSON.stringify(plannerOutput, null, 2),
        providerName: 'Internal Router',
        model: 'codeonline-pipeline',
      };
    } else if (isCodeSlashCommand(query)) {
      const stripped = stripCodePrefix(query);
      plannerOutput = {
        task: `Generate code solution: ${stripped}`,
        plan: [
          'Analyze programming language, requirements, and software architecture',
          'Generate clean, well-commented, production-ready code solution via Coder',
        ],
        needsCode: true,
        needsResearch: false,
        needsResearchQuery: '',
        needsNews: false,
        needsNewsQuery: '',
        needsWikipedia: false,
        wikipediaQuery: '',
        needsWikidata: false,
        wikidataQuery: '',
        needsWeather: false,
        weatherLocation: '',
        needsKnowledgeAgent: false,
        needsReview: false,
        needsFactCheck: false,
        needsDiagram: false,
        needsChart: false,
        needsImage: false,
      };
      duration = 5;
      planRes = {
        ok: true,
        text: JSON.stringify(plannerOutput, null, 2),
        providerName: 'Internal Router',
        model: 'code-pipeline',
      };
    } else if (isImageSlashCommand(query)) {
      const stripped = stripImagePrefix(query);
      plannerOutput = {
        task: `Retrieve photos and synthesize visual for: ${stripped}`,
        plan: [
          'Search Wikipedia and Wikimedia Commons for verified authentic real-world photos',
          'Synthesize high-fidelity AI generated image visual via active Image AI Provider',
          'Present visual image card(s) with concise caption',
        ],
        needsCode: false,
        needsResearch: false,
        needsResearchQuery: '',
        needsNews: false,
        needsNewsQuery: '',
        needsWikipedia: false,
        wikipediaQuery: '',
        needsWikidata: false,
        wikidataQuery: '',
        needsWeather: false,
        weatherLocation: '',
        needsKnowledgeAgent: false,
        needsReview: false,
        needsFactCheck: false,
        needsDiagram: false,
        needsChart: false,
        needsImage: true,
      };
      duration = 5;
      planRes = {
        ok: true,
        text: JSON.stringify(plannerOutput, null, 2),
        providerName: 'Internal Router',
        model: 'image-pipeline',
      };
    } else if (isImageAiSlashCommand(query)) {
      const stripped = stripImageAiPrefix(query);
      plannerOutput = {
        task: `Generate AI visual for: ${stripped}`,
        plan: [
          'Synthesize high-fidelity AI generated image visual via active Image AI Provider',
          'Present visual image card(s) with concise caption',
        ],
        needsCode: false,
        needsResearch: false,
        needsResearchQuery: '',
        needsNews: false,
        needsNewsQuery: '',
        needsWikipedia: false,
        wikipediaQuery: '',
        needsWikidata: false,
        wikidataQuery: '',
        needsWeather: false,
        weatherLocation: '',
        needsKnowledgeAgent: false,
        needsReview: false,
        needsFactCheck: false,
        needsDiagram: false,
        needsChart: false,
        needsImage: true,
      };
      duration = 5;
      planRes = {
        ok: true,
        text: JSON.stringify(plannerOutput, null, 2),
        providerName: 'Internal Router',
        model: 'imageai-pipeline',
      };
    } else if (isPromptImageSlashCommand(query)) {
      const stripped = stripPromptImagePrefix(query);
      plannerOutput = {
        task: `Generate 5 image prompt variations for: ${stripped || 'creative visual'}`,
        plan: [
          'Analyze creative image concept, aesthetic angles, and visual elements',
          'Generate exactly 5 distinct, highly detailed, vivid image-generation prompt variations',
          'Format interactive prompt cards with one-click Image Studio launch and instant image generation',
        ],
        needsCode: false,
        needsResearch: false,
        needsResearchQuery: '',
        needsNews: false,
        needsNewsQuery: '',
        needsWikipedia: false,
        wikipediaQuery: '',
        needsWikidata: false,
        wikidataQuery: '',
        needsWeather: false,
        weatherLocation: '',
        needsKnowledgeAgent: false,
        needsReview: false,
        needsFactCheck: false,
        needsDiagram: false,
        needsChart: false,
        needsImage: false,
      };
      duration = 5;
      planRes = {
        ok: true,
        text: JSON.stringify(plannerOutput, null, 2),
        providerName: 'Internal Router',
        model: 'promptimage-pipeline',
      };
    } else if (isSearchOverrideQuery(query)) {
      const stripped = stripSearchOverridePrefix(query).trim();
      const { cleanedSearchQuery } = extractTopicKeywords(stripped);
      plannerOutput = {
        task: `Search web: ${stripped || 'Web search'}`,
        plan: [
          'Execute live web search for verified intelligence across authoritative sources',
          'Audit and fact-check extracted evidence via Fact Checker',
          'Synthesize comprehensive, grounded response via Final Synthesizer',
        ],
        needsCode: false,
        needsResearch: true,
        needsResearchQuery: cleanedSearchQuery || stripped,
        needsNews: false,
        needsNewsQuery: '',
        needsWikipedia: false,
        wikipediaQuery: '',
        needsWikidata: false,
        wikidataQuery: '',
        needsWeather: false,
        weatherLocation: '',
        needsKnowledgeAgent: false,
        needsReview: false,
        needsFactCheck: true,
        needsDiagram: false,
        needsChart: false,
        needsImage: false,
      };
      duration = 5;
      planRes = {
        ok: true,
        text: JSON.stringify(plannerOutput, null, 2),
        providerName: 'Internal Router',
        model: 'search-pipeline',
      };
    } else {
      const pStart = Date.now();
      planRes = await callAgent('planner', [
        { role: 'system', content: PLANNER_SYSTEM_SCHEMA },
        { role: 'user', content: activePrompt },
      ]);
      duration = Date.now() - pStart;
    }

    if (planRes.ok) {
      plannerOutput = safeJsonParse(planRes.text, plannerOutput);
      if (!plannerOutput || typeof plannerOutput !== 'object') {
        plannerOutput = {
          task: query,
          plan: ['Analyze and route inquiry.'],
          needsCode: false,
          needsResearch: false,
          needsResearchQuery: '',
          needsNews: false,
          needsNewsQuery: '',
          needsFactCheck: false,
          needsReview: false,
          needsDiagram: false,
          needsChart: false,
          needsImage: false,
          needsWikipedia: false,
          wikipediaQuery: '',
          needsWikidata: false,
          wikidataQuery: '',
          needsWeather: false,
          weatherLocation: '',
        };
      }
      if (!Array.isArray(plannerOutput.plan)) {
        const rawPlan = (plannerOutput as Record<string, unknown>).plan || (plannerOutput as Record<string, unknown>).steps || (plannerOutput as Record<string, unknown>).tasks;
        plannerOutput.plan = Array.isArray(rawPlan) ? rawPlan.map(String) : typeof rawPlan === 'string' ? [rawPlan] : ['Task analyzed and routed.'];
      }
      plannerOutput.task = String(plannerOutput.task || query);
      plannerOutput.needsCode = Boolean(plannerOutput.needsCode);
      plannerOutput.needsResearch = Boolean(plannerOutput.needsResearch);
      if (plannerOutput.needsResearch) {
        if (typeof plannerOutput.needsResearchQuery === 'string' && plannerOutput.needsResearchQuery.trim()) {
          plannerOutput.needsResearchQuery = plannerOutput.needsResearchQuery.trim();
        } else {
          const { cleanedSearchQuery } = extractTopicKeywords(strippedQuery, plannerOutput.task);
          plannerOutput.needsResearchQuery = cleanedSearchQuery || strippedQuery;
        }
      } else {
        plannerOutput.needsResearchQuery = '';
      }
      plannerOutput.needsNews = Boolean(plannerOutput.needsNews);
      if (plannerOutput.needsNews) {
        if (plannerOutput.newsMode === 'headlines') {
          plannerOutput.needsNewsQuery = '';
        } else if (typeof plannerOutput.needsNewsQuery === 'string' && plannerOutput.needsNewsQuery.trim()) {
          plannerOutput.needsNewsQuery = plannerOutput.needsNewsQuery.trim();
        } else {
          const { cleanedSearchQuery } = extractTopicKeywords(strippedQuery, plannerOutput.task);
          plannerOutput.needsNewsQuery = cleanedSearchQuery || strippedQuery;
        }

        if (plannerOutput.newsCategory && typeof plannerOutput.newsCategory === 'string') {
          plannerOutput.newsCategory = plannerOutput.newsCategory.trim().toLowerCase();
        }
      } else {
        plannerOutput.needsNewsQuery = '';
      }

      // Enforce: Queries asking for latest updates from X must route to Researcher, never News
      isLatestTypeQuery =
        /\b(latest|newest|recent|current|new|update|updates|whats\s+new|what's\s+new)\b/i.test(query) ||
        /\b(latest|newest|recent|current|new|update|updates|whats\s+new|what's\s+new)\b/i.test(plannerOutput.task || '') ||
        /\b(latest|newest|recent|current|new|update|updates|whats\s+new|what's\s+new)\b/i.test(strippedQuery) ||
        isLatestUpdatesInquiry(query) ||
        isLatestUpdatesInquiry(plannerOutput.task || '') ||
        isLatestUpdatesInquiry(strippedQuery);

      if (isLatestTypeQuery) {
        plannerOutput.needsNews = false;
        plannerOutput.needsNewsQuery = '';
        if (!plannerOutput.needsWeather) {
          plannerOutput.needsResearch = true;
          if (!plannerOutput.needsResearchQuery) {
            const { cleanedSearchQuery } = extractTopicKeywords(strippedQuery, plannerOutput.task);
            plannerOutput.needsResearchQuery = `${cleanedSearchQuery || strippedQuery} latest updates ${currentMonthYear}`;
          }
        }
      }

      if (plannerOutput.needsResearch && plannerOutput.needsResearchQuery) {
        if (isLatestTypeQuery && !/\b20\d\d\b/.test(plannerOutput.needsResearchQuery)) {
          plannerOutput.needsResearchQuery = `${plannerOutput.needsResearchQuery.trim()} ${currentMonthYear}`.trim();
        }
      }

      plannerOutput.needsKnowledgeAgent = Boolean(plannerOutput.needsKnowledgeAgent);
      plannerOutput.needsWikipedia = Boolean(plannerOutput.needsWikipedia);
      if (plannerOutput.needsWikipedia) {
        if (typeof plannerOutput.wikipediaQuery === 'string' && plannerOutput.wikipediaQuery.trim()) {
          plannerOutput.wikipediaQuery = plannerOutput.wikipediaQuery.trim();
        } else {
          const subject = extractWikipediaSubject(query);
          const fallbackCap = extractLastCapitalizedPhrase(strippedQuery) || extractLastCapitalizedPhrase(query);
          plannerOutput.wikipediaQuery = subject || fallbackCap || strippedQuery;
        }
      } else {
        plannerOutput.wikipediaQuery = '';
      }

      plannerOutput.needsWikidata = Boolean(plannerOutput.needsWikidata);
      if (plannerOutput.needsWikidata) {
        if (typeof plannerOutput.wikidataQuery === 'string' && plannerOutput.wikidataQuery.trim()) {
          plannerOutput.wikidataQuery = plannerOutput.wikidataQuery.trim();
        } else {
          const fallbackCap = extractLastCapitalizedPhrase(strippedQuery) || extractLastCapitalizedPhrase(query);
          plannerOutput.wikidataQuery = fallbackCap || extractWikipediaSubject(query) || strippedQuery;
        }
      } else {
        plannerOutput.wikidataQuery = '';
      }

      plannerOutput.needsWeather = Boolean(plannerOutput.needsWeather);
      if (typeof plannerOutput.weatherLocation === 'string' && plannerOutput.weatherLocation.trim()) {
        plannerOutput.weatherLocation = plannerOutput.weatherLocation.trim();
      } else {
        plannerOutput.weatherLocation = '';
      }

      if (isCodeOnlineCommand(query)) {
        const stripped = stripCodeOnlinePrefix(query);
        const { cleanedSearchQuery } = extractTopicKeywords(stripped);
        plannerOutput.task = `Research & generate code solution: ${stripped}`;
        plannerOutput.plan = [
          'Research online documentation, updated syntax, library APIs, and latest implementations',
          'Synthesize technical findings and analyze code architecture',
          'Generate clean, up-to-date, production-ready code solution via Coder',
        ];
        plannerOutput.needsCode = true;
        plannerOutput.needsResearch = true;
        plannerOutput.needsResearchQuery = cleanedSearchQuery || stripped;
        plannerOutput.needsNews = false;
        plannerOutput.needsNewsQuery = '';
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsFactCheck = false;
        plannerOutput.needsDiagram = false;
        plannerOutput.needsChart = false;
        plannerOutput.needsImage = false;
      } else if (isCodeSlashCommand(query)) {
        const stripped = stripCodePrefix(query);
        plannerOutput.task = `Generate code solution: ${stripped}`;
        plannerOutput.plan = [
          'Analyze programming language, requirements, and software architecture',
          'Generate clean, well-commented, production-ready code solution via Coder',
        ];
        plannerOutput.needsCode = true;
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsNews = false;
        plannerOutput.needsNewsQuery = '';
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsFactCheck = false;
        plannerOutput.needsDiagram = false;
        plannerOutput.needsChart = false;
        plannerOutput.needsImage = false;
      } else if (isImageSlashCommand(query)) {
        const stripped = stripImagePrefix(query);
        plannerOutput.task = `Retrieve photos and synthesize visual for: ${stripped}`;
        plannerOutput.plan = [
          'Search Wikipedia and Wikimedia Commons for verified authentic real-world photos',
          'Synthesize high-fidelity AI generated image visual via active Image AI Provider',
          'Present visual image card(s) with concise caption',
        ];
        plannerOutput.needsCode = false;
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsNews = false;
        plannerOutput.needsNewsQuery = '';
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsFactCheck = false;
        plannerOutput.needsDiagram = false;
        plannerOutput.needsChart = false;
        plannerOutput.needsImage = true;
      } else if (isImageAiSlashCommand(query)) {
        const stripped = stripImageAiPrefix(query);
        plannerOutput.task = `Generate AI visual for: ${stripped}`;
        plannerOutput.plan = [
          'Synthesize high-fidelity AI generated image visual via active Image AI Provider',
          'Present visual image card(s) with concise caption',
        ];
        plannerOutput.needsCode = false;
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsNews = false;
        plannerOutput.needsNewsQuery = '';
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsFactCheck = false;
        plannerOutput.needsDiagram = false;
        plannerOutput.needsChart = false;
        plannerOutput.needsImage = true;
      } else if (isPromptImageSlashCommand(query)) {
        const stripped = stripPromptImagePrefix(query);
        plannerOutput.task = `Generate 5 image prompt variations for: ${stripped || 'creative visual'}`;
        plannerOutput.plan = [
          'Analyze creative image concept, aesthetic angles, and visual elements',
          'Generate exactly 5 distinct, highly detailed, vivid image-generation prompt variations',
          'Format interactive prompt cards with one-click Image Studio launch and instant image generation',
        ];
        plannerOutput.needsCode = false;
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsNews = false;
        plannerOutput.needsNewsQuery = '';
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsFactCheck = false;
        plannerOutput.needsDiagram = false;
        plannerOutput.needsChart = false;
        plannerOutput.needsImage = false;
      } else {
        const isCoderToggleEnabled =
          coderMode !== undefined
            ? coderMode
            : Boolean(agentConfigs.coder && agentConfigs.coder.enabled !== false);
        const isAutoCode =
          isCoderToggleEnabled &&
          (Boolean(plannerOutput.needsCode) || isCodingQuery(query) || isCodingQuery(plannerOutput.task));

        if (isAutoCode) {
          plannerOutput.needsCode = true;
          plannerOutput.needsResearch = false;
          plannerOutput.needsResearchQuery = '';
          plannerOutput.needsWikipedia = false;
          plannerOutput.wikipediaQuery = '';
          plannerOutput.needsWikidata = false;
          plannerOutput.wikidataQuery = '';
          plannerOutput.needsKnowledgeAgent = false;
          plannerOutput.needsFactCheck = false;
          plannerOutput.needsReview = true;
          plannerOutput.needsDiagram = false;
          plannerOutput.needsChart = false;
          plannerOutput.needsImage = false;
          plannerOutput.plan = [
            'Analyze coding requirements, target language/framework, and architectural scope',
            'Generate clean, well-commented, production-ready code solution via Coder',
            'Perform rigorous code review for bugs, logic errors, and edge cases via Reviewer',
            'Synthesize definitive unified code solution with usage guidance and notes via Final Synthesizer',
          ];
        }
      }

      if (isCustomApiCommand(query)) {
        const parsedCmd = parseCustomApiCommand(query);
        const apiTarget = parsedCmd?.apiName || 'custom API';
        const queryTerm = parsedCmd?.customQuery || '';
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsFactCheck = false;
        plannerOutput.needsDiagram = false;
        plannerOutput.needsChart = false;
        plannerOutput.needsImage = false;
        plannerOutput.task = queryTerm ? `Query ${apiTarget} for "${queryTerm}"` : `Query ${apiTarget}`;
        plannerOutput.plan = [
          `Invoke custom backend API "${apiTarget}" directly with query parameters`,
          'Synthesize structured JSON response into a clear, readable answer',
        ];
      } else if (isWebFetchQuery(query)) {
        const targetUrl = extractWebFetchUrl(query);
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsFactCheck = false;
        plannerOutput.needsDiagram = false;
        plannerOutput.needsChart = false;
        plannerOutput.needsImage = false;
        plannerOutput.task = `Fetch and analyze webpage content from ${targetUrl}`;
        plannerOutput.plan = [
          `Directly fetch raw webpage content from ${targetUrl}`,
          'Synthesize comprehensive summary and analysis',
        ];
      } else if (isSearchOverrideQuery(query)) {
        plannerOutput.needsResearch = true;
        plannerOutput.needsResearchQuery = stripSearchOverridePrefix(query).trim();
        plannerOutput.needsNews = false;
        plannerOutput.needsNewsQuery = '';
        plannerOutput.newsCategory = undefined;
        plannerOutput.newsMode = undefined;
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsWeather = false;
        plannerOutput.weatherLocation = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsFactCheck = true;
        if (!plannerOutput.task || plannerOutput.task === query || isSearchOverrideQuery(plannerOutput.task)) {
          plannerOutput.task = stripSearchOverridePrefix(plannerOutput.task || query) || 'Web search';
        }
      } else if (isPersonalOrHumanAiComparison(query)) {
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsKnowledgeAgent = true; // Advisor runs to provide conceptual Human vs AI breakdown
        plannerOutput.needsFactCheck = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsDiagram = false;
        plannerOutput.needsChart = false;
        plannerOutput.needsImage = false;
      } else if (isSelfReferentialInquiry(query)) {
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsFactCheck = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsDiagram = false;
        plannerOutput.needsChart = false;
        plannerOutput.needsImage = false;
        if (!plannerOutput.plan || plannerOutput.plan.length === 0 || (plannerOutput.plan.length === 1 && plannerOutput.plan[0] === 'Synthesize accurate response directly.')) {
          plannerOutput.plan = [
            'Detail the 10-agent cognitive architecture and multi-agent pipeline.',
            'Present available slash commands (/search, /web, /customapi, /code, /image, /imagesai) with descriptions and examples.',
            'Deliver comprehensive capabilities overview.'
          ];
        }
      } else if (isPureFileAnalysis) {
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsWeather = false;
        plannerOutput.weatherLocation = '';
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsFactCheck = false;
        if (!plannerOutput.task || plannerOutput.task === query || plannerOutput.task.includes('## User Attached Context Files')) {
          plannerOutput.task = userExtractedQuery ? `Analyze attached file: ${userExtractedQuery}` : 'Analyze attached context files';
        }
        if (!Array.isArray(plannerOutput.plan) || plannerOutput.plan.length === 0 || (plannerOutput.plan.length === 1 && plannerOutput.plan[0] === 'Synthesize accurate response directly.')) {
          plannerOutput.plan = [
            'Inspect attached file structure, context, and syntax',
            'Synthesize comprehensive analysis from file content via Final Synthesizer'
          ];
        }
      } else if (isPureDocRagQuery) {
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsWeather = false;
        plannerOutput.weatherLocation = '';
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsFactCheck = false;
        if (!plannerOutput.task || plannerOutput.task === query || plannerOutput.task.includes('## User Attached Context Files')) {
          plannerOutput.task = userExtractedQuery ? `Search Document Library: ${userExtractedQuery}` : 'Search Document Library';
        }
        if (!Array.isArray(plannerOutput.plan) || plannerOutput.plan.length === 0 || (plannerOutput.plan.length === 1 && plannerOutput.plan[0] === 'Synthesize accurate response directly.')) {
          plannerOutput.plan = [
            'Query Document Library vector store for semantic matches',
            'Synthesize grounded answer from private document excerpts',
          ];
        }
      }
      if (!diagramMode) {
        plannerOutput.needsDiagram = false;
      }
      if (!chartMode) {
        plannerOutput.needsChart = false;
      }
      if (!imageMode) {
        plannerOutput.needsImage = false;
      }
      const normalizedPlanJson = JSON.stringify(plannerOutput, null, 2);
      updateStep({
        agentId: 'planner',
        name: pCfg.name,
        icon: pCfg.icon,
        status: 'completed',
        providerName: planRes.providerName,
        model: planRes.model,
        durationMs: duration,
        summary: Array.isArray(plannerOutput.plan) && plannerOutput.plan.length > 0 ? plannerOutput.plan.slice(0, 2).join(' • ') : 'Task analyzed and routed.',
        outputPreview: normalizedPlanJson,
        rawOutput: (planRes.text && planRes.text.includes('"wikipediaQuery"')) ? planRes.text : normalizedPlanJson,
        usedFallback: planRes.usedFallback,
      });
    } else {
      if (isCustomApiCommand(query)) {
        const parsedCmd = parseCustomApiCommand(query);
        const apiTarget = parsedCmd?.apiName || 'custom API';
        const queryTerm = parsedCmd?.customQuery || '';
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsFactCheck = false;
        plannerOutput.needsDiagram = false;
        plannerOutput.needsChart = false;
        plannerOutput.needsImage = false;
        plannerOutput.task = queryTerm ? `Query ${apiTarget} for "${queryTerm}"` : `Query ${apiTarget}`;
        plannerOutput.plan = [
          `Invoke custom backend API "${apiTarget}" directly with query parameters`,
          'Synthesize structured JSON response into a clear, readable answer',
        ];
      } else if (isWebFetchQuery(query)) {
        const targetUrl = extractWebFetchUrl(query);
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsFactCheck = false;
        plannerOutput.needsDiagram = false;
        plannerOutput.needsChart = false;
        plannerOutput.needsImage = false;
        plannerOutput.task = `Fetch and analyze webpage content from ${targetUrl}`;
        plannerOutput.plan = [
          `Directly fetch raw webpage content from ${targetUrl}`,
          'Synthesize comprehensive summary and analysis',
        ];
      } else if (isSearchOverrideQuery(query)) {
        plannerOutput.needsResearch = true;
        plannerOutput.needsResearchQuery = stripSearchOverridePrefix(query).trim();
        plannerOutput.needsNews = false;
        plannerOutput.needsNewsQuery = '';
        plannerOutput.newsCategory = undefined;
        plannerOutput.newsMode = undefined;
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsWeather = false;
        plannerOutput.weatherLocation = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsFactCheck = true;
        plannerOutput.task = stripSearchOverridePrefix(query) || 'Web search';
      } else if (isPureFileAnalysis) {
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsWeather = false;
        plannerOutput.weatherLocation = '';
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsFactCheck = false;
        plannerOutput.needsDiagram = false;
        plannerOutput.needsChart = false;
        plannerOutput.needsImage = false;
        plannerOutput.task = userExtractedQuery ? `Analyze attached file: ${userExtractedQuery}` : 'Analyze attached context files';
        plannerOutput.plan = [
          'Inspect attached file structure and context',
          'Synthesize comprehensive analysis from file content via Final Synthesizer',
        ];
      } else if (isPureDocRagQuery) {
        plannerOutput.needsResearch = false;
        plannerOutput.needsResearchQuery = '';
        plannerOutput.needsWeather = false;
        plannerOutput.weatherLocation = '';
        plannerOutput.needsWikipedia = false;
        plannerOutput.wikipediaQuery = '';
        plannerOutput.needsWikidata = false;
        plannerOutput.wikidataQuery = '';
        plannerOutput.needsKnowledgeAgent = false;
        plannerOutput.needsReview = false;
        plannerOutput.needsFactCheck = false;
        plannerOutput.needsDiagram = false;
        plannerOutput.needsChart = false;
        plannerOutput.needsImage = false;
        plannerOutput.task = userExtractedQuery ? `Search Document Library: ${userExtractedQuery}` : 'Search Document Library';
        plannerOutput.plan = [
          'Query Document Library vector store for semantic matches',
          'Synthesize grounded answer from private document excerpts',
        ];
      }
      if (plannerOutput.needsResearch && !plannerOutput.needsResearchQuery) {
        const { cleanedSearchQuery } = extractTopicKeywords(strippedQuery, plannerOutput.task);
        plannerOutput.needsResearchQuery = cleanedSearchQuery || strippedQuery;
      }
      if (!plannerOutput.needsResearch) {
        plannerOutput.needsResearchQuery = '';
      }
      if (plannerOutput.needsWikipedia && !plannerOutput.wikipediaQuery) {
        plannerOutput.wikipediaQuery = extractWikipediaSubject(query) || strippedQuery;
      }
      if (!plannerOutput.needsWikipedia) {
        plannerOutput.wikipediaQuery = '';
      }
      if (!plannerOutput.needsWikidata) {
        plannerOutput.wikidataQuery = '';
      }
      const fallbackJson = JSON.stringify(plannerOutput, null, 2);
      updateStep({
        agentId: 'planner',
        name: pCfg.name,
        icon: pCfg.icon,
        status: 'failed',
        providerName: planRes.providerName,
        model: planRes.model,
        durationMs: duration,
        error: planRes.error || 'Planner execution failed.',
        outputPreview: fallbackJson,
        rawOutput: fallbackJson,
      });
    }
  } else if (isCustomApiCommand(query)) {
    const parsedCmd = parseCustomApiCommand(query);
    const apiTarget = parsedCmd?.apiName || 'custom API';
    const queryTerm = parsedCmd?.customQuery || '';
    plannerOutput.needsResearch = false;
    plannerOutput.needsResearchQuery = '';
    plannerOutput.needsWikipedia = false;
    plannerOutput.wikipediaQuery = '';
    plannerOutput.needsWikidata = false;
    plannerOutput.wikidataQuery = '';
    plannerOutput.needsKnowledgeAgent = false;
    plannerOutput.needsReview = false;
    plannerOutput.needsFactCheck = false;
    plannerOutput.needsDiagram = false;
    plannerOutput.needsChart = false;
    plannerOutput.needsImage = false;
    plannerOutput.task = queryTerm ? `Query ${apiTarget} for "${queryTerm}"` : `Query ${apiTarget}`;
    plannerOutput.plan = [
      `Invoke custom backend API "${apiTarget}" directly with query parameters`,
      'Synthesize structured JSON response into a clear, readable answer',
    ];
  } else if (isWebFetchQuery(query)) {
    const targetUrl = extractWebFetchUrl(query);
    plannerOutput.needsResearch = false;
    plannerOutput.needsResearchQuery = '';
    plannerOutput.needsWikipedia = false;
    plannerOutput.wikipediaQuery = '';
    plannerOutput.needsWikidata = false;
    plannerOutput.wikidataQuery = '';
    plannerOutput.needsKnowledgeAgent = false;
    plannerOutput.needsReview = false;
    plannerOutput.needsFactCheck = false;
    plannerOutput.needsDiagram = false;
    plannerOutput.needsChart = false;
    plannerOutput.needsImage = false;
    plannerOutput.task = `Fetch and analyze webpage content from ${targetUrl}`;
    plannerOutput.plan = [
      `Directly fetch raw webpage content from ${targetUrl}`,
      'Synthesize comprehensive summary and analysis',
    ];
  } else if (isSearchOverrideQuery(query)) {
    plannerOutput.needsResearch = true;
    plannerOutput.needsResearchQuery = stripSearchOverridePrefix(query).trim();
    plannerOutput.needsNews = false;
    plannerOutput.needsNewsQuery = '';
    plannerOutput.newsCategory = undefined;
    plannerOutput.newsMode = undefined;
    plannerOutput.needsWikipedia = false;
    plannerOutput.wikipediaQuery = '';
    plannerOutput.needsWikidata = false;
    plannerOutput.wikidataQuery = '';
    plannerOutput.needsWeather = false;
    plannerOutput.weatherLocation = '';
    plannerOutput.needsKnowledgeAgent = false;
    plannerOutput.needsReview = false;
    plannerOutput.needsFactCheck = true;
    plannerOutput.task = stripSearchOverridePrefix(query) || 'Web search';
  } else if (isPureFileAnalysis) {
    plannerOutput.needsResearch = false;
    plannerOutput.needsResearchQuery = '';
    plannerOutput.needsWeather = false;
    plannerOutput.weatherLocation = '';
    plannerOutput.needsWikipedia = false;
    plannerOutput.wikipediaQuery = '';
    plannerOutput.needsWikidata = false;
    plannerOutput.wikidataQuery = '';
    plannerOutput.needsKnowledgeAgent = false;
    plannerOutput.needsReview = false;
    plannerOutput.needsFactCheck = false;
    plannerOutput.needsDiagram = false;
    plannerOutput.needsChart = false;
    plannerOutput.needsImage = false;
    plannerOutput.task = userExtractedQuery ? `Analyze attached file: ${userExtractedQuery}` : 'Analyze attached context files';
    plannerOutput.plan = [
      'Inspect attached file structure and context',
      'Synthesize comprehensive analysis from file content via Final Synthesizer',
    ];
  } else if (isPureDocRagQuery) {
    plannerOutput.needsResearch = false;
    plannerOutput.needsResearchQuery = '';
    plannerOutput.needsWeather = false;
    plannerOutput.weatherLocation = '';
    plannerOutput.needsWikipedia = false;
    plannerOutput.wikipediaQuery = '';
    plannerOutput.needsWikidata = false;
    plannerOutput.wikidataQuery = '';
    plannerOutput.needsKnowledgeAgent = false;
    plannerOutput.needsReview = false;
    plannerOutput.needsFactCheck = false;
    plannerOutput.needsDiagram = false;
    plannerOutput.needsChart = false;
    plannerOutput.needsImage = false;
    plannerOutput.task = userExtractedQuery ? `Search Document Library: ${userExtractedQuery}` : 'Search Document Library';
    plannerOutput.plan = [
      'Query Document Library vector store for semantic matches',
      'Synthesize grounded answer from private document excerpts',
    ];
  }

  // Strict enforcement: Wikidata and Wikipedia must NEVER be triggered for /customapi, /search, and /web commands
  if (isCustomApiCommand(query) || isWebFetchQuery(query)) {
    plannerOutput.needsResearch = false;
    plannerOutput.needsResearchQuery = '';
    plannerOutput.needsWikipedia = false;
    plannerOutput.wikipediaQuery = '';
    plannerOutput.needsWikidata = false;
    plannerOutput.wikidataQuery = '';
  } else if (isSearchOverrideQuery(query)) {
    plannerOutput.needsResearch = true;
    if (!plannerOutput.needsResearchQuery) {
      plannerOutput.needsResearchQuery = stripSearchOverridePrefix(query).trim();
    }
    plannerOutput.needsWikipedia = false;
    plannerOutput.wikipediaQuery = '';
    plannerOutput.needsWikidata = false;
    plannerOutput.wikidataQuery = '';
  } else if (isPureFileAnalysis) {
    plannerOutput.needsResearch = false;
    plannerOutput.needsResearchQuery = '';
    plannerOutput.needsWeather = false;
    plannerOutput.weatherLocation = '';
    plannerOutput.needsWikipedia = false;
    plannerOutput.wikipediaQuery = '';
    plannerOutput.needsWikidata = false;
    plannerOutput.wikidataQuery = '';
    plannerOutput.needsFactCheck = false;
  } else if (isPureDocRagQuery) {
    plannerOutput.needsResearch = false;
    plannerOutput.needsResearchQuery = '';
    plannerOutput.needsWeather = false;
    plannerOutput.weatherLocation = '';
    plannerOutput.needsWikipedia = false;
    plannerOutput.wikipediaQuery = '';
    plannerOutput.needsWikidata = false;
    plannerOutput.wikidataQuery = '';
    plannerOutput.needsFactCheck = false;
    plannerOutput.needsKnowledgeAgent = false;
  }

  // Standalone whole-word matching for news inquiries (excludes technical terms like 'electrical current' and product lineup inquiries)
  const isNewsInquiry = (text: string): boolean => {
    const lower = text.toLowerCase();
    // Exclude product lineup inquiries: queries like "latest Claude models" should NOT be treated as news
    if (isProductLineupInquiry(text)) {
      return false;
    }
    // Exclude technical/scientific phrases with "current" (e.g. electrical current, alternating current, direct current, ocean currents)
    if (/\b(electric|electrical|alternating|direct|ocean|water|eddy|fluid|flow|air|convection)\s+current\b/i.test(lower) || /\bcurrents\b/i.test(lower)) {
      return false;
    }
    // Exclude "latest updates" and general update inquiries when not explicitly asking for news
    if (isLatestUpdatesInquiry(text)) {
      return false;
    }
    // Match explicit news keywords
    if (/\b(news|headlines|breaking|lawsuits?|controvers(?:y|ies)|scandals?)\b/i.test(lower)) {
      return true;
    }
    // Match today's news/events or recent happenings
    if (/\btoday\b/i.test(lower) && !/\b(weather|temperature|forecast|degrees)\b/i.test(lower)) {
      return true;
    }
    if (/\b(happening|developments|events)\b/i.test(lower) && /\b(with|in|at|for|around)\b/i.test(lower)) {
      return true;
    }
    return (/\b(latest|current|recent)\b/i.test(lower) && /\b(news|happenings?|stories|events?|controversy|controversies|lawsuits?)\b/i.test(lower));
  };

  const isWorldNewsInquiry = (text: string): boolean => {
    if (isProductLineupInquiry(text)) return false;
    const lower = text.toLowerCase();
    return (
      /\b(world|global|international)\b.*\b(news|headlines|breaking|stories)\b/i.test(lower) ||
      /\b(news|headlines|breaking)\b.*\b(world|global|international)\b/i.test(lower) ||
      /\btop\s*\d*\s*news\b/i.test(lower) ||
      /\btop\s*\d*\s*world\s*news\b/i.test(lower) ||
      /^(what are the )?(top \d+ |latest |breaking )?(world|global|international) news/i.test(lower.trim())
    );
  };

  const extractWeatherLocation = (queryText: string, rawLocation?: string): string => {
    if (rawLocation && typeof rawLocation === 'string' && rawLocation.trim()) {
      const cleaned = rawLocation.trim().replace(/[?.!,]+$/, '');
      if (!/^(here|my area|my location|my city|current location|today|tomorrow|now|currently)$/i.test(cleaned)) {
        return cleaned;
      }
    }

    const matchIn = queryText.match(/(?:in|for|at|around|near|of)\s+([a-zA-Z\s.,'-]+?)(?:\s+(?:today|tomorrow|this week|now|tonight|currently|right now|\?|\.|$)|$)/i);
    if (matchIn && matchIn[1]) {
      const cand = matchIn[1].trim().replace(/[?.!,]+$/, '');
      if (cand && !/^(here|my area|my location|my city|current location|today|tomorrow|now|currently)$/i.test(cand)) {
        return cand;
      }
    }

    const matchWhat = queryText.match(/(?:what is|what's|how is|how's|check)\s+the\s+weather\s+(?:in|for|at)\s+([a-zA-Z\s.,'-]+)/i);
    if (matchWhat && matchWhat[1]) {
      const cand = matchWhat[1].trim().replace(/[?.!,]+$/, '');
      if (cand && !/^(here|my area|my location|my city|current location|today|tomorrow|now|currently)$/i.test(cand)) {
        return cand;
      }
    }

    return '';
  };

  const isWeatherInquiry = (text: string): boolean => {
    const lower = text.toLowerCase();
    if (/\bunder the weather\b/i.test(lower) || /\bweather(?:ing)? the storm\b/i.test(lower)) {
      return false;
    }
    return /\b(weather|temperature|forecast|rain|raining|snow|snowing|precipitation|wind speed|humidity|degrees)\b/i.test(lower);
  };

  const combinedQueryText = `${strippedQuery} ${plannerOutput.task || ''}`;

  // For intent checks, when files are attached, use the user's specific request and task rather than raw attached file content
  const textForIntentCheck = promptHasAttachments
    ? `${userExtractedQuery} ${plannerOutput.task || ''}`.trim()
    : combinedQueryText;

  // Strict enforcement: When inquiry is weather-related or Planner flagged needsWeather
  const isWeatherQuery =
    !isCustomApi &&
    !isWebFetch &&
    !isSearchOverride &&
    !isPureFileAnalysis &&
    !isPureDocRagQuery &&
    (Boolean(plannerOutput.needsWeather) || isWeatherInquiry(textForIntentCheck));

  if (isWeatherQuery) {
    plannerOutput.needsWeather = true;
    plannerOutput.needsResearch = false;
    plannerOutput.needsResearchQuery = '';
    plannerOutput.needsWikipedia = false;
    plannerOutput.wikipediaQuery = '';
    plannerOutput.needsWikidata = false;
    plannerOutput.wikidataQuery = '';
    plannerOutput.needsDiagram = false;
    plannerOutput.needsChart = false;
    plannerOutput.needsImage = false;
    if (!plannerOutput.weatherLocation) {
      plannerOutput.weatherLocation = extractWeatherLocation(textForIntentCheck, plannerOutput.weatherLocation);
    }
  }

  const isProductLineupQuery = !isCustomApi && !isWebFetch && !isPureFileAnalysis && !isPureDocRagQuery && isProductLineupInquiry(textForIntentCheck);
  const isLatestUpdatesQuery = !isCustomApi && !isWebFetch && !isPureFileAnalysis && !isPureDocRagQuery && isLatestUpdatesInquiry(textForIntentCheck);
  const isNewsQuery = !isCustomApi && !isWebFetch && !isSearchOverride && !isProductLineupQuery && !isLatestUpdatesQuery && !isWeatherQuery && !isPureFileAnalysis && !isPureDocRagQuery && isNewsInquiry(textForIntentCheck);
  const isWorldNews = !isCustomApi && !isWebFetch && !isSearchOverride && !isProductLineupQuery && !isLatestUpdatesQuery && !isWeatherQuery && !isPureFileAnalysis && !isPureDocRagQuery && isWorldNewsInquiry(textForIntentCheck);
  const isPersonalQuery = !isCustomApi && !isWebFetch && !isSearchOverride && !isPureFileAnalysis && !isPureDocRagQuery && (isPersonalOrHumanAiComparison(query) || isPersonalOrHumanAiComparison(combinedQueryText));
  const isSelfQuery = !isCustomApi && !isWebFetch && !isSearchOverride && !isPureFileAnalysis && !isPureDocRagQuery && (isSelfReferentialInquiry(query) || isSelfReferentialInquiry(combinedQueryText));

  if (isLatestUpdatesQuery) {
    plannerOutput.needsNews = false;
    plannerOutput.needsNewsQuery = '';
    if (!isWeatherQuery && !isPureFileAnalysis && !isPureDocRagQuery) {
      plannerOutput.needsResearch = true;
      if (!plannerOutput.needsResearchQuery) {
        const { cleanedSearchQuery } = extractTopicKeywords(strippedQuery, plannerOutput.task);
        plannerOutput.needsResearchQuery = `${cleanedSearchQuery || strippedQuery} latest updates ${currentMonthYear}`;
      } else if (!/\b20\d\d\b/.test(plannerOutput.needsResearchQuery)) {
        plannerOutput.needsResearchQuery = `${plannerOutput.needsResearchQuery.trim()} ${currentMonthYear}`.trim();
      }
    }
  }

  const isCodeOnline = !isCustomApi && isCodeOnlineCommand(query);
  const isCodeCommand = !isCustomApi && !isCodeOnline && isCodeSlashCommand(query);
  const isCoderToggleEnabled =
    coderMode !== undefined
      ? coderMode
      : Boolean(agentConfigs.coder && agentConfigs.coder.enabled !== false);
  const isAutoCode =
    !isCustomApi &&
    !isCodeCommand &&
    !isCodeOnline &&
    isCoderToggleEnabled &&
    (Boolean(plannerOutput.needsCode) || isCodingQuery(query) || isCodingQuery(plannerOutput.task));

  // Determine which downstream agents are required.
  // When isCodeOnline is true: Planner -> Researcher -> Coder ONLY.
  // When isCodeCommand is true: Planner -> Coder ONLY.
  // When isAutoCode is true: Planner -> Coder -> Reviewer -> Final Synthesizer.
  // When isCustomApi is true: Planner -> Custom API Runner -> Final Synthesizer.
  // When isPureDocRagQuery is true: Planner -> Document Library (RAG) -> Final Synthesizer.
  // Researcher and Fact Checker are bypassed for custom API, pure doc search, and offline coding pipelines.
  let shouldResearch =
    !isCustomApi &&
    !isCodeCommand &&
    !isAutoCode &&
    !isWebFetch &&
    !isPersonalQuery &&
    !isSelfQuery &&
    !isPureFileAnalysis &&
    !isPureDocRagQuery &&
    !isPromptImageSlash &&
    (agentConfigs.researcher.enabled || isCodeOnline) &&
    (isCodeOnline ||
      isSearchOverride ||
      deepResearch ||
      Boolean(plannerOutput.needsNews) ||
      Boolean(plannerOutput.needsResearch) ||
      Boolean(plannerOutput.needsWikipedia) ||
      Boolean(plannerOutput.needsWikidata) ||
      Boolean(plannerOutput.needsWeather) ||
      isWeatherQuery);

  let wikidataEntity: WikidataEntity | null = null;
  let wikidataReportSection = '';
  let wikipediaArticleSummary = '';
  let needsWikipediaFallback = false;

  let shouldFactCheck =
    !isCustomApi &&
    !isCodeCommand &&
    !isCodeOnline &&
    !isAutoCode &&
    !isWebFetch &&
    !isWeatherQuery &&
    !isPureDocRagQuery &&
    !isPromptImageSlash &&
    agentConfigs.factChecker.enabled &&
    (deepResearch || (shouldResearch && Boolean(plannerOutput.needsFactCheck)));

  let shouldReview =
    !isCustomApi &&
    !isCodeCommand &&
    !isCodeOnline &&
    !isWebFetch &&
    !isSearchOverride &&
    !isPureDocRagQuery &&
    !isPromptImageSlash &&
    agentConfigs.reviewer.enabled &&
    (isAutoCode || deepResearch || Boolean(plannerOutput.needsReview));

  // ==========================================
  // STEP 1.4: 📚 DOCUMENT LIBRARY (VECTOR MEMORY / RAG)
  // ==========================================
  let retrievedDocChunks: DocumentRetrievalResult[] = [];
  let documentRagContextBlock = '';

  if (documentRagOptions?.enabled) {
    const cleanSearchQuery = extractUserQueryWithoutAttachments(query) || query;
    const targetLabel =
      documentRagOptions.mode === 'specific'
        ? (documentRagOptions.selectedDocName ? `"${documentRagOptions.selectedDocName}"` : 'selected document')
        : 'all active library documents';

    const ragStart = Date.now();
    updateStep({
      agentId: 'doc_rag' as unknown as JarvisAgentId,
      name: 'Document Library (RAG)',
      icon: '📚',
      status: 'running',
      providerName: 'Vector Memory Store',
      model: 'hybrid-dense-bm25',
      summary: `Searching ${targetLabel} for semantic matches...`,
    });

    try {
      retrievedDocChunks = await searchDocumentLibrary(cleanSearchQuery, {
        mode: documentRagOptions.mode,
        selectedDocId: documentRagOptions.selectedDocId,
        topK: 6,
      });

      const ragDuration = Date.now() - ragStart;
      if (retrievedDocChunks && retrievedDocChunks.length > 0) {
        documentRagContextBlock = `\n\n[PRIVATE DOCUMENT LIBRARY (VECTOR MEMORY) - VERIFIED RETRIEVED EXCERPTS]:
The user has enabled Document Library (RAG) search across ${targetLabel}.
Below are the verified semantic excerpts retrieved directly from their private document(s):

${retrievedDocChunks
  .map(
    (c, idx) =>
      `--- EXCERPT ${idx + 1} [Document: "${c.docName}", Chunk #${c.chunkIndex + 1}, Relevance: ${Math.round(c.score * 100)}%] ---\n"${c.text}"\n`,
  )
  .join('\n')}

CRITICAL RAG SYNTHESIS & CITATION DIRECTIVES:
1. Ground your answers strictly in these private document excerpts.
2. ALWAYS cite the specific document name(s) (e.g. "[Document: ${retrievedDocChunks[0]?.docName || 'filename'}]") for every factual point, data figure, or claim derived from these documents.
3. If the excerpts answer the user's inquiry, provide a direct, comprehensive, structured answer based on them.
4. If the excerpts do not contain sufficient information, state clearly that according to the indexed document(s), this information was not found.`;

        for (const c of retrievedDocChunks) {
          if (!sourcesCollected.some((s) => s.title === c.docName && s.domain === 'Document Library')) {
            sourcesCollected.push({
              title: c.docName,
              url: `#doc-${c.docId}`,
              domain: 'Document Library',
              snippet: c.text.slice(0, 160) + '...',
            });
          }
        }

        updateStep({
          agentId: 'doc_rag' as unknown as JarvisAgentId,
          name: 'Document Library (RAG)',
          icon: '📚',
          status: 'completed',
          providerName: 'Vector Memory Store',
          model: 'hybrid-dense-bm25',
          durationMs: ragDuration,
          summary: `Retrieved ${retrievedDocChunks.length} relevant vector chunk${retrievedDocChunks.length === 1 ? '' : 's'} from ${targetLabel}.`,
          outputPreview: retrievedDocChunks
            .map((c) => `[${c.docName} #chunk${c.chunkIndex + 1} (${Math.round(c.score * 100)}% match)]:\n${c.text.slice(0, 180)}...`)
            .join('\n\n'),
          rawOutput: JSON.stringify(retrievedDocChunks, null, 2),
        });
      } else {
        documentRagContextBlock = `\n\n[PRIVATE DOCUMENT LIBRARY (VECTOR MEMORY)]:
Document search was performed for query: "${cleanSearchQuery}" across ${targetLabel}, but no matching vector chunks exceeded the relevance threshold.`;

        updateStep({
          agentId: 'doc_rag' as unknown as JarvisAgentId,
          name: 'Document Library (RAG)',
          icon: '📚',
          status: 'completed',
          providerName: 'Vector Memory Store',
          model: 'hybrid-dense-bm25',
          durationMs: ragDuration,
          summary: `No matching chunks found in ${targetLabel}.`,
        });
      }
    } catch (ragErr) {
      console.warn('[DocLibrary RAG] Vector search error:', ragErr);
      const ragDuration = Date.now() - ragStart;
      updateStep({
        agentId: 'doc_rag' as unknown as JarvisAgentId,
        name: 'Document Library (RAG)',
        icon: '📚',
        status: 'completed',
        providerName: 'Vector Memory Store',
        model: 'hybrid-dense-bm25',
        durationMs: ragDuration,
        summary: 'Vector retrieval fallback active.',
      });
    }

    // When Document Library (RAG) is active, bypass general web research, fact-checking, and advisor passes
    // unless the user's phrasing explicitly asked for external web/weather research.
    if (!isExplicitOutsideDocResearch) {
      shouldResearch = false;
      plannerOutput.needsResearch = false;
      plannerOutput.needsResearchQuery = '';
      plannerOutput.needsWikipedia = false;
      plannerOutput.wikipediaQuery = '';
      plannerOutput.needsWikidata = false;
      plannerOutput.wikidataQuery = '';
      plannerOutput.needsWeather = false;
      plannerOutput.weatherLocation = '';
      plannerOutput.needsFactCheck = false;
      plannerOutput.needsKnowledgeAgent = false;
      shouldFactCheck = false;
      shouldReview = false;
    }
  }

  // ==========================================
  // STEP 1.5: 🌐 WEB FETCHER (for /web [URL])
  // ==========================================
  let webFetchData: {
    url: string;
    finalUrl?: string;
    title: string;
    length: number;
    rawTotalLength?: number;
    isTruncated?: boolean;
    renderedVia?: 'static' | 'headless-browser' | 'render-proxy' | 'jina-reader' | 'wikipedia-api';
    description?: string;
    headings?: string[];
    preview: string;
    textContent: string;
  } | null = null;
  let webFetchError = '';

  if (isWebFetch && targetWebUrl) {
    console.log(`[JARVIS Orchestrator] STEP 1.5: webFetcher triggered for targetWebUrl: "${targetWebUrl}" (raw query: "${query}")`);
    const webFetchStart = Date.now();
    updateStep({
      agentId: 'webFetcher',
      name: 'Web Fetcher',
      icon: 'Globe',
      status: 'running',
      providerName: 'Direct HTTP Fetch',
      model: 'Direct Web Reader',
      summary: `Fetching webpage content directly from ${targetWebUrl}...`,
    });

    const webRes = await api.webFetch(targetWebUrl);
    const webFetchDuration = Date.now() - webFetchStart;
    console.log(`[JARVIS Orchestrator] STEP 1.5: webRes received in ${webFetchDuration}ms:`, {
      ok: webRes.ok,
      statusCode: webRes.statusCode,
      error: webRes.error,
      hasData: Boolean(webRes.data),
      title: webRes.data?.title,
      length: webRes.data?.length,
      rawTotalLength: webRes.data?.rawTotalLength,
      isTruncated: webRes.data?.isTruncated,
      renderedVia: webRes.data?.renderedVia,
    });

    if (webRes.ok && webRes.data) {
      const totalLen = webRes.data.rawTotalLength || webRes.data.length || (webRes.data.textContent ? webRes.data.textContent.length : 0);
      const isTrunc = Boolean(webRes.data.isTruncated || totalLen > 4500);

      webFetchData = {
        url: webRes.data.url || targetWebUrl,
        finalUrl: webRes.data.finalUrl || targetWebUrl,
        title: webRes.data.title || targetWebUrl,
        length: webRes.data.length || totalLen,
        rawTotalLength: totalLen,
        isTruncated: isTrunc,
        renderedVia: webRes.data.renderedVia || 'static',
        description: webRes.data.description || '',
        headings: webRes.data.headings || [],
        preview: (webRes.data.textContent || '').slice(0, 1500),
        textContent: webRes.data.textContent || '',
      };

      sourcesCollected.push({
        title: webRes.data.title || targetWebUrl,
        url: webRes.data.finalUrl || targetWebUrl,
        domain: (() => {
          try {
            return new URL(webRes.data.finalUrl || targetWebUrl).hostname;
          } catch {
            return 'web';
          }
        })(),
        description: webRes.data.description || (webRes.data.textContent || '').slice(0, 200),
      });

      const renderNote =
        webFetchData.renderedVia === 'headless-browser'
          ? ' (page needed JavaScript to load - rendered in a headless browser.)'
          : webFetchData.renderedVia === 'render-proxy'
            ? ' (page needed JavaScript to load - rendered via Browserless proxy fallback.)'
            : webFetchData.renderedVia === 'jina-reader'
              ? ' (retrieved via Jina Reader fallback.)'
              : '';

      const summaryText = isTrunc
        ? `Successfully fetched ${totalLen.toLocaleString()} characters from ${webFetchData.title} (truncated to 4,500 chars for optimal synthesis).${renderNote}`
        : `Successfully fetched ${totalLen.toLocaleString()} characters from ${webFetchData.title}.${renderNote}`;

      const fetchProviderName =
        webFetchData.renderedVia === 'jina-reader'
          ? 'Jina Reader'
          : webFetchData.renderedVia === 'render-proxy'
            ? 'Browserless Proxy'
            : webFetchData.renderedVia === 'headless-browser'
              ? 'Headless Browser'
              : 'Direct HTTP Fetch';

      updateStep({
        agentId: 'webFetcher',
        name: 'Web Fetcher',
        icon: 'Globe',
        status: 'completed',
        providerName: fetchProviderName,
        model: 'Direct Web Reader',
        durationMs: webFetchDuration,
        summary: summaryText,
        outputPreview: JSON.stringify(webFetchData, null, 2),
        rawOutput: JSON.stringify(webFetchData, null, 2),
      });
    } else {
      webFetchError = webRes.error || `Could not fetch content from ${targetWebUrl}`;
      console.error(`[JARVIS Orchestrator] STEP 1.5: webFetcher failed:`, webFetchError);
      updateStep({
        agentId: 'webFetcher',
        name: 'Web Fetcher',
        icon: 'Globe',
        status: 'failed',
        providerName: 'Direct HTTP Fetch',
        model: 'Direct Web Reader',
        durationMs: webFetchDuration,
        summary: `Failed to fetch webpage: ${webFetchError}`,
        error: webFetchError,
        outputPreview: JSON.stringify({ error: webFetchError, url: targetWebUrl }, null, 2),
        rawOutput: JSON.stringify({ error: webFetchError, url: targetWebUrl }, null, 2),
      });
    }
  }

  // ==========================================
  // STEP 1.55: ⚡ CUSTOM API RUNNER (for /customapi [api] [query])
  // ==========================================
  let customApiData: {
    apiName: string;
    envVar?: string;
    query: string;
    urlCalled: string;
    statusCode?: number;
    data: unknown;
  } | null = null;
  let customApiError = '';

  if (isCustomApi && customApiParsed) {
    const { apiName, customQuery } = customApiParsed;
    console.log(`[JARVIS Orchestrator] STEP 1.55: customApiRunner triggered for API "${apiName}", query: "${customQuery}"`);
    const customApiStart = Date.now();
    updateStep({
      agentId: 'customApiRunner',
      name: `Custom API: ${apiName}`,
      icon: 'Server',
      status: 'running',
      providerName: 'Custom API Dispatcher',
      model: apiName,
      summary: customQuery
        ? `Invoking ${apiName} endpoint with parameter "${customQuery}"...`
        : `Invoking ${apiName} endpoint...`,
    });

    try {
      const res = await api.callCustomApi(apiName, customQuery);
      const customApiDuration = Date.now() - customApiStart;
      if (res && res.ok && res.data !== undefined) {
        customApiData = {
          apiName: res.apiName || apiName,
          envVar: res.envVar,
          query: customQuery,
          urlCalled: res.urlCalled || 'https://api.catalog',
          statusCode: res.statusCode || 200,
          data: res.data,
        };

        sourcesCollected.push({
          title: `${res.apiName || apiName} API`,
          url: res.urlCalled || 'https://api.catalog',
          domain: (() => {
            try {
              return new URL(res.urlCalled).hostname;
            } catch {
              return 'custom-api';
            }
          })(),
          description: `Direct JSON payload returned by ${res.apiName || apiName} for query "${customQuery}"`,
        });

        const formattedOutput = typeof res.data === 'string' ? res.data : JSON.stringify(res.data, null, 2);
        updateStep({
          agentId: 'customApiRunner',
          name: `Custom API: ${res.apiName || apiName}`,
          icon: 'Server',
          status: 'completed',
          providerName: 'Custom API Dispatcher',
          model: res.apiName || apiName,
          durationMs: customApiDuration,
          summary: `Successfully retrieved JSON response from ${res.apiName || apiName} (HTTP ${res.statusCode || 200}).`,
          outputPreview: formattedOutput.slice(0, 1500),
          rawOutput: formattedOutput,
        });
      } else {
        customApiError = res?.error || `Failed to execute custom API "${apiName}"`;
        const customApiDuration = Date.now() - customApiStart;
        updateStep({
          agentId: 'customApiRunner',
          name: `Custom API: ${apiName}`,
          icon: 'Server',
          status: 'failed',
          providerName: 'Custom API Dispatcher',
          model: apiName,
          durationMs: customApiDuration,
          summary: `Custom API error: ${customApiError}`,
          error: customApiError,
          outputPreview: JSON.stringify({ error: customApiError, api: apiName, query: customQuery }, null, 2),
          rawOutput: JSON.stringify({ error: customApiError, api: apiName, query: customQuery }, null, 2),
        });
      }
    } catch (err: unknown) {
      const customApiDuration = Date.now() - customApiStart;
      customApiError = err instanceof Error ? err.message : String(err);
      updateStep({
        agentId: 'customApiRunner',
        name: `Custom API: ${apiName}`,
        icon: 'Server',
        status: 'failed',
        providerName: 'Custom API Dispatcher',
        model: apiName,
        durationMs: customApiDuration,
        summary: `Custom API exception: ${customApiError}`,
        error: customApiError,
        outputPreview: JSON.stringify({ error: customApiError, api: apiName, query: customQuery }, null, 2),
        rawOutput: JSON.stringify({ error: customApiError, api: apiName, query: customQuery }, null, 2),
      });
    }
  }

  // ==========================================
  // STEP 1.6: 💻 CODER AGENT
  // ==========================================
  let coderOutput = '';

  if ((isCodeCommand || isAutoCode) && !isCodeOnline) {
    const coderCfg = agentConfigs.coder || {
      id: 'coder',
      name: 'Coder',
      role: 'Code Architecture & Software Engineering',
      description: 'Writes clean, production-ready code, scripts, bug fixes, and algorithms.',
      icon: '💻',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 2500,
      enableFailover: false,
    };
    const provInfo = resolveProviderConfig(coderCfg);
    const start = Date.now();

    storage.addJarvisQueryLog('Coder agent activated - generating complete code solution', 'ai');

    updateStep({
      agentId: 'coder',
      name: coderCfg.name || 'Coder',
      icon: coderCfg.icon || '💻',
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model,
    });

    const strippedCodeQuery = isCodeCommand ? stripCodePrefix(query) : query;
    const defaultPromptTemplate = DEFAULT_AGENT_SYSTEM_PROMPTS.coder;
    const coderSysPrompt = coderCfg.systemPrompt || defaultPromptTemplate;

    const coderRes = await callAgent('coder', [
      { role: 'system', content: coderSysPrompt },
      {
        role: 'user',
        content: `Target Coding Task: "${strippedCodeQuery}"\nPlanner Scoped Objective: "${plannerOutput.task || strippedCodeQuery}"\nExecution Plan:\n${Array.isArray(plannerOutput.plan) ? plannerOutput.plan.map((p, i) => `${i + 1}. ${p}`).join('\n') : plannerOutput.task}\n\nPlease generate a clean, complete, well-commented, production-ready implementation fulfilling all requirements.`,
      },
    ]);

    const duration = Date.now() - start;

    if (coderRes.ok && coderRes.text) {
      coderOutput = coderRes.text;
      updateStep({
        agentId: 'coder',
        name: coderCfg.name || 'Coder',
        icon: coderCfg.icon || '💻',
        status: 'completed',
        providerName: coderRes.providerName,
        model: coderRes.model,
        durationMs: duration,
        summary: 'Production code implementation completed.',
        outputPreview: coderOutput,
        rawOutput: coderOutput,
        usedFallback: coderRes.usedFallback,
      });
    } else {
      coderOutput = `// Code generation encountered an issue:\n// ${coderRes.error || 'Failed to generate code.'}\n// Query: ${strippedCodeQuery}`;
      updateStep({
        agentId: 'coder',
        name: coderCfg.name || 'Coder',
        icon: coderCfg.icon || '💻',
        status: 'failed',
        providerName: coderRes.providerName,
        model: coderRes.model,
        durationMs: duration,
        error: coderRes.error || 'Coder execution failed.',
        outputPreview: coderOutput,
        rawOutput: coderOutput,
      });
    }

    if (isCodeCommand) {
      // /code slash command: Planner -> Coder ONLY.
      // Mark all other pipeline agents as skipped:
      const skipIds: JarvisAgentId[] = [
        'researcher',
        'factChecker',
        'advisor',
        'reviewer',
        'finalSynthesizer',
        'architect',
        'dataAnalyst',
        'imageFinder',
      ];
      skipIds.forEach((id) => {
        const aCfg = agentConfigs[id as keyof typeof agentConfigs];
        if (aCfg) {
          updateStep({
            agentId: id,
            name: aCfg.name,
            icon: aCfg.icon,
            status: 'skipped',
            providerName: aCfg.providerId,
            model: aCfg.modelId,
            summary: 'Bypassed for lightweight /code pipeline.',
          });
        }
      });
      return {
        answer: coderOutput,
        steps,
        sources: [],
        diagramSvg: null,
        chartData: null,
        images: [],
      };
    }
  } else if (!isCodeOnline) {
    // Coding agent skipped for non-coding task (deferred for /codeonline pipeline)
    const coderCfg = agentConfigs.coder;
    if (coderCfg) {
      updateStep({
        agentId: 'coder',
        name: coderCfg.name || 'Coder',
        icon: coderCfg.icon || '💻',
        status: 'skipped',
        providerName: coderCfg.providerId,
        model: coderCfg.modelId,
        summary: 'Coding agent bypassed for non-coding task.',
      });
    }
  }

  // ==========================================
  // STEP 2: 🔎 RESEARCHER
  // ==========================================
  const researcherOutput: {
    facts: string[];
    candidates?: ResearcherCandidate[];
    sources: Array<{ title: string; url: string; domain?: string }>;
  } = {
    facts: [],
    candidates: [],
    sources: [],
  };

  if (shouldResearch) {
    const plannerResearchQuery = typeof plannerOutput.needsResearchQuery === 'string' ? plannerOutput.needsResearchQuery.trim() : '';
    console.log('[JARVIS Researcher] QUERY TYPE DEBUG - Query:', strippedQuery, '| isSearchOverride:', isSearchOverride, '| isNewsQuery:', isNewsQuery, '| isWorldNews:', isWorldNews, '| isWeatherQuery:', isWeatherQuery, '| needsResearchQuery:', plannerResearchQuery, '| needsWikipedia:', plannerOutput.needsWikipedia, '| needsWikidata:', plannerOutput.needsWikidata);
    const rCfg = agentConfigs.researcher;
    const provInfo = resolveProviderConfig(rCfg);
    const start = Date.now();

    updateStep({
      agentId: 'researcher',
      name: rCfg.name,
      icon: rCfg.icon,
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model,
    });

    let searchSnippets = '';
    const gatheredSnippets: string[] = [];
    let searchSource = 'Live News API';

    try {
      const { cleanedSearchQuery } = extractTopicKeywords(strippedQuery, plannerOutput.task);

      let searchResults: SearchResult[] = [];
      let wikidataCandidate: RawSearchResultCandidate | null = null;
      let wikiSummaryCandidate: RawSearchResultCandidate | null = null;

      // 1. Live Weather API (Open-Meteo) integration when needsWeather is true or isWeatherQuery is true
      if (isWeatherQuery) {
        logToJarvisTerminal('Live Weather query detected - accessing Open-Meteo weather service');
        let targetCity = extractWeatherLocation(strippedQuery, plannerOutput.weatherLocation);
        let coordsParam = '';

        // If no city is specified in the query or plan, check saved locations from storage
        if (!targetCity) {
          try {
            const savedLocations = storage.getLocations();
            if (Array.isArray(savedLocations) && savedLocations.length > 0) {
              const primarySaved = savedLocations[0];
              const savedName = primarySaved.title || primarySaved.query || primarySaved.subtitle;
              if (savedName && typeof savedName === 'string' && savedName.trim()) {
                targetCity = savedName.trim();
                logToJarvisTerminal(`Using user's saved location: "${targetCity}"`);
              }
            }
          } catch (storageErr) {
            console.warn('[JARVIS Researcher] Error reading saved locations:', storageErr);
          }
        }

        // If still no city, try detected device geolocation via getLocation() with a short timeout
        if (!targetCity && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
          try {
            logToJarvisTerminal('Detecting device coordinates for local weather...');
            const coords = await Promise.race([
              getLocation(),
              new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 3500)),
            ]);
            if (coords && typeof coords.latitude === 'number' && typeof coords.longitude === 'number') {
              coordsParam = `latitude=${coords.latitude}&longitude=${coords.longitude}`;
              logToJarvisTerminal(`Device location detected: (${coords.latitude.toFixed(2)}, ${coords.longitude.toFixed(2)})`);
            }
          } catch (geoErr) {
            console.log('[JARVIS Researcher] Geolocation unavailable or timed out:', geoErr);
          }
        }

        if (targetCity || coordsParam) {
          const apiQuery = targetCity ? `city=${encodeURIComponent(targetCity)}` : coordsParam;
          try {
            console.log(`[JARVIS Researcher] Calling api.weather("${apiQuery}")...`);
            const weatherRes = await api.weather(apiQuery);
            console.log('[JARVIS Researcher] RAW DATA USED (DEBUG) - Weather API Response:', JSON.stringify(weatherRes, null, 2));

            if (weatherRes && weatherRes.current) {
              const c = weatherRes.current;
              const wSummary = `Location: ${c.location} | Temperature: ${c.temperature}°C (Feels like: ${c.feelsLike}°C) | Condition: ${c.conditionLabel} | Humidity: ${c.humidity}% | Wind: ${c.wind} km/h | Surface Pressure: ${c.pressure} hPa | Rain Probability: ${c.rainProbability}% | UV Index: ${c.uvIndex} | Sunrise: ${c.sunrise} | Sunset: ${c.sunset}`;

              searchResults = [{
                title: `Live Weather for ${c.location}: ${c.temperature}°C, ${c.conditionLabel}`,
                url: `/weather?city=${encodeURIComponent(c.location)}`,
                description: wSummary,
                domain: 'open-meteo.com',
                type: 'web',
              }];
              searchSource = 'Live Weather API (Open-Meteo)';
              logToJarvisTerminal(`Live Weather retrieved for "${c.location}" (${c.temperature}°C, ${c.conditionLabel})`);
            } else {
              searchResults = [{
                title: `Weather Data Notice: ${targetCity || 'Location'}`,
                url: '/weather',
                description: `Live weather report could not be found for "${targetCity || 'your location'}". Please verify the city name.`,
                domain: 'open-meteo.com',
                type: 'web',
              }];
              searchSource = 'Live Weather API (Open-Meteo)';
              logToJarvisTerminal(`No live weather data returned for "${targetCity || 'location'}"`, 'warning');
            }
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err);
            console.warn('[JARVIS Researcher] api.weather() failed:', errMsg);
            searchResults = [{
              title: `Weather Lookup Notice: ${targetCity || 'Location'}`,
              url: '/weather',
              description: `Weather service error for "${targetCity || 'location'}": ${errMsg}. Please verify the city name and try again.`,
              domain: 'open-meteo.com',
              type: 'web',
            }];
            searchSource = 'Live Weather API (Open-Meteo)';
            logToJarvisTerminal(`Weather service lookup notice: ${errMsg}`, 'warning');
          }
        } else {
          // No city specified and neither saved location nor device location is available
          searchResults = [{
            title: 'Weather Information - City or Location Needed',
            url: '/weather',
            description: "No specific city was specified and device location is not available. Please ask the user to specify a city (for example, 'What's the weather in Tokyo?') or allow location permissions so live weather can be fetched.",
            domain: 'open-meteo.com',
            type: 'web',
          }];
          searchSource = 'Live Weather API (Open-Meteo)';
          logToJarvisTerminal('No city specified and location unavailable — asking user for city', 'info');
        }
      }

      // 2. News/Current-events queries now route directly through the unified Tavily-backed search pipeline below (with category: 'NEWS' and topic: 'news')
      // Note: Legacy GNews and NewsData functions remain completely intact in the codebase.

      // 3. AI-Decided or Product-Lineup Wikidata / Wikipedia Lookup for factual/encyclopedic context (Works in both Deep Research ON and OFF)
      // Note: Wikidata and Wikipedia must NEVER be triggered in /search, /web, or /codeonline commands.
      if (!isSearchOverride && !isWebFetch && !isCodeOnline && (plannerOutput.needsWikipedia || plannerOutput.needsWikidata || isProductLineupQuery) && !isWeatherQuery && !isNewsQuery && !plannerOutput.needsNews) {
        console.log(`[JARVIS Researcher] Executing encyclopedic lookup for query: "${strippedQuery}" (needsWikipedia: ${plannerOutput.needsWikipedia}, wikipediaQuery: "${plannerOutput.wikipediaQuery}", needsWikidata: ${plannerOutput.needsWikidata}, isProductLineup: ${isProductLineupQuery})...`);

        // Step 3A: Wikidata Lookup (when needsWikidata is true)
        if (plannerOutput.needsWikidata) {
          const plannerWdQuery = typeof plannerOutput.wikidataQuery === 'string' ? plannerOutput.wikidataQuery.trim() : '';
          const fallbackCapitalized = extractLastCapitalizedPhrase(strippedQuery) || extractLastCapitalizedPhrase(query);
          const primaryWdQuery = plannerWdQuery || fallbackCapitalized || cleanedSearchQuery || strippedQuery;

          console.log(`[JARVIS Researcher] Calling Wikidata API for entity: "${primaryWdQuery}" (planner wikidataQuery: "${plannerWdQuery}", fallback: "${fallbackCapitalized}", full query: "${strippedQuery}")...`);
          logToJarvisTerminal(`Wikidata lookup initiated for: "${primaryWdQuery}"`);
          try {
            // Attempt search by planner's wikidataQuery (or fallback) with strippedQuery as contextual hint
            let entity = await getWikidataEntity(primaryWdQuery, strippedQuery);
            if (!entity && fallbackCapitalized && fallbackCapitalized !== primaryWdQuery) {
              entity = await getWikidataEntity(fallbackCapitalized, strippedQuery);
            }
            if (!entity && cleanedSearchQuery && cleanedSearchQuery !== primaryWdQuery) {
              entity = await getWikidataEntity(cleanedSearchQuery, strippedQuery);
            }
            if (!entity && strippedQuery !== primaryWdQuery) {
              entity = await getWikidataEntity(strippedQuery);
            }

            if (entity) {
              wikidataEntity = entity;
              wikidataReportSection = formatWikidataForReport(entity);
              wikidataCandidate = {
                title: `${entity.label} (${entity.id}) - Wikidata`,
                url: entity.url,
                domain: 'wikidata.org',
                description: wikidataReportSection,
                type: 'wikidata',
              };

              console.log(`[JARVIS Researcher] Wikidata API call succeeded: "${entity.label}" (${entity.id}).`);
              logToJarvisTerminal(`Wikidata lookup succeeded - found "${entity.label}" (${entity.id})`);
              sourcesCollected.push(wikidataToSearchResult(entity));

              // Add factual knowledge to facts list
              researcherOutput.facts.push(`Wikidata Entity: ${entity.label} (${entity.id}) - ${entity.description || 'No description'}`);
              if (entity.claims) {
                for (const [propName, values] of Object.entries(entity.claims)) {
                  if (values && values.length > 0) {
                    researcherOutput.facts.push(`${propName}: ${values.join(', ')}`);
                  }
                }
              }
            } else {
              console.log(`[JARVIS Researcher] Wikidata API call returned no entry for: "${primaryWdQuery}". Falling back to Wikipedia automatically (Rule 5).`);
              wikidataReportSection = formatWikidataForReport(null);
              logToJarvisTerminal(`Wikidata lookup: no entry found for "${primaryWdQuery}" - falling back to Wikipedia`, 'warning');
              needsWikipediaFallback = true;
            }
          } catch (wdErr) {
            console.warn('[JARVIS Researcher] Wikidata API lookup error:', wdErr);
            wikidataReportSection = formatWikidataForReport(null);
            logToJarvisTerminal('Wikidata lookup error - falling back to Wikipedia', 'warning');
            needsWikipediaFallback = true;
          }
        }

        // Step 3B: Wikipedia Lookup (if needsWikipedia is true, or fallback from Wikidata per Rule 5, or product lineup)
        const shouldLookupWikipedia = plannerOutput.needsWikipedia || needsWikipediaFallback || isProductLineupQuery;
        if (shouldLookupWikipedia) {
          try {
            const plannerWikiQuery = typeof plannerOutput.wikipediaQuery === 'string' ? plannerOutput.wikipediaQuery.trim() : '';
            const extractedSubject = extractWikipediaSubject(query);
            const fallbackCapitalized = extractLastCapitalizedPhrase(strippedQuery) || extractLastCapitalizedPhrase(query);
            let wikiSearchTerm = plannerWikiQuery;

            if (!wikiSearchTerm && wikidataEntity?.wikipediaTitle) {
              wikiSearchTerm = wikidataEntity.wikipediaTitle;
            } else if (!wikiSearchTerm && isProductLineupQuery) {
              const lower = strippedQuery.toLowerCase();
              if (/\bclaude\b/i.test(lower)) wikiSearchTerm = 'Claude (language model)';
              else if (/\bgpt\b|\bchatgpt\b/i.test(lower)) wikiSearchTerm = 'ChatGPT';
              else if (/\bgemini\b/i.test(lower)) wikiSearchTerm = 'Gemini (language model)';
              else if (/\bllama\b/i.test(lower)) wikiSearchTerm = 'Llama (language model)';
              else if (/\bdeepseek\b/i.test(lower)) wikiSearchTerm = 'DeepSeek';
              else if (/\biphone\b/i.test(lower)) wikiSearchTerm = 'iPhone';
              else wikiSearchTerm = cleanedSearchQuery || strippedQuery;
            } else if (!wikiSearchTerm && extractedSubject) {
              wikiSearchTerm = extractedSubject;
            } else if (!wikiSearchTerm && fallbackCapitalized) {
              wikiSearchTerm = fallbackCapitalized;
            } else if (!wikiSearchTerm && cleanedSearchQuery) {
              wikiSearchTerm = cleanedSearchQuery;
            } else if (!wikiSearchTerm) {
              wikiSearchTerm = strippedQuery;
            }

            console.log(`[JARVIS Researcher] Calling Wikipedia API for term: "${wikiSearchTerm}" (planner wikipediaQuery: "${plannerWikiQuery}", extracted subject: "${extractedSubject}", fallback: "${fallbackCapitalized}", full query: "${strippedQuery}")...`);
            logToJarvisTerminal(`Wikipedia lookup initiated for: "${wikiSearchTerm}"`);

            // Direct call to getWikipediaSummary (which queries REST API and falls back to MediaWiki prop=extracts/search)
            let summary = await getWikipediaSummary(wikiSearchTerm);
            if (!summary && fallbackCapitalized && fallbackCapitalized !== wikiSearchTerm) {
              summary = await getWikipediaSummary(fallbackCapitalized);
            }
            if (!summary && extractedSubject && extractedSubject !== wikiSearchTerm) {
              summary = await getWikipediaSummary(extractedSubject);
            }
            if (!summary && cleanedSearchQuery && cleanedSearchQuery !== wikiSearchTerm) {
              summary = await getWikipediaSummary(cleanedSearchQuery);
            }
            if (!summary && strippedQuery !== wikiSearchTerm) {
              summary = await getWikipediaSummary(strippedQuery);
            }

            if (summary && summary.extract) {
              wikipediaArticleSummary = `Title: ${summary.title}\nURL: ${summary.url}\nSummary: ${summary.extract}${summary.description ? `\nDescription: ${summary.description}` : ''}`;
              wikiSummaryCandidate = {
                title: summary.title,
                url: summary.url,
                domain: 'wikipedia.org',
                description: summary.extract,
                type: 'wikipedia',
              };
              if (!sourcesCollected.some((s) => s.url === summary.url)) {
                sourcesCollected.push(wikipediaToSearchResult(summary));
              }
              researcherOutput.facts.push(`Wikipedia: ${summary.title} - ${summary.extract}`);
              console.log(`[JARVIS Researcher] Wikipedia API retrieved summary (${summary.extract.length} chars) for "${summary.title}".`);
              logToJarvisTerminal(`Wikipedia lookup succeeded - found "${summary.title}" article`);
            } else {
              console.log(`[JARVIS Researcher] Wikipedia lookup returned no article for: "${wikiSearchTerm}".`);
              wikipediaArticleSummary = '';
              logToJarvisTerminal(`Wikipedia lookup: no matching article found for "${wikiSearchTerm}"`, 'warning');
              // Rule 6: If neither source has information, respond that no information was found instead of guessing
              researcherOutput.facts.push('No information was found on Wikipedia for this query.');
              if (needsWikipediaFallback && !wikidataEntity) {
                researcherOutput.facts.push('No information was found in Wikidata or Wikipedia for this query.');
              }
            }
          } catch (wikiErr) {
            console.warn('[JARVIS Researcher] Wikipedia lookup error:', wikiErr);
            wikipediaArticleSummary = '';
            logToJarvisTerminal('Wikipedia lookup error, skipped', 'warning');
            researcherOutput.facts.push('Wikipedia lookup encountered an error.');
            if (needsWikipediaFallback && !wikidataEntity) {
              researcherOutput.facts.push('No information was found in Wikidata or Wikipedia for this query.');
            }
          }
        }
      } else if (isSearchOverride || isWebFetch || isCodeOnline) {
        console.log('[JARVIS Researcher] /search, /web, or /codeonline command detected. Skipping Wikipedia and Wikidata lookups.');
      } else if (!plannerOutput.needsWikipedia && !plannerOutput.needsWikidata && !isProductLineupQuery) {
        console.log('[JARVIS Researcher] needsWikipedia and needsWikidata are false. Skipping Wikipedia/Wikidata lookup to save tokens.');
      }

      // 4. General & News Search (Tavily with Exa AI & DuckDuckGo fallback in backend)
      // Only executed if:
      // - It is not weather (weather is handled above)
      // - AND needsResearch is true (or deepResearch, isCodeOnline, isSearchOverride, or needsNews)
      // When needsWikipedia or needsWikidata is true and needsResearch is false, general web search is SKIPPED.
      const shouldRunWebSearch =
        !isWeatherQuery &&
        (isCodeOnline || isSearchOverride || deepResearch || Boolean(plannerOutput.needsNews) || Boolean(plannerOutput.needsResearch));

      if (shouldRunWebSearch && searchResults.length === 0) {
        const currentYear = new Date().getFullYear();
        const isFastChangingTopic = /\b(?:ai|model|models|llm|llms|claude|gpt|gemini|llama|deepseek|mistral|anthropic|openai|version|releases?|pricing|specs?|software|firmware|hardware)\b/i.test(
          `${strippedQuery} ${plannerOutput.task || ''}`,
        );

        let effectiveSearchQuery = '';
        const isNewsSearch = !isSearchOverride && !isLatestUpdatesQuery && (Boolean(plannerOutput.needsNews) || isNewsQuery);
        if (isProductLineupQuery) {
          // For product/model lineup queries: specifically target official product/model listing and documentation pages
          const queryWithoutPunctuation = (plannerResearchQuery || cleanedSearchQuery || strippedQuery).replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ').trim();
          const lower = queryWithoutPunctuation.toLowerCase();
          let brandPrefix = '';
          if (/\bclaude\b/i.test(lower) && !/\banthropic\b/i.test(lower)) {
            brandPrefix = 'Anthropic ';
          } else if (/\bgpt\b|\bchatgpt\b/i.test(lower) && !/\bopenai\b/i.test(lower)) {
            brandPrefix = 'OpenAI ';
          } else if (/\bgemini\b/i.test(lower) && !/\bgoogle\b/i.test(lower)) {
            brandPrefix = 'Google ';
          } else if (/\bllama\b/i.test(lower) && !/\bmeta\b/i.test(lower)) {
            brandPrefix = 'Meta ';
          } else if (/\biphone\b|\bipad\b|\bmacbook\b/i.test(lower) && !/\bapple\b/i.test(lower)) {
            brandPrefix = 'Apple ';
          }

          effectiveSearchQuery = `${brandPrefix}${queryWithoutPunctuation} models list current lineup overview official documentation`;
        } else if (isNewsSearch) {
          const isHeadlineMode = plannerOutput.newsMode === 'headlines' || (!plannerOutput.newsMode && isWorldNews && !plannerOutput.needsNewsQuery);
          const newsQueryText = isHeadlineMode ? '' : (plannerOutput.needsNewsQuery || plannerResearchQuery || cleanedSearchQuery || strippedQuery);

          effectiveSearchQuery = isHeadlineMode
            ? (isWorldNews ? 'world' : 'top headlines')
            : (isWorldNews ? `top world news ${newsQueryText}` : newsQueryText);
        } else {
          // General / Factual / CodeOnline Search: Prioritize clean, specific search phrase from Planner
          effectiveSearchQuery = plannerResearchQuery || (isSearchOverride ? (cleanedSearchQuery || strippedQuery) : (cleanedSearchQuery || strippedQuery));
        }

        console.log(`[JARVIS Researcher] Effective search query: "${effectiveSearchQuery}" (planner needsResearchQuery: "${plannerResearchQuery}", raw query: "${query}")...`);

        const userExplicitlyRequestedRecency = /\b(?:latest|recent|updates?|newest|new|current|today|releases?|versions?|pricing|specs?|changelog)\b/i.test(
          `${strippedQuery} ${plannerOutput.task || ''}`,
        );

        // Enhance search query with recency-focused terms for fast-changing topics ONLY when recency is explicitly relevant and not a product lineup query
        if (!isProductLineupQuery && isFastChangingTopic && userExplicitlyRequestedRecency && !/\b(?:latest|current|newest|today|\d{4})\b/i.test(effectiveSearchQuery)) {
          effectiveSearchQuery = `${effectiveSearchQuery} latest ${currentYear}`;
        }

        try {
          const searchCategory = isNewsSearch ? 'NEWS' : undefined;
          const isHeadlineMode = isNewsSearch && (plannerOutput.newsMode === 'headlines' || (!plannerOutput.newsMode && isWorldNews && !plannerOutput.needsNewsQuery));
          const effectiveNewsMode: 'headlines' | 'topic' | undefined = isNewsSearch ? (isHeadlineMode ? 'headlines' : 'topic') : undefined;
          const effectiveNewsCat = isNewsSearch ? (plannerOutput.newsCategory || (isWorldNews ? 'world' : 'general')) : undefined;

          const searchRes = await api.search(
            effectiveSearchQuery,
            searchCategory,
            undefined,
            deepResearch ? 16 : 15,
            isNewsSearch ? { newsCategory: effectiveNewsCat, newsMode: effectiveNewsMode } : undefined
          );
          let rawResults: SearchResult[] = [];
          let sourceLabel = 'Tavily API';
          let fallbackOccurred = false;

          if (Array.isArray(searchRes)) {
            rawResults = searchRes;
            const resMeta = searchRes as SearchResult[] & { searchSource?: string; fallbackOccurred?: boolean };
            if (resMeta.searchSource) sourceLabel = resMeta.searchSource;
            if (resMeta.fallbackOccurred) fallbackOccurred = true;
          } else if (searchRes && Array.isArray((searchRes as { results?: SearchResult[] }).results)) {
            rawResults = (searchRes as { results?: SearchResult[] }).results || [];
            sourceLabel = (searchRes as { searchSource?: string }).searchSource || 'Tavily API';
            if ((searchRes as { fallbackOccurred?: boolean }).fallbackOccurred) fallbackOccurred = true;
          }

          if (deepResearch && rawResults.length < 14) {
            try {
              const secondaryQuery =
                plannerResearchQuery && plannerResearchQuery.toLowerCase() !== effectiveSearchQuery.toLowerCase()
                  ? plannerResearchQuery
                  : `${strippedQuery} in-depth analysis`;
              console.log('[JARVIS Researcher] Deep Research: performing secondary query for richer source pool:', secondaryQuery);
              const secondaryRes = await api.search(secondaryQuery, searchCategory, undefined, 16);
              let secondaryList: SearchResult[] = [];
              if (Array.isArray(secondaryRes)) {
                secondaryList = secondaryRes;
              } else if (secondaryRes && Array.isArray((secondaryRes as { results?: SearchResult[] }).results)) {
                secondaryList = (secondaryRes as { results?: SearchResult[] }).results || [];
              }
              const seenUrls = new Set(rawResults.map((r) => (r.url || '').toLowerCase()));
              secondaryList.forEach((sr) => {
                if (sr && sr.url && !seenUrls.has(sr.url.toLowerCase())) {
                  seenUrls.add(sr.url.toLowerCase());
                  rawResults.push(sr);
                }
              });
              console.log(`[JARVIS Researcher] Deep Research expanded raw results pool to ${rawResults.length} sources`);
            } catch (secErr) {
              console.warn('[JARVIS Researcher] Secondary search error in Deep Research mode:', secErr);
            }
          }

          searchResults = rawResults;
          searchSource = sourceLabel;
          console.log('[JARVIS Researcher] RAW DATA USED (DEBUG) - Search Results:', JSON.stringify(searchResults, null, 2));

          if (sourceLabel.toLowerCase().includes('exa')) {
            logToJarvisTerminal('Tavily failed, falling back to Exa AI', 'warning');
            logToJarvisTerminal(`Using Exa AI fallback (${searchResults.length} result${searchResults.length === 1 ? '' : 's'})`);
          } else if (sourceLabel.toLowerCase().includes('duckduckgo')) {
            logToJarvisTerminal(fallbackOccurred ? 'Primary search failed, falling back to DuckDuckGo' : 'Falling back to DuckDuckGo', 'warning');
            logToJarvisTerminal(`Using DuckDuckGo fallback (${searchResults.length} result${searchResults.length === 1 ? '' : 's'})`);
          } else if (sourceLabel.toLowerCase().includes('wikipedia')) {
            logToJarvisTerminal('Web search failed, falling back to Wikipedia', 'warning');
            logToJarvisTerminal(`Using Wikipedia fallback (${searchResults.length} result${searchResults.length === 1 ? '' : 's'})`);
          } else if (sourceLabel.toLowerCase().includes('tavily')) {
            logToJarvisTerminal(`Using Tavily API (${searchResults.length} result${searchResults.length === 1 ? '' : 's'})`);
          } else {
            logToJarvisTerminal(`Using ${sourceLabel} (${searchResults.length} result${searchResults.length === 1 ? '' : 's'})`);
          }
        } catch (err) {
          console.warn('[JARVIS Researcher] Search API error:', err);
          logToJarvisTerminal('Search API failed, falling back to DuckDuckGo', 'warning');
        }
      } else if (!shouldRunWebSearch && !isWeatherQuery && !isNewsQuery) {
        console.log('[JARVIS Researcher] General web search skipped because needsResearch is false (encyclopedic lookup only).');
      }

      const rawCandidates: RawSearchResultCandidate[] = [];

      // Add Wikidata candidate if available
      if (wikidataCandidate) {
        rawCandidates.push(wikidataCandidate);
      }

      // Add Wikipedia summary alongside existing search results (don't replace them)
      if (wikiSummaryCandidate) {
        rawCandidates.push(wikiSummaryCandidate);
      }

      // Combine Web Search results
      (searchResults || []).forEach((s) => {
        if (s && s.title && s.url) {
          const desc = s.description ? s.description.trim() : '';
          rawCandidates.push({
            title: s.title,
            url: s.url,
            domain: s.domain || (s.url.startsWith('http') ? new URL(s.url).hostname.replace(/^www\./, '') : 'web'),
            description: desc,
            type: (s.type === 'news' || s.type === 'wikipedia' ? s.type : 'web') as 'wikipedia' | 'web' | 'news',
          });
        }
      });

      // Score and strictly filter candidates before passing them to the Researcher AI agent (bypass for live weather/news APIs and any news query)
      const isDirectNewsOrWeather =
        isNewsQuery ||
        isWorldNews ||
        isWeatherQuery ||
        searchSource === 'GNews API' ||
        searchSource === 'Google News RSS (fallback)' ||
        searchSource === 'Google News RSS' ||
        searchSource === 'Live News API' ||
        searchSource === 'Live Weather API' ||
        searchSource.toLowerCase().includes('weather') ||
        searchSource.toLowerCase().includes('news');

      let filteredSources = isDirectNewsOrWeather
        ? rawCandidates
        : scoreAndFilterSearchResults(rawCandidates, plannerResearchQuery || strippedQuery, plannerOutput.task);

      // Fallback: If relevance filter pruned too aggressively (< 3 sources), recover original candidates
      if (filteredSources.length < 3 && rawCandidates.length >= 3) {
        console.log(
          `[JARVIS Researcher] Relevance filter kept only ${filteredSources.length} sources; falling back to all ${rawCandidates.length} raw search candidates.`,
        );
        filteredSources = rawCandidates;
      }

      console.log(
        `[JARVIS Researcher] Candidate pool evaluated ${rawCandidates.length} raw search results -> passing ${filteredSources.length} sources to Researcher.`,
      );

      const candidatePoolLimit = deepResearch ? 15 : (isNewsQuery ? 12 : 10);

      filteredSources.slice(0, candidatePoolLimit).forEach((src, idx) => {
        const pubDateStr = src.publishedAt || src.date ? ` (Published: ${src.publishedAt || src.date})` : '';
        gatheredSnippets.push(`[Source ${idx + 1} | ${src.domain || 'Source'}: ${src.title}]${pubDateStr} ${src.description} [URL: ${src.url}]`);
        sourcesCollected.push({
          title: src.title,
          url: src.url,
          domain: src.domain,
          description: src.description,
          date: src.publishedAt || src.date,
          type: src.type,
        });
      });

      searchSnippets = gatheredSnippets.join('\n\n');
    } catch (err) {
      console.warn('[JARVIS Researcher] Live search retrieval error:', err);
    }

    const defaultPromptTemplate = DEFAULT_AGENT_SYSTEM_PROMPTS.researcher;
    let activePrompt = (rCfg.systemPrompt || defaultPromptTemplate)
      .replace('{task}', plannerOutput.task || strippedQuery);

    activePrompt += `\n\n[DATE FORMAT DIRECTIVE]: Never write 'As of <month year>' as a date. Use the exact publish date (YYYY-MM-DD) from the page or source. If there is none, write 'date unknown'.`;

    if (deepResearch) {
      activePrompt += `\n\n[DEEP RESEARCH MODE DIRECTIVE - EXPANDED EVIDENCE GATHERING]:
1. SOURCE & FACT TARGET: Extract 12-15 distinct, high-quality factual candidates/findings from the provided search sources.
2. MULTI-PILLAR COVERAGE: Cover multiple core pillars/angles of the topic (e.g. underlying architecture/mechanisms, technical specifications, comparative trade-offs, practical implementations, benchmarks, and latest developments).
3. EXACT URL & CITATIONS: Map each finding to its exact source in the "sources" array with full article URL, domain, and publication date when available.
4. DETAIL RETENTION: Do not compress or truncate findings into brief generic notes. Provide rich, concrete factual detail for each of the 12-15 candidates so downstream agents have maximum raw material for deep synthesis.`;
    }

    if (isCodeOnline) {
      activePrompt += `\n\n[CODEONLINE MODE DIRECTIVE - OFFICIAL SOURCE PRIORITY]:
1. PRIORITIZE OFFICIAL SOURCES: When researching a library, framework, or programming tool, strongly prioritize official documentation websites, the official GitHub repository/organization, and official release notes or changelogs over personal blogs, unofficial tutorials, or random individual example/demo repositories.
2. FLAG SOURCE QUALITY: For each finding, note in the "domain" or fact text whether the source is official (e.g. the library's own docs site or its GitHub org) or unofficial (personal blog, random repo, forum post).
3. PREFER RECENT & VERSION-MATCHED INFO: When multiple sources conflict, prefer the one that most explicitly matches the exact version requested in the query, and prefer official sources when there's any conflict between an official and unofficial source.
4. ONLY fall back to unofficial sources (blogs, individual repos) if no official documentation or repository result is available for the requested library/version.`;
    }

    if (activePrompt.includes('{searchSnippets}')) {
      activePrompt = activePrompt.replace(
        '{searchSnippets}',
        searchSnippets || 'No external snippets available. Rely on internal high-confidence knowledge.',
      );
    } else if (searchSnippets) {
      activePrompt += `\n\nLive Context / Search Data:\n${searchSnippets}`;
    }

    console.group(`[JARVIS Researcher] Executing Research for: "${strippedQuery}"`);
    console.log(`[JARVIS Researcher] Planner Task: "${plannerOutput.task || strippedQuery}"`);
    console.log(`[JARVIS Researcher] Gathered ${gatheredSnippets.length} snippets:`, gatheredSnippets);
    console.log(`[JARVIS Researcher] Active Prompt:`, activePrompt);

    const researchRes = await callAgent('researcher', [
      {
        role: 'system',
        content: deepResearch
          ? 'You are the JARVIS Researcher operating in DEEP RESEARCH mode. Extract 12-15 distinct, comprehensive factual findings with full metadata and cite 12-15 sources with exact URLs in valid JSON.'
          : 'You are the JARVIS Researcher. Extract specific factual points and output valid JSON with facts and sources.',
      },
      { role: 'user', content: activePrompt },
    ]);

    const duration = Date.now() - start;

    console.log(`[JARVIS Researcher] Raw Model Output (${researchRes.model || 'AI'}):`, researchRes.text);

    if (researchRes.ok && researchRes.text) {
      const parsedResearcher = parseResearcherOutput(researchRes.text, sourcesCollected);
      researcherOutput.facts = parsedResearcher.facts;
      researcherOutput.candidates = parsedResearcher.candidates;
      researcherOutput.sources = parsedResearcher.sources;

      console.log(`[JARVIS Researcher] Parsed ${researcherOutput.facts.length} facts:`, researcherOutput.facts);
      console.log(`[JARVIS Researcher] Extracted ${researcherOutput.sources.length} sources:`, researcherOutput.sources);
      console.groupEnd();

      if (Array.isArray(researcherOutput.sources)) {
        const candidateModelSources: RawSearchResultCandidate[] = researcherOutput.sources.map((s) => ({
          title: s.title || '',
          url: s.url || '',
          domain: s.domain,
          description: s.title || '',
          type: 'web' as const,
        }));
        const validatedModelSources = scoreAndFilterSearchResults(candidateModelSources, plannerResearchQuery || query, plannerOutput.task);
        validatedModelSources.forEach((s) => {
          if (s.title && s.url && !sourcesCollected.some((existing) => existing.url === s.url)) {
            sourcesCollected.push({
              title: s.title,
              url: s.url,
              domain: s.domain,
              type: 'web',
            });
          }
        });
      }

      let rawJsonOutput = '';
      if (researchRes.text) {
        try {
          const cleanedText = researchRes.text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
          const parsed = JSON.parse(cleanedText);
          rawJsonOutput = JSON.stringify(parsed, null, 2);
        } catch {
          rawJsonOutput = '';
        }
      }
      if (!rawJsonOutput) {
        rawJsonOutput = JSON.stringify(researcherOutput, null, 2);
      }

      updateStep({
        agentId: 'researcher',
        name: rCfg.name,
        icon: rCfg.icon,
        status: 'completed',
        providerName: researchRes.providerName,
        model: researchRes.model,
        durationMs: duration,
        summary: `Gathered ${researcherOutput.facts.length} core facts and ${sourcesCollected.length} references.`,
        outputPreview: JSON.stringify(researcherOutput, null, 2),
        rawOutput: rawJsonOutput,
        usedFallback: researchRes.usedFallback,
        searchSource,
      });
    } else {
      console.error(`[JARVIS Researcher] Agent execution failed:`, researchRes.error);
      console.groupEnd();

      // Gracefully recover facts from collected search snippets if LLM call failed
      if (sourcesCollected.length > 0) {
        const fallbackFacts = sourcesCollected
          .filter((s) => s.description && s.description.length > 15)
          .map((s) => `[${s.title}] ${s.description}`);
        if (fallbackFacts.length > 0) {
          researcherOutput.facts = fallbackFacts;
        }
      }

      const fallbackJsonString = JSON.stringify(
        {
          candidates: researcherOutput.candidates || [],
          facts: researcherOutput.facts || [],
          sources: sourcesCollected.map((s, idx) => ({
            index: idx + 1,
            title: s.title,
            url: s.url,
            domain: s.domain,
            publishedAt: s.date || null,
          })),
        },
        null,
        2,
      );

      updateStep({
        agentId: 'researcher',
        name: rCfg.name,
        icon: rCfg.icon,
        status: researcherOutput.facts.length > 0 ? 'completed' : 'failed',
        providerName: researchRes.providerName,
        model: researchRes.model,
        durationMs: duration,
        summary:
          researcherOutput.facts.length > 0
            ? `Recovered ${researcherOutput.facts.length} core facts from live search sources.`
            : 'Researcher failed.',
        outputPreview: fallbackJsonString,
        rawOutput: fallbackJsonString,
        error: researchRes.error || 'Researcher failed.',
        searchSource,
      });
    }
  } else {
    updateStep({
      agentId: 'researcher',
      name: agentConfigs.researcher.name,
      icon: agentConfigs.researcher.icon,
      status: 'skipped',
      providerName: agentConfigs.researcher.providerId,
      model: agentConfigs.researcher.modelId,
      summary: isPureDocRagQuery
        ? 'Web research skipped (Document Library RAG active).'
        : 'Research skipped based on task profile.',
    });
  }

  // Execute Parallel Research Custom Agents
  const parallelResearchAgents = customAgents.filter(
    (ca) => ca.enabled && ca.pipelinePosition === 'parallel_research',
  );
  for (const cAgent of parallelResearchAgents) {
    await executeCustomAgent(cAgent);
  }

  // ==========================================
  // STEP 2.5: 💻 CODER AGENT (for /codeonline pipeline)
  // Pipeline: Planner -> Researcher -> Coder ONLY
  // ==========================================
  if (isCodeOnline) {
    const coderCfg = agentConfigs.coder || {
      id: 'coder',
      name: 'Coder',
      role: 'Code Architecture & Software Engineering',
      description: 'Writes clean, production-ready code, scripts, bug fixes, and algorithms.',
      icon: '💻',
      providerId: 'existing',
      modelId: 'deepseek/deepseek-chat',
      enabled: true,
      maxTokens: 3000,
      enableFailover: false,
    };
    const provInfo = resolveProviderConfig(coderCfg);
    const start = Date.now();

    storage.addJarvisQueryLog('Coder online agent activated - generating up-to-date code with live research context', 'ai');

    updateStep({
      agentId: 'coder',
      name: coderCfg.name || 'Coder',
      icon: coderCfg.icon || '💻',
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model,
      summary: 'Synthesizing live research into production code implementation...',
    });

    const strippedCodeOnlineQuery = stripCodeOnlinePrefix(query);
    const defaultPromptTemplate = DEFAULT_AGENT_SYSTEM_PROMPTS.coder;
    const baseCoderSysPrompt = coderCfg.systemPrompt || defaultPromptTemplate;

    // Strict priority rule injected ONLY for /codeonline pipeline
    const coderSysPrompt = `${baseCoderSysPrompt}

CRITICAL RULE: You have been given live research findings above, dated today. These findings are more current and accurate than your own training data, which may be outdated. If ANY part of the research findings conflicts with what you'd normally write from memory (library syntax, API methods, config file structure, import statements, deprecated features, etc.), you MUST follow the research findings exactly, not your training data. Do NOT mix old and new syntax in the same file. If the research findings don't cover a specific detail, you may use your best judgment, but always double-check it doesn't contradict anything mentioned in the research.

If private document excerpts are provided above, treat them as HIGHEST PRIORITY context — even above the live web research findings — since they represent the user's own project-specific requirements, standards, or custom documentation. Blend relevant details from these private documents into your code output. If the private documents don't cover something needed, fall back to the live web research findings instead.

SCOPE RELEVANCE RULE: When research findings or sources reference a specific third-party platform, product, SaaS, or company-specific SDK (e.g. Shopify, Stripe, Firebase, AWS-specific services, or any named commercial platform) that the user's original request did NOT explicitly mention or ask for, do NOT import, reference, or use that platform's packages, SDKs, API keys, or platform-specific components in your generated code. Only borrow the GENERIC, library-level patterns (e.g. general routing syntax, general project structure) from such sources, and strip out anything tied specifically to that unrelated third-party platform. Build a plain, standalone implementation using only the library/framework the user actually requested, with no unrelated platform dependencies, unless the user explicitly named that platform in their request.

PACKAGE NAME CONSISTENCY RULE (STRICT ENFORCEMENT): 
⚠️ SPECIFIC KNOWN ERROR TO AVOID: You have a strong tendency, from old training habits, to import from 'react-router-dom' even when React Router v7 is requested. THIS IS WRONG. In React Router v7, the correct package name for imports is 'react-router' (NOT 'react-router-dom'). If the user's request involves React Router v7 (or 'latest React Router', or you install the 'react-router' package), then EVERY SINGLE import statement in EVERY file you generate MUST use 'react-router' — never 'react-router-dom'. Before writing your final answer, scan through every import line you have written. If you find even ONE line containing the text 'react-router-dom' anywhere in a project that installs or uses React Router v7, you MUST correct it to 'react-router' before outputting your answer. This applies to ALL hooks, components, and utilities you import (Outlet, Link, NavLink, useLoaderData, useParams, useRouteError, createBrowserRouter, RouterProvider, etc.) — all of these come from 'react-router' in v7, not 'react-router-dom'.

This same strict self-check applies generally to ANY other library with a similar version-based package rename: always match the install command's exact package name in every import statement, with zero exceptions, and double-check specifically for old/legacy package names before finalizing your answer.`;

    const docLibraryBlock =
      documentRagOptions?.enabled && retrievedDocChunks && retrievedDocChunks.length > 0
        ? `\n\n=== USER'S PRIVATE DOCUMENT LIBRARY (uploaded by user, may contain project-specific standards, custom API docs, or style guides) ===\n${retrievedDocChunks.map((c, idx) => `--- EXCERPT ${idx + 1} [Document: "${c.docName}", Chunk #${c.chunkIndex + 1}, Relevance: ${Math.round(c.score * 100)}%] ---\n${c.text}`).join('\n\n')}\n=== END PRIVATE DOCUMENT EXCERPTS ===`
        : '';

    const factsList = researcherOutput.facts && researcherOutput.facts.length > 0
      ? researcherOutput.facts.map((f, i) => `${i + 1}. ${f}`).join('\n')
      : '';

    const sourcesList = sourcesCollected && sourcesCollected.length > 0
      ? sourcesCollected.map((s, i) => `[Source ${i + 1}] ${s.title} (${s.url}):\n${s.description || s.snippet || 'No snippet available'}`).join('\n\n')
      : '';

    const fullResearchText = [
      factsList ? `Core Verified Facts & Syntax Rules:\n${factsList}` : '',
      sourcesList ? `Verified Online Documentation & Code References:\n${sourcesList}` : '',
    ].filter(Boolean).join('\n\n') || 'No external live research findings were retrieved.';

    const researchContextBlock = `\n\n=== LIVE RESEARCH FINDINGS (as of today) ===\n${fullResearchText}\n=== END RESEARCH FINDINGS ===`;

    const coderRes = await callAgent('coder', [
      { role: 'system', content: coderSysPrompt },
      {
        role: 'user',
        content: `Target Coding Task: "${strippedCodeOnlineQuery}"\nPlanner Scoped Objective: "${plannerOutput.task || strippedCodeOnlineQuery}"\nExecution Plan:\n${Array.isArray(plannerOutput.plan) ? plannerOutput.plan.map((p, i) => `${i + 1}. ${p}`).join('\n') : plannerOutput.task}${docLibraryBlock}${researchContextBlock}\n\nBased on the latest live online research findings, private document excerpts (if provided), API documentation, and requirements above, please generate a complete, up-to-date, well-commented, production-ready code solution with clear explanations. Remember to strictly follow the live research findings and private documents whenever there is a syntax or version conflict with older patterns.`,
      },
    ]);

    const duration = Date.now() - start;
    let coderOnlineOutput = '';

    if (coderRes.ok && coderRes.text) {
      coderOnlineOutput = coderRes.text;
      updateStep({
        agentId: 'coder',
        name: coderCfg.name || 'Coder',
        icon: coderCfg.icon || '💻',
        status: 'completed',
        providerName: coderRes.providerName,
        model: coderRes.model,
        durationMs: duration,
        summary: 'Up-to-date code implementation completed using live research.',
        outputPreview: coderOnlineOutput,
        rawOutput: coderOnlineOutput,
        usedFallback: coderRes.usedFallback,
      });
    } else {
      coderOnlineOutput = `// Code generation encountered an issue:\n// ${coderRes.error || 'Failed to generate code.'}\n// Query: ${strippedCodeOnlineQuery}`;
      updateStep({
        agentId: 'coder',
        name: coderCfg.name || 'Coder',
        icon: coderCfg.icon || '💻',
        status: 'failed',
        providerName: coderRes.providerName,
        model: coderRes.model,
        durationMs: duration,
        error: coderRes.error || 'Coder execution failed.',
        outputPreview: coderOnlineOutput,
        rawOutput: coderOnlineOutput,
      });
    }

    // Mark FactChecker, Advisor, Reviewer, FinalSynthesizer, Architect, DataAnalyst, ImageFinder as skipped:
    const skipIds: JarvisAgentId[] = [
      'factChecker',
      'advisor',
      'reviewer',
      'finalSynthesizer',
      'architect',
      'dataAnalyst',
      'imageFinder',
    ];
    skipIds.forEach((id) => {
      const aCfg = agentConfigs[id as keyof typeof agentConfigs];
      if (aCfg) {
        updateStep({
          agentId: id,
          name: aCfg.name,
          icon: aCfg.icon,
          status: 'skipped',
          providerName: aCfg.providerId,
          model: aCfg.modelId,
          summary: 'Bypassed for lightweight /codeonline pipeline (Planner -> Researcher -> Coder).',
        });
      }
    });

    return {
      answer: coderOnlineOutput,
      steps,
      sources: sourcesCollected,
      diagramSvg: null,
      chartData: null,
      images: [],
    };
  }

  // ==========================================
  // STEP 3: 🛡️ FACT CHECKER
  // ==========================================
  let factCheckOutput = {
    verified: [] as string[],
    issues: [] as string[],
  };

  if (shouldFactCheck) {
    const fCfg = agentConfigs.factChecker;
    const provInfo = resolveProviderConfig(fCfg);
    const start = Date.now();

    updateStep({
      agentId: 'factChecker',
      name: fCfg.name,
      icon: fCfg.icon,
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model,
    });

    const defaultPromptTemplate = DEFAULT_AGENT_SYSTEM_PROMPTS.factChecker;

    let claimsText = '';
    if (isWebFetch && webFetchData) {
      claimsText = JSON.stringify(
        {
          mode: 'direct_web_fetch_audit',
          targetUrl: webFetchData.url,
          finalUrl: webFetchData.finalUrl,
          pageTitle: webFetchData.title,
          metaDescription: webFetchData.description,
          headings: webFetchData.headings,
          contentExcerpt: webFetchData.textContent.slice(0, 4500),
          totalCharacters: webFetchData.rawTotalLength || webFetchData.length,
          isTruncated: webFetchData.isTruncated || false,
        },
        null,
        2,
      );
    } else if (isWebFetch && webFetchError) {
      claimsText = JSON.stringify(
        {
          mode: 'direct_web_fetch_audit',
          targetUrl: targetWebUrl,
          error: webFetchError,
          status: 'fetch_failed',
        },
        null,
        2,
      );
    } else if (researcherOutput.candidates && researcherOutput.candidates.length > 0) {
      const candidateClaims = researcherOutput.candidates.map((c, i) => ({
        id: i + 1,
        title: c.title || null,
        fact: c.fact,
        sourceIndex: c.sourceIndex || null,
        domain: c.domain || null,
        eventDate: c.eventDate || null,
        publishedAt: c.publishedAt || null,
        updatedAt: c.updatedAt || null,
        location: c.location || null,
        category: c.category || null,
        confirmedBy: c.confirmedBy || [],
      }));
      claimsText = JSON.stringify(candidateClaims, null, 2);
    } else if (researcherOutput.facts.length > 0) {
      claimsText = JSON.stringify(
        researcherOutput.facts.map((f, i) => ({ id: i + 1, fact: f })),
        null,
        2,
      );
    } else {
      claimsText = 'Evaluate general knowledge truthfulness for: ' + query;
    }

    let sourcesText = '';
    if (sourcesCollected.length > 0) {
      const compactSources = sourcesCollected.slice(0, deepResearch ? 15 : 12).map((s, i) => ({
        index: i + 1,
        title: s.title,
        domain: s.domain || 'web',
        url: s.url,
        publishedAt: s.date || null,
      }));
      sourcesText = JSON.stringify(compactSources, null, 2);
    } else {
      sourcesText = 'No sources collected.';
    }

    const activePrompt = (fCfg.systemPrompt || defaultPromptTemplate)
      .replace('{task}', plannerOutput.task || query)
      .replace('{claims}', claimsText)
      .replace('{sources}', sourcesText);

    const factRes = await callAgent('factChecker', [
      { role: 'system', content: 'You are the JARVIS Fact Checker. Output strictly valid JSON.' },
      { role: 'user', content: activePrompt },
    ]);

    const duration = Date.now() - start;

    if (factRes.ok) {
      factCheckOutput = safeJsonParse(factRes.text, factCheckOutput);
      if (!factCheckOutput || typeof factCheckOutput !== 'object') {
        factCheckOutput = { verified: [], issues: [] };
      }
      if (!Array.isArray(factCheckOutput.verified)) {
        factCheckOutput.verified = [];
      }
      if (!Array.isArray(factCheckOutput.issues)) {
        factCheckOutput.issues = [];
      }

      // Extract categorized issue severities: Plausible unconfirmed (soft hedge) vs Fabricated (hard exclusion)
      const plausibleUnconfirmed: string[] = [];
      const fabricatedOrContradicted: string[] = [];

      const rawPlausible =
        (factCheckOutput as Record<string, unknown>).plausible_unconfirmed ||
        (factCheckOutput as Record<string, unknown>).plausibleUnconfirmed ||
        (factCheckOutput as Record<string, unknown>).unconfirmed ||
        (factCheckOutput as Record<string, unknown>).plausible;
      if (Array.isArray(rawPlausible)) {
        rawPlausible.forEach((p) => {
          const str = typeof p === 'object' && p !== null
            ? String((p as Record<string, unknown>).issue || (p as Record<string, unknown>).claim || (p as Record<string, unknown>).detail || JSON.stringify(p))
            : String(p || '').trim();
          if (str && !plausibleUnconfirmed.includes(str)) plausibleUnconfirmed.push(str);
        });
      }

      const rawFabricated =
        (factCheckOutput as Record<string, unknown>).fabricated_or_contradicted ||
        (factCheckOutput as Record<string, unknown>).fabricatedOrContradicted ||
        (factCheckOutput as Record<string, unknown>).fabricated ||
        (factCheckOutput as Record<string, unknown>).contradicted ||
        (factCheckOutput as Record<string, unknown>).hallucinations;
      if (Array.isArray(rawFabricated)) {
        rawFabricated.forEach((fb) => {
          const str = typeof fb === 'object' && fb !== null
            ? String((fb as Record<string, unknown>).issue || (fb as Record<string, unknown>).claim || (fb as Record<string, unknown>).detail || JSON.stringify(fb))
            : String(fb || '').trim();
          if (str && !fabricatedOrContradicted.includes(str)) fabricatedOrContradicted.push(str);
        });
      }

      // Process general issues array to classify or tag entries
      const normalizedIssues: string[] = [];
      factCheckOutput.issues.forEach((rawIssue) => {
        const issueStr = typeof rawIssue === 'object' && rawIssue !== null
          ? String((rawIssue as Record<string, unknown>).issue || (rawIssue as Record<string, unknown>).correction || (rawIssue as Record<string, unknown>).message || JSON.stringify(rawIssue))
          : String(rawIssue || '').trim();
        if (!issueStr) return;

        normalizedIssues.push(issueStr);

        const lower = issueStr.toLowerCase();
        const isPlausible =
          issueStr.includes('[PLAUSIBLE BUT UNCONFIRMED]') ||
          lower.includes('unverified event date') ||
          lower.includes('lacks confirmation') ||
          lower.includes('lacks independent') ||
          lower.includes('lacks secondary') ||
          lower.includes('single source');
        const isFabricated =
          issueStr.includes('[FABRICATED/CONTRADICTED]') ||
          issueStr.includes('[FABRICATED]') ||
          issueStr.includes('[CONTRADICTED]') ||
          lower.includes('speculative model') ||
          lower.includes('invented') ||
          lower.includes('fabricated') ||
          lower.includes('hallucinat') ||
          lower.includes('non-existent');

        if (isPlausible && !plausibleUnconfirmed.includes(issueStr)) {
          plausibleUnconfirmed.push(issueStr);
        } else if (isFabricated && !fabricatedOrContradicted.includes(issueStr)) {
          fabricatedOrContradicted.push(issueStr);
        }
      });
      factCheckOutput.issues = normalizedIssues;
      (factCheckOutput as Record<string, unknown>).plausible_unconfirmed = plausibleUnconfirmed;
      (factCheckOutput as Record<string, unknown>).fabricated_or_contradicted = fabricatedOrContradicted;

      // Normalize verified claims into clean, rich representations: [claim] ([domain], [eventDate]) — Confirmed by: [confirmedBy list]
      const normalizedVerified: string[] = [];
      factCheckOutput.verified.forEach((vItem) => {
        if (typeof vItem === 'object' && vItem !== null) {
          const vObj = vItem as Record<string, unknown>;
          const claimText = String(vObj.claim || vObj.fact || vObj.statement || vObj.title || '').trim();
          if (!claimText) return;

          let domain = vObj.domain ? String(vObj.domain).trim() : '';
          if (!domain && vObj.url) {
            domain = String(vObj.url).replace(/^https?:\/\/(?:www\.)?([^/]+).*/i, '$1');
          }

          const dateStr = (vObj.eventDate || vObj.publishedAt || vObj.updatedAt || '') as string;
          const metaParts: string[] = [];
          if (domain) metaParts.push(domain);
          if (dateStr) metaParts.push(dateStr);
          const metaStr = metaParts.length > 0 ? ` (${metaParts.join(', ')})` : '';

          let confirmedStr = '';
          const primaryDomainLower = domain.toLowerCase().trim();
          const primaryUrlLower = (vObj.url ? String(vObj.url) : '').toLowerCase().trim();

          let rawConfirmed: string[] = [];
          if (Array.isArray(vObj.confirmedBy)) {
            rawConfirmed = vObj.confirmedBy.map(String).map((s) => s.trim()).filter(Boolean);
          } else if (typeof vObj.confirmedBy === 'string' && vObj.confirmedBy.trim()) {
            rawConfirmed = vObj.confirmedBy.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
          }

          // Filter out the primary source domain/title itself so a source NEVER confirms itself
          const distinctConfirmed = rawConfirmed.filter((c) => {
            const cLower = c.toLowerCase().trim();
            if (!cLower) return false;
            if (cLower === 'single source, not independently confirmed') return false;
            if (primaryDomainLower && (cLower === primaryDomainLower || cLower.includes(primaryDomainLower) || primaryDomainLower.includes(cLower))) return false;
            if (primaryUrlLower && primaryUrlLower.includes(cLower)) return false;
            return true;
          });

          if (distinctConfirmed.length > 0) {
            confirmedStr = ` — Confirmed by: ${distinctConfirmed.join(', ')}`;
          } else {
            confirmedStr = ` — Confirmed by: Single source, not independently confirmed`;
          }

          normalizedVerified.push(`${claimText}${metaStr}${confirmedStr}`.trim());
        } else if (typeof vItem === 'string' && vItem.trim()) {
          normalizedVerified.push(vItem.trim());
        }
      });

      // Post-process each claim string to enforce self-confirmation check
      const finalVerifiedClaims = (normalizedVerified.length > 0 ? normalizedVerified : factCheckOutput.verified).map((claimItem) => {
        if (typeof claimItem === 'string') {
          if (claimItem.includes('— Confirmed by:')) {
            const parts = claimItem.split('— Confirmed by:');
            const mainPart = parts[0];
            const confirmedPart = parts[1]?.trim() || '';
            
            // Extract claim source domain from mainPart e.g. (domain.com, YYYY-MM-DD)
            const domainMatch = mainPart.match(/\(([^,)]+)/);
            if (domainMatch) {
              const srcDom = domainMatch[1].toLowerCase().trim();
              const cDom = confirmedPart.toLowerCase().trim();
              if (cDom === 'single source, not independently confirmed') {
                return `${mainPart}— Confirmed by: Single source, not independently confirmed`;
              }
              if (cDom && (cDom.includes(srcDom) || srcDom.includes(cDom))) {
                return `${mainPart}— Confirmed by: Single source, not independently confirmed`;
              }
            }
          }
        }
        return claimItem;
      });

      factCheckOutput.verified = finalVerifiedClaims;

      updateStep({
        agentId: 'factChecker',
        name: fCfg.name,
        icon: fCfg.icon,
        status: 'completed',
        providerName: factRes.providerName,
        model: factRes.model,
        durationMs: duration,
        summary: `Validated ${factCheckOutput.verified?.length || 0} claims (${plausibleUnconfirmed.length} hedged unconfirmed, ${fabricatedOrContradicted.length} excluded, ${factCheckOutput.issues?.length || 0} total notes).`,
        outputPreview: JSON.stringify(factCheckOutput, null, 2),
        rawOutput: factRes.text || JSON.stringify(factCheckOutput, null, 2),
        usedFallback: factRes.usedFallback,
      });
    } else {
      updateStep({
        agentId: 'factChecker',
        name: fCfg.name,
        icon: fCfg.icon,
        status: 'failed',
        providerName: factRes.providerName,
        model: factRes.model,
        durationMs: duration,
        error: factRes.error || 'Fact Checker failed.',
      });
    }
  } else {
    updateStep({
      agentId: 'factChecker',
      name: agentConfigs.factChecker.name,
      icon: agentConfigs.factChecker.icon,
      status: 'skipped',
      providerName: agentConfigs.factChecker.providerId,
      model: agentConfigs.factChecker.modelId,
      summary: isPureDocRagQuery
        ? 'Fact checking skipped for private document retrieval.'
        : 'Fact checking not required for this query.',
    });
  }

  // ==========================================
  // STEP 3.5: 💡 ADVISOR (COMPARATIVE & CONCEPTUAL KNOWLEDGE)
  // ==========================================
  let advisorOutput = '';
  const shouldRunAdvisor =
    !isCodeCommand &&
    !isAutoCode &&
    !isPureDocRagQuery &&
    agentConfigs.advisor &&
    agentConfigs.advisor.enabled !== false &&
    Boolean(plannerOutput.needsKnowledgeAgent);

  if (shouldRunAdvisor) {
    const advCfg = agentConfigs.advisor;
    const provInfo = resolveProviderConfig(advCfg);
    const start = Date.now();

    storage.addJarvisQueryLog('Advisor agent activated - generating comparative analysis from verified facts', 'ai');

    updateStep({
      agentId: 'advisor',
      name: advCfg.name,
      icon: advCfg.icon,
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model,
    });

    const defaultPromptTemplate = DEFAULT_AGENT_SYSTEM_PROMPTS.advisor;
    const verifiedList = Array.isArray(factCheckOutput?.verified) ? factCheckOutput.verified : [];
    const issuesList = Array.isArray(factCheckOutput?.issues) ? factCheckOutput.issues : [];
    const factsList = Array.isArray(researcherOutput?.facts) ? researcherOutput.facts : [];

    const activePrompt = (advCfg.systemPrompt || defaultPromptTemplate)
      .replace('{task}', plannerOutput.task || query)
      .replace('{query}', query)
      .replace('{verified}', verifiedList.map((c) => `- ${c}`).join('\n'))
      .replace('{issues}', issuesList.map((i) => `- ${i}`).join('\n'))
      .replace('{facts}', factsList.map((f, i) => `${i + 1}. ${f}`).join('\n'));

    let advisorUserContent = `User Inquiry: "${query}"\nTask Scope: "${plannerOutput.task || query}"\n\n`;

    if (isPersonalOrHumanAiComparison(query)) {
      advisorUserContent += `[CRITICAL IDENTITY INTEGRITY DIRECTIVE: This is a Human vs AI comparative inquiry involving the user ("me" / "you and me"). Do NOT guess, search for, or fabricate the user's specific real-world identity, name, or personal background. Compare Human capabilities (biological cognition, creativity, intuition, consciousness, subjective experience, physical agency, contextual judgment) with Artificial Intelligence capabilities conceptually and respectfully.]\n\n`;
    }

    if (verifiedList.length > 0) {
      advisorUserContent += `Fact Checker Verified Claims:\n${verifiedList.map((c) => `- ${c}`).join('\n')}\n\n`;
    }
    if (issuesList.length > 0) {
      advisorUserContent += `Fact Checker Flagged Issues / Inaccuracies to AVOID:\n${issuesList.map((i) => `- ${i}`).join('\n')}\n\n`;
    }
    if (factsList.length > 0) {
      advisorUserContent += `Researcher Sourced Findings:\n${factsList.map((f, i) => `${i + 1}. ${f}`).join('\n')}\n\n`;
    }

    const advisorMaxTokens = deepResearch ? 800 : 400;

    if (deepResearch) {
      advisorUserContent += `Deep Research Mode: ON (Budget: 800 tokens max).\nPlease provide a rich, comprehensive comparative analysis including:\n- Structured comparison table\n- Text-based ASCII architecture/workflow/system diagram if comparing processes, workflows, or structural relationships\n- Detailed multi-dimensional trade-off analysis\n- Clear reasoned recommendation/verdict if a choice or preference was requested.`;
    } else {
      advisorUserContent += `Deep Research Mode: OFF (Quick Mode - Strict Budget: ~350-400 tokens max).\nPlease provide a concise, direct comparative summary and a clear, reasoned verdict/recommendation.\nIMPORTANT: Do NOT output ASCII diagrams. Keep comparison to brief bullet points rather than large tables so your entire response stays tightly within the ~400-token budget.`;
    }

    const advisorRes = await callAgent(
      'advisor',
      [
        { role: 'system', content: activePrompt },
        { role: 'user', content: advisorUserContent },
      ],
      advisorMaxTokens,
    );

    const duration = Date.now() - start;

    if (advisorRes.ok) {
      advisorOutput = advisorRes.text.trim();
      updateStep({
        agentId: 'advisor',
        name: advCfg.name,
        icon: advCfg.icon,
        status: 'completed',
        providerName: advisorRes.providerName,
        model: advisorRes.model,
        durationMs: duration,
        summary: 'Generated reasoned conceptual trade-offs & comparative analysis.',
        outputPreview: advisorOutput.slice(0, 400) + (advisorOutput.length > 400 ? '...' : ''),
        rawOutput: advisorOutput,
        usedFallback: advisorRes.usedFallback,
      });
    } else {
      updateStep({
        agentId: 'advisor',
        name: advCfg.name,
        icon: advCfg.icon,
        status: 'failed',
        providerName: advisorRes.providerName,
        model: advisorRes.model,
        durationMs: duration,
        error: advisorRes.error || 'Advisor failed.',
      });
    }
  } else {
    updateStep({
      agentId: 'advisor',
      name: agentConfigs.advisor?.name || 'Advisor',
      icon: agentConfigs.advisor?.icon || '💡',
      status: 'skipped',
      providerName: agentConfigs.advisor?.providerId || 'existing',
      model: agentConfigs.advisor?.modelId || 'deepseek/deepseek-chat',
      summary: isPureDocRagQuery
        ? 'Advisor bypassed for document retrieval.'
        : 'Comparative knowledge analysis not required for this query.',
    });
  }

  // ==========================================
  // STEP 4: 🔬 REVIEWER
  // ==========================================
  let reviewerOutput = {
    missing: [] as string[],
    issues: [] as string[],
    recommendation: 'Present concise, well-structured synthesis.',
  };

  if (shouldReview) {
    const revCfg = agentConfigs.reviewer;
    const provInfo = resolveProviderConfig(revCfg);
    const start = Date.now();

    updateStep({
      agentId: 'reviewer',
      name: revCfg.name,
      icon: revCfg.icon,
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model,
    });

    let reviewRes: { ok: boolean; text: string; error?: string; providerName: string; model: string; usedFallback?: boolean };

    if (isAutoCode) {
      const codeReviewerSysPrompt =
        'You are the JARVIS Reviewer agent conducting an in-depth code audit. Output strictly valid JSON.';
      const codeReviewerUserPrompt = `You are the JARVIS Reviewer evaluating code generated by the Coder agent.

User Original Coding Request: "${query}"
Task Objective: "${plannerOutput.task || query}"
Planner Execution Plan:
${Array.isArray(plannerOutput.plan) ? plannerOutput.plan.map((p, i) => `${i + 1}. ${p}`).join('\n') : plannerOutput.task}

=== CODER AGENT CODE OUTPUT ===
${coderOutput}

=== CODE REVIEW REQUIREMENTS ===
1. Review the Coder's output for bugs, logic errors, syntax flaws, and missed edge cases (e.g. boundary conditions, empty inputs, error handling).
2. Evaluate whether it completely and accurately fulfills the user's original request.
3. Suggest specific improvements, optimizations, or fixes if needed.

Output strictly valid JSON matching this schema:
{
  "recommendation": "APPROVED" | "APPROVED_WITH_IMPROVEMENTS" | "NEEDS_REVISION",
  "score": number (0-100),
  "critique": "Comprehensive critique evaluating code correctness, structure, and edge case coverage.",
  "issues": ["Specific bug, edge case, or logic flaw identified"],
  "missing": ["Any missed requirement or nuance from user prompt"]
}`;

      reviewRes = await callAgent('reviewer', [
        { role: 'system', content: codeReviewerSysPrompt },
        { role: 'user', content: codeReviewerUserPrompt },
      ]);
    } else {
      const defaultPromptTemplate = DEFAULT_AGENT_SYSTEM_PROMPTS.reviewer;

      // For news queries, provide the full candidate pool with structured metadata so Reviewer can actively compare and rank all candidates
      let factsForReviewer = '';
      const reviewerCandidateLimit = deepResearch ? 15 : 12;
      const reviewerFactLimit = deepResearch ? 15 : 10;
      if (isNewsQuery && Array.isArray(researcherOutput?.candidates) && researcherOutput.candidates.length > 0) {
        const candidatesPayload = researcherOutput.candidates.slice(0, reviewerCandidateLimit).map((c, idx) => ({
          candidateIndex: idx + 1,
          title: c.title || null,
          fact: c.fact,
          domain: c.domain || null,
          eventDate: c.eventDate || null,
          publishedAt: c.publishedAt || null,
          location: c.location || null,
          category: c.category || null,
          confirmedBy: c.confirmedBy || [],
          sourceIndex: c.sourceIndex || null,
        }));
        factsForReviewer = JSON.stringify(candidatesPayload, null, 2);
      } else if (Array.isArray(researcherOutput?.facts) && researcherOutput.facts.length > 0) {
        factsForReviewer = researcherOutput.facts.slice(0, reviewerFactLimit).map((f, i) => `${i + 1}. ${f}`).join('\n');
      } else {
        factsForReviewer = 'No facts gathered.';
      }

      const issuesSubset = Array.isArray(factCheckOutput?.issues) ? factCheckOutput.issues : [];

      let activePrompt = (revCfg.systemPrompt || defaultPromptTemplate)
        .replace('{task}', plannerOutput.task || query)
        .replace('{facts}', factsForReviewer)
        .replace('{issues}', JSON.stringify(issuesSubset, null, 2));

      if (deepResearch) {
        activePrompt += `\n\n[DEEP RESEARCH STRUCTURING & DEPTH DIRECTIVE FOR REVIEWER]:
1. THOROUGH MULTI-PILLAR STRUCTURING GUIDANCE:
   - In "recommendation", provide extensive, detailed structuring guidance for the Final Synthesizer. Do NOT provide a single-sentence or superficial summary.
   - Explicitly instruct the Synthesizer to structure the final answer around multiple distinct core angles/pillars of the topic (for example: Fundamental Architecture/Mechanisms, Detailed Specifications & Benchmarks, Concrete Real-World Examples & Case Studies, Comparative Trade-offs, and Practical/Operational Implications).
   - Require the Synthesizer to include concrete examples, empirical numbers, and technical case studies rather than vague generalizations.
   - Mandate exhaustive, thorough coverage across all gathered verified facts and sources rather than a brief or high-level summary.
2. EXPANDED GAP AUDITING:
   - In "missing": Detail specific technical nuances, complementary perspectives, or domain depth angles that the Synthesizer should expand using the verified facts.
3. LOGICAL COHERENCE & PRECISION:
   - In "issues": Flag any logical gaps, unconfirmed assumptions, or structural weaknesses in how the findings connect.`;
      }

      reviewRes = await callAgent('reviewer', [
        {
          role: 'system',
          content: deepResearch
            ? 'You are the JARVIS Reviewer in DEEP RESEARCH mode. Provide thorough, multi-pillar structuring guidance for the Final Synthesizer in strictly valid JSON.'
            : 'You are the JARVIS Reviewer. Output strictly valid JSON.',
        },
        { role: 'user', content: activePrompt },
      ]);
    }

    const duration = Date.now() - start;

    if (reviewRes.ok) {
      reviewerOutput = safeJsonParse(reviewRes.text, reviewerOutput);
      if (!reviewerOutput || typeof reviewerOutput !== 'object') {
        reviewerOutput = {
          missing: [],
          issues: [],
          recommendation: 'Present concise, well-structured synthesis.',
        };
      }
      if (!Array.isArray(reviewerOutput.missing)) reviewerOutput.missing = [];
      if (!Array.isArray(reviewerOutput.issues)) reviewerOutput.issues = [];
      reviewerOutput.recommendation = String(reviewerOutput.recommendation || (isAutoCode ? 'APPROVED' : 'Quality review complete.'));

      const summaryText = isAutoCode
        ? `Code review verdict: ${reviewerOutput.recommendation}${((reviewerOutput as Record<string, unknown>).score) ? ` (Score: ${(reviewerOutput as Record<string, unknown>).score}/100)` : ''}`
        : (reviewerOutput.recommendation || 'Quality review complete.');

      updateStep({
        agentId: 'reviewer',
        name: revCfg.name,
        icon: revCfg.icon,
        status: 'completed',
        providerName: reviewRes.providerName,
        model: reviewRes.model,
        durationMs: duration,
        summary: summaryText,
        outputPreview: JSON.stringify(reviewerOutput, null, 2),
        rawOutput: reviewRes.text || JSON.stringify(reviewerOutput, null, 2),
        usedFallback: reviewRes.usedFallback,
      });
    } else {
      updateStep({
        agentId: 'reviewer',
        name: revCfg.name,
        icon: revCfg.icon,
        status: 'failed',
        providerName: reviewRes.providerName,
        model: reviewRes.model,
        durationMs: duration,
        error: reviewRes.error || 'Reviewer failed.',
      });
    }
  } else {
    updateStep({
      agentId: 'reviewer',
      name: agentConfigs.reviewer.name,
      icon: agentConfigs.reviewer.icon,
      status: 'skipped',
      providerName: agentConfigs.reviewer.providerId,
      model: agentConfigs.reviewer.modelId,
      summary: isCodeCommand
        ? 'Bypassed for lightweight /code pipeline.'
        : isPureDocRagQuery
          ? 'Reviewer bypassed for fast document retrieval.'
          : 'Deep critique review bypassed for speed.',
    });
  }

  // ==========================================
  // STEP 4.5: 🤖 CUSTOM AGENTS (before_synthesizer / extra_step)
  // ==========================================
  const preSynthCustomAgents = customAgents.filter(
    (ca) =>
      ca.enabled &&
      (ca.pipelinePosition === 'before_synthesizer' ||
        ca.pipelinePosition === 'extra_step' ||
        !ca.pipelinePosition),
  );
  if (!isImageSlash && !isImageAiSlash && !isPromptImageSlash) {
    for (const cAgent of preSynthCustomAgents) {
      await executeCustomAgent(cAgent);
    }
  }

  // ==========================================
  // STEP 5: ✨ FINAL SYNTHESIZER
  // ==========================================
  let finalAnswer = '';
  let promptImageVariationsResult: string[] | undefined = undefined;
  let promptImageRoughIdeaResult: string | undefined = undefined;

  if (isImageSlash || isImageAiSlash) {
    const strippedPrompt = isImageSlash
      ? stripImagePrefix(query)
      : stripImageAiPrefix(query);
    finalAnswer = `Here's your image for: "${strippedPrompt}"`;
    const sCfg = agentConfigs.finalSynthesizer;
    if (sCfg) {
      updateStep({
        agentId: 'finalSynthesizer',
        name: sCfg.name || 'Final Synthesizer',
        icon: sCfg.icon || '✨',
        status: 'skipped',
        providerName: sCfg.providerId,
        model: sCfg.modelId,
        summary: 'Final Synthesizer bypassed for image command — displaying image cards with direct caption.',
      });
    }
  } else if (isPromptImageSlash) {
    const roughIdea = stripPromptImagePrefix(query).trim() || 'creative concept';
    const sCfg = agentConfigs.finalSynthesizer || agentConfigs.planner;
    const provInfo = resolveProviderConfig(sCfg);
    const start = Date.now();

    updateStep({
      agentId: 'finalSynthesizer',
      name: 'Image Prompt Synthesizer',
      icon: '🎨',
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary Text AI',
      model: provInfo.model,
      summary: `Generating 5 vivid prompt variations for "${roughIdea}"...`,
    });

    const promptInstruction = `The user gave a rough image idea: '${roughIdea}'. Generate exactly 5 distinct, highly detailed, vivid image-generation prompt variations based on this idea — each should explore a different angle, style, mood, or detail focus, while staying true to the core idea. Return them as a numbered list of 5 prompts only, no extra commentary.`;

    let promptAiRes = await callAgent(
      'finalSynthesizer',
      [{ role: 'user', content: promptInstruction }],
      1500,
    );

    if (!promptAiRes.ok || !promptAiRes.text?.trim()) {
      promptAiRes = await callAgent(
        'planner',
        [{ role: 'user', content: promptInstruction }],
        1500,
      );
    }

    const generatedText = promptAiRes.ok && promptAiRes.text?.trim() ? promptAiRes.text.trim() : '';
    const variations = extractPromptImageVariations(generatedText, roughIdea);
    promptImageVariationsResult = variations;
    promptImageRoughIdeaResult = roughIdea;

    finalAnswer = `### 🎨 5 Image Prompt Variations: "${roughIdea}"\n\nHere are 5 distinct, highly detailed prompt variations crafted for your idea:\n\n` +
      variations.map((v, i) => `${i + 1}. ${v}`).join('\n\n');

    const duration = Date.now() - start;
    updateStep({
      agentId: 'finalSynthesizer',
      name: 'Image Prompt Synthesizer',
      icon: '🎨',
      status: 'completed',
      providerName: promptAiRes.providerName || provInfo.provider?.name || 'Primary Text AI',
      model: promptAiRes.model || provInfo.model,
      durationMs: duration,
      summary: `Generated 5 distinct prompt variations for "${roughIdea}".`,
      outputPreview: variations.slice(0, 2).join(' | '),
      rawOutput: finalAnswer,
      usedFallback: promptAiRes.usedFallback,
    });
  } else if (agentConfigs.finalSynthesizer.enabled) {
    const sCfg = agentConfigs.finalSynthesizer;
    const provInfo = resolveProviderConfig(sCfg);
    const start = Date.now();

    updateStep({
      agentId: 'finalSynthesizer',
      name: sCfg.name,
      icon: sCfg.icon,
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model,
    });

    const plannerPlanText = Array.isArray(plannerOutput?.plan)
      ? plannerOutput.plan.join(' ')
      : String(plannerOutput?.plan || '');
    const factsList = Array.isArray(researcherOutput?.facts) ? researcherOutput.facts : [];
    const verifiedListRaw = Array.isArray(factCheckOutput?.verified) ? factCheckOutput.verified : [];
    const verifiedList = [...verifiedListRaw].sort((a, b) => {
      const timeA = extractTimestampFromVerifiedItem(a);
      const timeB = extractTimestampFromVerifiedItem(b);
      if (timeA > 0 && timeB > 0) return timeB - timeA;
      if (timeA > 0 && timeB <= 0) return -1;
      if (timeA <= 0 && timeB > 0) return 1;
      return 0;
    });
    const issuesList = Array.isArray(factCheckOutput?.issues) ? factCheckOutput.issues : [];
    const plausibleUnconfirmedList: string[] = Array.isArray((factCheckOutput as Record<string, unknown>).plausible_unconfirmed)
      ? ((factCheckOutput as Record<string, unknown>).plausible_unconfirmed as string[])
      : [];
    const fabricatedList: string[] = Array.isArray((factCheckOutput as Record<string, unknown>).fabricated_or_contradicted)
      ? ((factCheckOutput as Record<string, unknown>).fabricated_or_contradicted as string[])
      : [];

    // Filter general issues to avoid redundant display if already in plausible or fabricated
    const generalIssuesList = issuesList.filter(
      (iss) => !plausibleUnconfirmedList.includes(iss) && !fabricatedList.includes(iss)
    );

    // Eliminate redundancy between Researcher's raw findings and Fact-Checker's verified claims
    let factsContextBlock = '';
    if (verifiedList.length > 0) {
      factsContextBlock = `Key Verified Facts & Claims:\n${verifiedList.map((c) => `- ${c}`).join('\n')}\n`;
      // Include any complementary unverified non-flagged facts from Researcher not already covered by verified claims
      const verifiedClaimTexts = new Set(verifiedList.map((c) => c.toLowerCase()));
      const unverifiedComplement = factsList.filter((f) => {
        const lower = f.toLowerCase();
        const snippet = lower.slice(0, 35);
        const alreadyCovered = Array.from(verifiedClaimTexts).some((vc) => vc.includes(snippet) || lower.includes(vc.slice(0, 35)));
        const isFlagged = issuesList.some((iss) => iss.toLowerCase().includes(snippet));
        const isFabricated = fabricatedList.some((fab) => fab.toLowerCase().includes(snippet));
        return !alreadyCovered && !isFlagged && !isFabricated;
      });
      if (unverifiedComplement.length > 0) {
        factsContextBlock += `Additional Research Findings:\n${unverifiedComplement.slice(0, 5).map((f) => `- ${f}`).join('\n')}\n`;
      }
    } else if (factsList.length > 0) {
      factsContextBlock = `Key Verified Facts:\n${factsList.map((f) => `- ${f}`).join('\n')}\n`;
    }

    const consolidatedFactsText = factsContextBlock.trim();

    // Build rich variable substitution dictionary for Synthesizer prompts
    const synthReplacements: Record<string, string> = {
      task: plannerOutput.task || query,
      query: query,
      plan: plannerPlanText,
      advisor: advisorOutput,
      advisorOutput: advisorOutput,
      advisorAnalysis: advisorOutput,
      advisorTradeoffs: advisorOutput,
      facts: consolidatedFactsText || factsList.map((f, i) => `${i + 1}. ${f}`).join('\n'),
      research: consolidatedFactsText || factsList.map((f, i) => `${i + 1}. ${f}`).join('\n'),
      claims: consolidatedFactsText || factsList.map((f, i) => `${i + 1}. ${f}`).join('\n'),
      wikidata: wikidataReportSection,
      wikidataReport: wikidataReportSection,
      wikidataSection: wikidataReportSection,
      verified: verifiedList.map((c) => `- ${c}`).join('\n'),
      issues: issuesList.map((i) => `- ${i}`).join('\n'),
      plausibleUnconfirmed: plausibleUnconfirmedList.map((p) => `- ${p}`).join('\n'),
      unconfirmed: plausibleUnconfirmedList.map((p) => `- ${p}`).join('\n'),
      fabricated: fabricatedList.map((fb) => `- ${fb}`).join('\n'),
      contradictions: fabricatedList.map((fb) => `- ${fb}`).join('\n'),
      reviewer: [
        reviewerOutput?.recommendation || '',
        ...(Array.isArray(reviewerOutput?.issues) ? reviewerOutput.issues.map((iss) => `Scope/Issue: ${iss}`) : []),
        ...(Array.isArray(reviewerOutput?.missing) ? reviewerOutput.missing.map((m) => `Missing Context: ${m}`) : []),
      ]
        .filter(Boolean)
        .join('\n'),
      recommendation: reviewerOutput?.recommendation || '',
      reviewerRecommendation: reviewerOutput?.recommendation || '',
      reviewerIssues: Array.isArray(reviewerOutput?.issues) ? reviewerOutput.issues.join('\n') : '',
      reviewerMissing: Array.isArray(reviewerOutput?.missing) ? reviewerOutput.missing.join('\n') : '',
    };

    let allCustomInsightsText = '';
    const visualDescList: string[] = [];

    customAgentOutputs.forEach((co) => {
      allCustomInsightsText += `--- [Agent: ${co.name}] ---\n${co.output}\n\n`;

      // Map raw agent ID and name
      synthReplacements[co.id] = co.output;
      synthReplacements[co.name] = co.output;

      // Normalized name variations
      const camelName = co.name
        .replace(/[^a-zA-Z0-9]+(.)/g, (_, chr) => chr.toUpperCase())
        .replace(/^[A-Z]/, (c) => c.toLowerCase());
      const snakeName = co.name.toLowerCase().replace(/[^a-zA-Z0-9]+/g, '_');
      const pascalName = co.name
        .replace(/(?:^\w|[A-Z]|\b\w)/g, (word) => word.toUpperCase())
        .replace(/\s+/g, '');

      synthReplacements[camelName] = co.output;
      synthReplacements[snakeName] = co.output;
      synthReplacements[pascalName] = co.output;
      synthReplacements[`${camelName}s`] = co.output;
      synthReplacements[`${snakeName}s`] = co.output;

      // If this agent is related to visual descriptions / alt text
      const lowerName = co.name.toLowerCase();
      const lowerId = co.id.toLowerCase();
      if (
        lowerName.includes('visual') ||
        lowerName.includes('describer') ||
        lowerName.includes('image') ||
        lowerName.includes('alt') ||
        lowerId.includes('visual') ||
        lowerId.includes('describer')
      ) {
        visualDescList.push(co.output);
      }

      // Extract and map any structured JSON fields from the agent's output
      const jsonFields = extractDataFieldsFromAgentOutput(co.output);
      for (const [fKey, fVal] of Object.entries(jsonFields)) {
        synthReplacements[fKey] = fVal;
        synthReplacements[fKey.toLowerCase()] = fVal;
        const fSnake = fKey.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
        const fCamel = fKey.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
        synthReplacements[fSnake] = fVal;
        synthReplacements[fCamel] = fVal;

        if (
          fKey.toLowerCase().includes('visual') ||
          fKey.toLowerCase().includes('descrip') ||
          fKey.toLowerCase().includes('alt')
        ) {
          visualDescList.push(fVal);
        }
      }
    });

    // Provide robust bindings for {visualDescriptions}, {visual_descriptions}, and alt text
    if (visualDescList.length > 0) {
      const combinedVisual = visualDescList.join('\n\n');
      synthReplacements['visualDescriptions'] = combinedVisual;
      synthReplacements['visual_descriptions'] = combinedVisual;
      synthReplacements['visualDescription'] = combinedVisual;
      synthReplacements['visual_description'] = combinedVisual;
      synthReplacements['visualDescriber'] = combinedVisual;
      synthReplacements['visual_describer'] = combinedVisual;
      synthReplacements['VisualDescriber'] = combinedVisual;
      synthReplacements['altText'] = combinedVisual;
      synthReplacements['alt_text'] = combinedVisual;
    }

    synthReplacements['customAgents'] = allCustomInsightsText.trim();
    synthReplacements['customAgentOutputs'] = allCustomInsightsText.trim();
    synthReplacements['customInsights'] = allCustomInsightsText.trim();

    let customInsightsBlock = '';
    if (customAgentOutputs.length > 0) {
      customInsightsBlock = `\n\nCustom Agent Insights & Specialized Outputs:\n${customAgentOutputs
        .map((co) => `--- [Agent: ${co.name}] ---\n${co.output}`)
        .join('\n\n')}`;
    }
    if (visualDescList.length > 0) {
      customInsightsBlock += `\n\n[Visual Descriptions / Alt-Text for Images]:\n${visualDescList.join('\n\n')}`;
    }

    const sourcesListText = Array.isArray(researcherOutput?.sources) && researcherOutput.sources.length > 0
      ? researcherOutput.sources.slice(0, deepResearch ? 15 : 12).map((s) => `- [${s.title}](${s.url}) (${s.domain || 'web'})`).join('\n')
      : 'No external sources retrieved.';

    const reviewerMissingList = Array.isArray(reviewerOutput?.missing) ? reviewerOutput.missing : [];
    const reviewerIssuesList = Array.isArray(reviewerOutput?.issues) ? reviewerOutput.issues : [];
    const reviewerRecommendation = reviewerOutput?.recommendation ? reviewerOutput.recommendation.trim() : '';

    const personalIdentityDirective = isPersonalOrHumanAiComparison(query)
      ? `\n\n[CRITICAL USER IDENTITY & ANTI-MISATTRIBUTION RULE]: The user asked a human vs AI / personal comparison ("${query}"). You must NEVER attribute any third-party stranger's identity, real name, LinkedIn profile, or personal background to the user. Present the synthesis as Human Intelligence vs Artificial Intelligence conceptually, objectively, and respectfully.`
      : '';

    const isSelfOrArchitectureQuery =
      !isCustomApi &&
      !isWebFetch &&
      !isSearchOverride &&
      !isCodeCommand &&
      (isSelfQuery || isSelfReferentialInquiry(query)) &&
      !isPersonalOrHumanAiComparison(query);

    const architectureReferenceDirective = isSelfOrArchitectureQuery && !isPersonalOrHumanAiComparison(query)
      ? `\n\n[JARVIS MULTI-AGENT ARCHITECTURE & SLASH COMMANDS REFERENCE]:
JARVIS is a multi-agent AI intelligence platform composed of 10 specialized agents:
• 6 Core Pipeline Agents:
  1. Planner (Query analysis, task scoping, and dynamic agent orchestration)
  2. Researcher (Multi-engine live web search, news aggregation, and source retrieval)
  3. Fact Checker (Claim validation, date/number verification, and hallucination elimination)
  4. Advisor (Multi-perspective conceptual analysis, trade-off comparisons, and deep technical evaluation)
  5. Reviewer (Synthesis quality evaluation, source ranking, and scope enforcement)
  6. Final Synthesizer (Publication-grade intelligence integration and definitive response delivery)
• 4 Specialized Domain & Toggle-Based Agents:
  7. Architect (Interactive SVG diagram, workflow pipeline, and architecture blueprint generation via Diagram Mode)
  8. Data Analyst (Quantitative metric extraction and interactive Bar/Line chart generation via Chart Mode)
  9. Image Finder: Retrieves real photographic imagery from Wikipedia/Wikimedia AND generates an AI visual for the same topic, shown side by side.
  10. Coder (Code Architecture & Software Engineering — writes clean, production-ready code, scripts, bug fixes, and algorithms; triggered via "/code" command or automatic detection)
• Custom Agents: Support for user-defined custom specialized agents.

• Dedicated Slash Commands (High-speed pipeline routing):
JARVIS also includes dedicated slash commands that allow users to override normal planning and directly steer the pipeline:
  1. \`/search [query]\` — Live Web Search Override: Forces immediate live web research using search engines, completely bypassing Wikipedia and Wikidata entity lookups.
     Example: \`/search latest James Webb space telescope exoplanet discoveries 2025\`
  2. \`/web [URL]\` — Direct Webpage Extraction & Analysis: Ingests and inspects the exact contents of any specific public web page without intermediate search engine filtering.
     Example: \`/web https://en.wikipedia.org/wiki/Quantum_supremacy\`
  3. \`/customapi [api_name] [query]\` — Direct Custom API Execution: Directly invokes any custom REST API registered in your Settings > API Catalog, returning real-time upstream data grounded by the Final Synthesizer.
     Example: \`/customapi coingecko bitcoin\`
  4. \`/code [prompt]\` — High-Speed Code Architecture Pipeline: Activates a specialized 2-agent pipeline (Planner -> Coder) designed specifically for programming, debugging, and software architecture with minimal latency.
     Example: \`/code implement a distributed rate limiter in TypeScript with Redis\`
  5. \`/image [prompt]\` — Instantly shows a real photo + AI-generated image for the topic, bypassing the full research pipeline for speed.
     Example: \`/image northern lights\`
  6. \`/imagesai [prompt]\` — Generates an AI image only (skips the real-photo search), for fastest results.
     Example: \`/imagesai a dragon made of glass\`

   7. \`/promptimage [rough idea]\` — Instant AI Image Prompt Synthesizer: Generates 5 distinct, highly detailed image generation prompt variations with one-click Image Studio actions.
      Example: \`/promptimage a mechanical dragon made of stained glass\`

CRITICAL CAPABILITY & SELF-DESCRIPTION SYNTHESIS MANDATE:
When answering self-referential questions like "what can you do", "hello what are your capabilities", "how do you work", or questions about JARVIS's agents, capabilities, or system features:
1. Explain the multi-agent cognitive pipeline and describe all 10 agents comprehensively.
2. IMMEDIATELY AFTER the agent pipeline explanation, you MUST include a dedicated section titled "### Available Slash Commands" (or "### Dedicated Slash Commands") listing the slash commands:
   - \`/search [query]\` with a one-line description and example
   - \`/web [URL]\` with a one-line description and example
   - \`/customapi [api_name] [query]\` with a one-line description and example
   - \`/code [prompt]\` with a one-line description and example
   - \`/image [prompt]\` with a one-line description and example
   - \`/imagesai [prompt]\` with a one-line description and example
   - \`/promptimage [rough idea]\` with a one-line description and example
Keep the existing agent pipeline explanation intact, and add this slash commands section right after it.`
      : '';

    const webFetchContextBlock = isWebFetch
      ? (webFetchData
        ? `\n\n[DIRECT WEBPAGE EXTRACTION - ${webFetchData.url}]:
Title: ${webFetchData.title}
URL: ${webFetchData.finalUrl || webFetchData.url}
${webFetchData.description ? `Meta Description: ${webFetchData.description}\n` : ''}${webFetchData.headings && webFetchData.headings.length > 0 ? `Key Page Headings: ${webFetchData.headings.join(' • ')}\n` : ''}${webFetchData.isTruncated ? `[Total Document Size: ${(webFetchData.rawTotalLength || webFetchData.length).toLocaleString()} characters - text content capped to ~4,500 characters for optimal processing]\n` : ''}Page Content Extracted (Read directly from target URL):
${webFetchData.textContent}

DIRECT WEBPAGE ANALYSIS DIRECTIVES:
- Provide a clear, thorough, and well-structured summary and analysis of this specific webpage's real content.
- Present the main thesis/purpose, key features, announcements, articles, documentation sections, or specifications found on the page.
- Do NOT search for other topics; ground your answer exclusively in the fetched page content above.
- Do NOT output any internal agent names, execution steps, tool traces, or intermediate thought processes. Output ONLY the definitive final agent answer.
- Cite the source URL [${webFetchData.title}](${webFetchData.finalUrl || webFetchData.url}).`
        : `\n\n[DIRECT WEBPAGE FETCH FAILED]:
Target URL: ${targetWebUrl}
Fetch Error: ${webFetchError || 'Webpage could not be reached or parsed.'}

DIRECT WEBPAGE ERROR DIRECTIVES:
- Clearly and honestly state that the webpage at "${targetWebUrl}" could not be retrieved.
- Provide the failure reason (${webFetchError || 'unreachable or returned an error'}).
- Do NOT invent, speculate, or fabricate any contents about what might be on this page.`)
      : '';

    const customApiContextBlock = isCustomApi
      ? (customApiData
        ? `\n\n[CUSTOM API RESPONSE DATA - ${customApiData.apiName}]:
Target API: ${customApiData.apiName}
Endpoint URL Called: ${customApiData.urlCalled}
Query Parameter: "${customApiData.query}"
HTTP Status Code: ${customApiData.statusCode || 200}
Raw JSON Response:
${JSON.stringify(customApiData.data, null, 2)}

CUSTOM API SYNTHESIS DIRECTIVES:
- Provide a clear, natural-language, comprehensive summary and readable answer based directly on the returned custom API data above.
- Organize key values, data fields, statuses, records, or entities cleanly using structured markdown tables, bullet points, or intuitive sections.
- Transform technical keys or timestamps into human-readable descriptions.
- Cite the source [${customApiData.apiName} API](${customApiData.urlCalled}).`
        : `\n\n[CUSTOM API INVOCATION FAILED]:
Target API: ${customApiParsed?.apiName || 'Unknown Custom API'}
Query Parameter: "${customApiParsed?.customQuery || ''}"
Failure Reason: ${customApiError || 'API request could not be completed.'}

CUSTOM API ERROR DIRECTIVES:
- Clearly state that the custom API call for "${customApiParsed?.apiName || 'custom API'}" failed.
- Report the specific error: "${customApiError || 'Failed to connect'}".
- Provide clear troubleshooting steps:
  1. Check Settings > API Catalog to verify that "${customApiParsed?.apiName || 'this API'}" is registered and its API key is configured.
  2. Confirm the Base URL is accurate and points to an active endpoint.
  3. Ensure the Query Parameter Name matches what the API expects (e.g. 'q', 'query').
- Do NOT invent or hallucinate data that wasn't returned.`)
      : '';

    const rawSynthesizerContext = `Current date and time: ${currentDateTime}
User Query: "${strippedQuery}"
${webFetchContextBlock}${customApiContextBlock}${documentRagContextBlock}
Planner Guidance: ${plannerPlanText}
${advisorOutput ? `Advisor Conceptual Analysis & Technical Comparison (General Knowledge):\n${advisorOutput}\n` : ''}
${wikidataReportSection ? `[WIKIDATA INTELLIGENCE & REQUIRED REPORT SECTION]:\n${wikidataReportSection}\n\nCRITICAL REPORT REQUIREMENT: Because Wikidata was queried, your report output MUST include a section titled exactly:\n=== WIKIDATA ===\nfollowed by the Wikidata result details (or "no entry found" if no entry was found).\n\n` : ''}${wikipediaArticleSummary ? `[WIKIPEDIA GROUNDING & ENCYCLOPEDIC INTELLIGENCE]:\n${wikipediaArticleSummary}\n\n(SYNTHESIS MANDATE: Naturally blend this authoritative Wikipedia encyclopedic knowledge directly into your main synthesized prose. DO NOT output any visible "=== WIKIPEDIA ===" section header in your response; cite the Wikipedia source using standard bracket notation [1] from the sources list below.)\n\n` : ''}${factsContextBlock}${plausibleUnconfirmedList.length > 0 ? `Fact-Checker Plausible Unconfirmed Details (CRITICAL - INCLUDE WITH NATURAL HEDGE/CAVEAT, e.g. "reportedly exists/released, based on a single source, not independently confirmed" - DO NOT OMIT DATES, TIERS, OR PLAUSIBLE CLAIMS):\n${plausibleUnconfirmedList.map((p) => `- ${p}`).join('\n')}\n` : ''}${fabricatedList.length > 0 ? `Fact-Checker Fabricated/Contradicted Items (HARD EXCLUSION - DO NOT MENTION IN FINAL SYNTHESIS):\n${fabricatedList.map((fb) => `- ${fb}`).join('\n')}\n` : ''}${generalIssuesList.length > 0 ? `Fact-Checker Identified Issues (Exclude only specific invalid claims; do NOT discard other valid qualifying candidates):\n${generalIssuesList.map((i) => `- ${i}`).join('\n')}\n` : ''}${reviewerMissingList.length > 0 ? `Reviewer Missing Context Suggestions (Advisory):\n${reviewerMissingList.map((m) => `- ${m}`).join('\n')}\n` : ''}${reviewerIssuesList.length > 0 ? `Reviewer Flagged Issues & Scope Critique (Advisory - exclude only specific problematic items, preserve and synthesize all other valid candidates):\n${reviewerIssuesList.map((iss) => `- ${iss}`).join('\n')}\n` : ''}${reviewerRecommendation ? `Reviewer Actionable Guidance & Candidate Priority (Advisory ranking guidance):\n${reviewerRecommendation}\n` : ''}[SYNTHESIS MANDATE]: If any specific candidates were flagged or excluded by Fact-Checker or Reviewer, synthesize all remaining verified, valid candidates into the final answer. Only state that verified news/data is unavailable if ALL candidates are completely unusable or no verified data exists.
Retrieved Ground-Truth Sources (CRITICAL RULE: Only cite sources from this exact list. Never invent or cite any other sources):
${sourcesListText}${customInsightsBlock}${personalIdentityDirective}${architectureReferenceDirective}`;

    // Prompt Selection for Standard 10-Agent Pipeline:
    // Uses the Standard Synthesizer Prompt (DEFAULT_AGENT_SYSTEM_PROMPTS.finalSynthesizer)
    // containing full directives for Researcher, Fact Checker, Advisor, Reviewer, Wikidata, and RAG.
    const defaultSysPrompt = DEFAULT_AGENT_SYSTEM_PROMPTS.finalSynthesizer;
    let activeSysPrompt =
      sCfg.systemPrompt && sCfg.systemPrompt.trim()
        ? sCfg.systemPrompt.trim()
        : defaultSysPrompt;

    if (!isSelfOrArchitectureQuery) {
      // Ensure no architecture or slash commands prompt text leaks into system prompt for regular queries or commands (/web, /customapi, /search, /code, research)
      activeSysPrompt = activeSysPrompt
        .replace(/-?\s*JARVIS MULTI-AGENT ARCHITECTURE[\s\S]*?(?=\n- [A-Z]|\n\n\[|\n\n---|$)/gi, '')
        .replace(/\[JARVIS MULTI-AGENT ARCHITECTURE[\s\S]*?(?=\n\n|$)/gi, '')
        .replace(/###\s*(?:Available|Dedicated)\s*Slash Commands[\s\S]*?(?=\n###|\n\n|$)/gi, '')
        .replace(/REQUIRED SLASH COMMANDS SECTION:?[\s\S]*?(?=\n- [A-Z]|\n\n\[|\n\n---|$)/gi, '');
    }

    // Apply template variable substitution to system prompt & user context
    activeSysPrompt = applyTemplateVariables(activeSysPrompt, synthReplacements);

    // Clean up any remaining unreplaced {visualDescriptions} or similar placeholders cleanly
    activeSysPrompt = activeSysPrompt
      .replace(/\{\s*visualDescriptions\s*\}/gi, '')
      .replace(/\{\s*visual_descriptions\s*\}/gi, '')
      .replace(/\{\s*visualDescriber\s*\}/gi, '')
      .replace(/\{\s*visual_describer\s*\}/gi, '')
      .replace(/\{\s*customAgents\s*\}/gi, '')
      .replace(/\{\s*customAgentOutputs\s*\}/gi, '');

    const synthResponseLang = (typeof agentConfigs.planner?.responseLanguage === 'string' && agentConfigs.planner.responseLanguage.trim())
      ? agentConfigs.planner.responseLanguage.trim()
      : 'English';
    const synthLanguageInstruction = synthResponseLang.toLowerCase() !== 'english'
      ? `\n\nCRITICAL LANGUAGE REQUIREMENT: You MUST write and deliver your ENTIRE final response to the user in **${synthResponseLang}**. Do not reply in English unless ${synthResponseLang} is English.`
      : '';

    const recencyOrderingDirective = `\n\n[RECENCY ORDERING DIRECTIVE]: Keep this order exactly. The Reviewer's recommendation must not change the date order. The section for older items should only contain items older than 30 days. Order all updates and news with the newest items listed first, and put older items (older than 30 days) under a short '### Earlier updates' heading.`;
    const fullSynthesizerSysPrompt = `Current date and time: ${currentDateTime}\n\n${activeSysPrompt}${recencyOrderingDirective}${synthLanguageInstruction}`;
    const finalizedSynthesizerContext = applyTemplateVariables(
      rawSynthesizerContext,
      synthReplacements,
    );

    let synthRes: { ok: boolean; text: string; error?: string; providerName: string; model: string; usedFallback?: boolean };

    if (isAutoCode) {
      const codeSynthesizerSysPrompt = `Current date and time: ${currentDateTime}

You are the FINAL SYNTHESIZER agent of JARVIS, a multi-agent intelligence platform.
Your task is to combine the Coder's code and the Reviewer's feedback into a clean, well-formatted final response — proper code block(s), brief explanation, and any important notes from the review (e.g., edge cases handled, assumptions made).

DIRECTIVES:
1. Provide the complete, production-ready code in clean Markdown code blocks with appropriate language tags (e.g. \`\`\`python, \`\`\`typescript, \`\`\`go). Incorporate any fixes, optimizations, or edge-case handling suggested by the Reviewer.
2. Provide a brief, crisp explanation of how the code works and how to run or use it.
3. Include any important notes from the review (such as edge cases handled, performance characteristics, and assumptions made).
4. Do NOT mention internal agent names, JSON formats, or pipeline steps in your final response. Deliver an authoritative, polished software engineering solution.`;

      const codeSynthesizerUserPrompt = `User Original Coding Request: "${query}"
Task Scope: "${plannerOutput.task || query}"

=== CODER IMPLEMENTATION ===
${coderOutput}

=== REVIEWER CODE AUDIT & FEEDBACK ===
Recommendation: ${reviewerOutput.recommendation || 'APPROVED'}
Reviewer Critique:
${(reviewerOutput as Record<string, unknown>).critique || 'Code fulfills specified objectives.'}
${Array.isArray(reviewerOutput.issues) && reviewerOutput.issues.length > 0 ? `Identified Issues / Edge Cases to address:\n${reviewerOutput.issues.map((i) => `- ${i}`).join('\n')}` : ''}
${Array.isArray(reviewerOutput.missing) && reviewerOutput.missing.length > 0 ? `Missing Elements:\n${reviewerOutput.missing.map((m) => `- ${m}`).join('\n')}` : ''}

Please combine the Coder's code and the Reviewer's feedback into a clean, well-formatted final response following your system directives.`;

      synthRes = await callAgent('finalSynthesizer', [
        { role: 'system', content: codeSynthesizerSysPrompt },
        { role: 'user', content: codeSynthesizerUserPrompt },
      ]);
    } else if (isWebFetch && webFetchData) {
      const webSynthesizerSysPrompt = `Current date and time: ${currentDateTime}

You are the FINAL SYNTHESIZER agent of JARVIS, a multi-agent intelligence platform.
Your task is to analyze the extracted webpage content and deliver a direct, comprehensive, and well-structured final agent answer for the user.

DIRECTIVES:
1. Deliver a clear, authoritative, and informative analysis of this webpage in clean Markdown.
2. Outline the purpose of the website or platform, its key features, primary sections, services, or documentation.
3. Structure your response logically using concise headers, bullet points, and clean paragraphs.
4. Ground your answer strictly in the provided webpage content.
5. Provide ONLY the definitive final agent answer. Do NOT output internal agent labels, system steps, JSON schemas, or tool logs.`;

      const webSynthesizerUserPrompt = `Webpage Title: ${webFetchData.title}
Target URL: ${webFetchData.finalUrl || webFetchData.url}
${webFetchData.description ? `Meta Description: ${webFetchData.description}\n` : ''}${webFetchData.headings && webFetchData.headings.length > 0 ? `Key Page Headings: ${webFetchData.headings.join(' • ')}\n` : ''}
Extracted Content:
${webFetchData.textContent.slice(0, 6000)}

Please deliver your definitive final agent response summarizing and explaining this webpage.`;

      synthRes = await callAgent('finalSynthesizer', [
        { role: 'system', content: webSynthesizerSysPrompt },
        { role: 'user', content: webSynthesizerUserPrompt },
      ]);
    } else {
      synthRes = await callAgent('finalSynthesizer', [
        {
          role: 'system',
          content: fullSynthesizerSysPrompt,
        },
        {
          role: 'user',
          content: `Please synthesize the definitive answer based on the following verified intelligence and agent outputs (including any visual descriptions, custom agent findings, or alt-texts):\n\n${finalizedSynthesizerContext}`,
        },
      ]);
    }

    const duration = Date.now() - start;

    if (synthRes.ok && synthRes.text) {
      finalAnswer = synthRes.text.replace(/###\s*###\s*/g, '### ').replace(/(?:###\s*){2,}/g, '### ');

      // Recency check before Final Synthesis completion for "latest" type questions:
      if (isLatestTypeQuery) {
        const allSources = [
          ...(Array.isArray(researcherOutput?.sources) ? researcherOutput.sources : []),
          ...(Array.isArray(sourcesCollected) ? sourcesCollected : []),
        ] as Array<Record<string, unknown>>;
        const dateInfo = findNewestSourceDateInfo(allSources);
        if (dateInfo && dateInfo.daysOld > 30) {
          const notePrefix = `Note: the newest sources found are from ${dateInfo.dateStr}, so newer updates may exist.`;
          if (!finalAnswer.startsWith('Note: the newest sources found are from')) {
            finalAnswer = `${notePrefix}\n\n${finalAnswer}`;
          }
        }
      }
      updateStep({
        agentId: 'finalSynthesizer',
        name: sCfg.name,
        icon: sCfg.icon,
        status: 'completed',
        providerName: synthRes.providerName,
        model: synthRes.model,
        durationMs: duration,
        summary: isAutoCode
          ? 'Synthesized final code solution incorporating code review and usage notes.'
          : isWebFetch
          ? 'Synthesized final webpage analysis and summary.'
          : 'Final synthesis compiled and formatted.',
        outputPreview: finalAnswer,
        rawOutput: finalAnswer,
        usedFallback: synthRes.usedFallback,
      });
    } else {
      updateStep({
        agentId: 'finalSynthesizer',
        name: sCfg.name,
        icon: sCfg.icon,
        status: 'failed',
        providerName: synthRes.providerName,
        model: synthRes.model,
        durationMs: duration,
        error: synthRes.error || 'Final Synthesizer failed.',
      });
      if (isAutoCode && coderOutput) {
        finalAnswer = coderOutput;
      } else if (isWebFetch && webFetchData) {
        finalAnswer = `## ${webFetchData.title}\n\n${
          webFetchData.description ? `**Overview:** ${webFetchData.description}\n\n` : ''
        }${
          webFetchData.headings && webFetchData.headings.length > 0
            ? `**Key Sections & Features:**\n${webFetchData.headings.slice(0, 8).map((h) => `- ${h}`).join('\n')}\n\n`
            : ''
        }**Page Content Summary:**\n${
          webFetchData.textContent
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l.length > 25 && !l.includes('Cookie') && !l.includes('Privacy Policy') && !l.includes('Terms of Service'))
            .slice(0, 10)
            .map((l) => `- ${l}`)
            .join('\n') || webFetchData.description || 'Webpage content extracted and indexed successfully.'
        }`;
      } else if (isCustomApi && customApiData) {
        finalAnswer = `### Custom API Response: ${customApiData.apiName}\n\n\`\`\`json\n${JSON.stringify(customApiData.data, null, 2)}\n\`\`\``;
      } else if (researcherOutput.facts.length > 0) {
        finalAnswer = `### Key Intelligence & Findings\n\n${researcherOutput.facts.map((f) => `- ${f}`).join('\n')}`;
      } else if (factCheckOutput.verified.length > 0) {
        finalAnswer = `### Verified Claims\n\n${factCheckOutput.verified.map((v) => `- ${v}`).join('\n')}`;
      } else if (customAgentOutputs.length > 0) {
        finalAnswer = customAgentOutputs.map((c) => `### ${c.name}\n\n${c.output}`).join('\n\n');
      } else if (isSelfQuery || isSelfReferentialInquiry(query)) {
        finalAnswer = `### NEXUS / JARVIS Cognitive Matrix & Capabilities

JARVIS is a multi-agent AI intelligence platform composed of 10 specialized neural agents:

#### Core Pipeline Agents
1. **Planner**: Analyzes query intent, scopes tasks, and dynamically orchestrates execution strategies across agents.
2. **Researcher**: Multi-engine live search specialist that queries search engines, news feeds, and encyclopedias.
3. **Fact Checker**: Validates claims, statistics, and historical/release dates against ground-truth sources.
4. **Advisor**: Delivers conceptual reasoning, trade-off comparisons, and deep architectural insights.
5. **Reviewer**: Evaluates synthesis quality, ranks sources, and enforces scope alignment.
6. **Final Synthesizer**: Integrates verified research and structured comparisons into a definitive publication-grade response.

#### Specialized Domain Agents
7. **Architect**: Generates interactive SVG architecture blueprints and workflow diagrams in Diagram Mode.
8. **Data Analyst**: Extracts comparative metrics to render dynamic charts in Chart Mode.
9. **Image Finder**: Retrieves real photographic imagery from Wikipedia/Wikimedia AND generates an AI visual for the same topic, shown side by side.
10. **Coder**: Writes clean, production-ready code, scripts, bug fixes, and algorithms.

### Available Slash Commands
- \`/search [query]\` — Forces immediate live web research using search engines, completely bypassing Wikipedia and Wikidata entity lookups. (Example: \`/search latest James Webb space telescope exoplanet discoveries 2025\`)
- \`/web [URL]\` — Ingests and inspects the exact contents of any specific public web page without intermediate search engine filtering. (Example: \`/web https://en.wikipedia.org/wiki/Quantum_supremacy\`)
- \`/customapi [api_name] [query]\` — Directly invokes any custom REST API registered in your Settings > API Catalog, returning real-time upstream data grounded by the Final Synthesizer. (Example: \`/customapi coingecko bitcoin\`)
- \`/code [prompt]\` — Activates a specialized 2-agent pipeline (Planner -> Coder) designed specifically for programming, debugging, and software architecture with minimal latency. (Example: \`/code implement a distributed rate limiter in TypeScript with Redis\`)
- \`/image [prompt]\` — Instantly shows a real photo + AI-generated image for the topic, bypassing the full research pipeline for speed. (Example: \`/image northern lights\`)
- \`/imagesai [prompt]\` — Generates an AI image only (skips the real-photo search), for fastest results. (Example: \`/imagesai a dragon made of glass\`)
- \`/promptimage [rough idea]\` — Generates 5 distinct, highly detailed image generation prompt variations with interactive copy and one-click Image Studio actions. (Example: \`/promptimage a dragon made of stained glass\`)`;
      } else {
        finalAnswer = `### Intelligence Summary: ${query}\n\nProcessed query through the multi-agent pipeline. Provider failover completed across configured channels.`;
      }
    }
  }

  // Execute post-synthesizer custom agents if any (e.g. after_synthesizer)
  if (!isImageSlash && !isImageAiSlash && !isPromptImageSlash) {
    const postSynthCustomAgents = customAgents.filter(
      (ca) => ca.enabled && ca.pipelinePosition === 'after_synthesizer',
    );
    for (const cAgent of postSynthCustomAgents) {
      await executeCustomAgent(cAgent);
    }
  }

  // ==========================================
  // STEP 6: 🏗️ ARCHITECT (SVG Diagram Generation)
  // ==========================================
  let diagramSvg: string | undefined = undefined;

  const hasDiagramIntent =
    Boolean(plannerOutput.needsDiagram) ||
    /\b(how|why|compare|versus|vs|architecture|system|process|flow|work|works|mechanism|sensor|circuit|pipeline|cycle|lifecycle|structure|component|hardware|engine|model|design|spec|specs|difference)\b/i.test(
      query,
    ) ||
    query.length > 20;

  const shouldArchitect =
    !isImageSlash &&
    !isImageAiSlash &&
    !isPromptImageSlash &&
    diagramMode &&
    hasDiagramIntent &&
    agentConfigs.architect &&
    agentConfigs.architect.enabled !== false;

  if (shouldArchitect) {
    const aCfg = agentConfigs.architect;
    const provInfo = resolveProviderConfig(aCfg);
    const start = Date.now();

    updateStep({
      agentId: 'architect',
      name: aCfg.name || 'Architect',
      icon: aCfg.icon || '🏗️',
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model,
    });

    const defaultPromptTemplate = DEFAULT_AGENT_SYSTEM_PROMPTS.architect;
    const factsList = Array.isArray(researcherOutput?.facts) ? researcherOutput.facts : [];
    const activePrompt = (aCfg.systemPrompt || defaultPromptTemplate)
      .replace('{task}', plannerOutput.task || query)
      .replace('{answer}', finalAnswer || factsList.slice(0, 5).join('\n'));

    console.group(`[JARVIS Architect] Generating SVG Blueprint for: "${query}"`);
    console.log(`[JARVIS Architect] Active Prompt:`, activePrompt);

    const archRes = await callAgent('architect', [
      {
        role: 'system',
        content:
          'You are the JARVIS Architect agent. You MUST finish the diagram completely, including a proper closing </svg> tag, within your token budget. If running low on space, immediately simplify remaining elements (fewer decorative details, shorter labels) rather than leaving any section unfinished or cut off. An unfinished diagram is a failure - always prioritize completing all planned sections over adding visual detail to early sections. Output ONLY valid, raw, clean SVG markup (starting with <svg and ending with </svg>) illustrating the concept. Do not include markdown code blocks, backticks, or extra text.',
      },
      { role: 'user', content: activePrompt },
    ]);

    const duration = Date.now() - start;
    console.log(`[JARVIS Architect] Raw Output (${archRes.model || 'AI'}):`, archRes.text || archRes.error);

    if (archRes.ok && archRes.text) {
      const extracted = extractSvgFromText(archRes.text);
      if (extracted) {
        diagramSvg = extracted;
        console.log(`[JARVIS Architect] Successfully extracted SVG diagram (${diagramSvg.length} bytes).`);
        console.groupEnd();

        updateStep({
          agentId: 'architect',
          name: aCfg.name || 'Architect',
          icon: aCfg.icon || '🏗️',
          status: 'completed',
          providerName: archRes.providerName,
          model: archRes.model,
          durationMs: duration,
          summary: 'Custom SVG architectural blueprint generated.',
          outputPreview: diagramSvg,
          rawOutput: diagramSvg,
          usedFallback: archRes.usedFallback,
        });
      } else {
        console.warn(`[JARVIS Architect] Model returned text without valid SVG tags. Generating concept blueprint fallback...`);
        diagramSvg = generateConceptBlueprintSvg(query, finalAnswer || researcherOutput.facts.join('\n'));
        console.groupEnd();

        updateStep({
          agentId: 'architect',
          name: aCfg.name || 'Architect',
          icon: aCfg.icon || '🏗️',
          status: 'completed',
          providerName: archRes.providerName,
          model: archRes.model,
          durationMs: duration,
          summary: 'Architectural blueprint synthesized via concept generator.',
          outputPreview: diagramSvg,
          rawOutput: diagramSvg,
          usedFallback: true,
        });
      }
    } else {
      console.warn(`[JARVIS Architect] Provider call encountered issue: "${archRes.error}". Generating resilient concept blueprint...`);
      console.groupEnd();

      // Ensure user always gets a diagram when Diagram Mode is requested, even if the external LLM is slow
      diagramSvg = generateConceptBlueprintSvg(query, finalAnswer || researcherOutput.facts.join('\n'));

      updateStep({
        agentId: 'architect',
        name: aCfg.name || 'Architect',
        icon: aCfg.icon || '🏗️',
        status: 'completed',
        providerName: archRes.providerName || 'Local Synthesizer',
        model: archRes.model || 'blueprint-engine',
        durationMs: duration,
        summary: `Architectural blueprint synthesized (${archRes.error ? `Provider notice: ${archRes.error}` : 'Synthesizer fallback'}).`,
        outputPreview: diagramSvg,
        rawOutput: diagramSvg,
        usedFallback: true,
      });
    }
  }

  // ==========================================
  // STEP 7: 📊 DATA ANALYST (Chart & Statistical Extraction)
  // ==========================================
  let chartData: JarvisChartData | null = null;

  const hasNumericIntent =
    Boolean(plannerOutput.needsChart) ||
    /\b(compare|versus|vs|spec|specs|specification|battery|mah|ram|gb|tb|storage|camera|mp|megapixels?|price|cost|\$|dollar|euro|weight|dimension|speed|ghz|mhz|hz|fps|benchmark|score|sales|revenue|growth|gdp|rate|percent|%|capacity|numbers?|statistics?|metrics?|trends?|table)\b/i.test(
      query,
    ) ||
    query.length > 20;

  const shouldDataAnalyst =
    !isImageSlash &&
    !isImageAiSlash &&
    !isPromptImageSlash &&
    chartMode &&
    hasNumericIntent &&
    agentConfigs.dataAnalyst &&
    agentConfigs.dataAnalyst.enabled !== false;

  if (shouldDataAnalyst) {
    const daCfg = agentConfigs.dataAnalyst;
    const provInfo = resolveProviderConfig(daCfg);
    const start = Date.now();

    updateStep({
      agentId: 'dataAnalyst',
      name: daCfg.name || 'Data Analyst',
      icon: daCfg.icon || '📊',
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model,
    });

    const defaultPromptTemplate = DEFAULT_AGENT_SYSTEM_PROMPTS.dataAnalyst;
    const factsList = Array.isArray(researcherOutput?.facts) ? researcherOutput.facts : [];
    const fallbackContext = finalAnswer || factsList.slice(0, 8).join('\n');
    const activePrompt = (daCfg.systemPrompt || defaultPromptTemplate)
      .replace('{task}', plannerOutput.task || query)
      .replace('{content}', fallbackContext);

    console.group(`[JARVIS Data Analyst] Extracting Chart Data for: "${query}"`);
    console.log(`[JARVIS Data Analyst] Active Prompt:`, activePrompt);

    const daRes = await callAgent('dataAnalyst', [
      {
        role: 'system',
        content:
          'You are the JARVIS Data Analyst agent. Inspect markdown tables, specifications, and bullet comparisons. Extract quantitative comparative statistics and metrics into valid chart JSON with chartType ("bar" or "line"), title, series (array of {name, values}), and labels (array of string category/item names). Output ONLY valid, parseable JSON. Do not include extra text.',
      },
      { role: 'user', content: activePrompt },
    ]);

    const duration = Date.now() - start;
    console.log(`[JARVIS Data Analyst] Raw Output (${daRes.model || 'AI'}):`, daRes.text || daRes.error);

    const contextForTableFallback = finalAnswer || factsList.join('\n');

    if (daRes.ok && daRes.text) {
      const extracted = extractChartDataFromText(daRes.text, contextForTableFallback, plannerOutput.task || query);
      if (extracted && Array.isArray(extracted.series) && extracted.series.length > 0 && Array.isArray(extracted.labels) && extracted.labels.length > 0) {
        chartData = extracted;
        console.log(`[JARVIS Data Analyst] Successfully extracted chart data:`, chartData);
        console.groupEnd();

        updateStep({
          agentId: 'dataAnalyst',
          name: daCfg.name || 'Data Analyst',
          icon: daCfg.icon || '📊',
          status: 'completed',
          providerName: daRes.providerName,
          model: daRes.model,
          durationMs: duration,
          summary: `Quantitative chart extracted: "${chartData.title || 'Data Analysis'}" (${chartData.series?.length || 0} series, ${chartData.labels?.length || 0} points).`,
          outputPreview: JSON.stringify(chartData, null, 2),
          rawOutput: daRes.text || JSON.stringify(chartData, null, 2),
          usedFallback: daRes.usedFallback,
        });
      } else {
        // Direct markdown table parsing fallback
        const tableFallback = extractChartDataFromMarkdownTable(contextForTableFallback, plannerOutput.task || query) ||
                              extractChartDataFromBulletPoints(contextForTableFallback, plannerOutput.task || query);
        if (tableFallback && Array.isArray(tableFallback.series) && tableFallback.series.length > 0) {
          chartData = tableFallback;
          console.log(`[JARVIS Data Analyst] Extracted chart from markdown table fallback:`, chartData);
          console.groupEnd();

          updateStep({
            agentId: 'dataAnalyst',
            name: daCfg.name || 'Data Analyst',
            icon: daCfg.icon || '📊',
            status: 'completed',
            providerName: daRes.providerName || 'Local Table Parser',
            model: daRes.model || 'markdown-table-engine',
            durationMs: duration,
            summary: `Comparative chart parsed from specifications table: "${chartData.title || 'Data Analysis'}" (${chartData.series?.length || 0} series, ${chartData.labels?.length || 0} points).`,
            outputPreview: JSON.stringify(chartData, null, 2),
            rawOutput: JSON.stringify(chartData, null, 2),
            usedFallback: true,
          });
        } else {
          console.warn(`[JARVIS Data Analyst] No numeric series detected.`);
          console.groupEnd();

          updateStep({
            agentId: 'dataAnalyst',
            name: daCfg.name || 'Data Analyst',
            icon: daCfg.icon || '📊',
            status: 'skipped',
            providerName: daRes.providerName,
            model: daRes.model,
            durationMs: duration,
            summary: 'No distinct comparative numeric series detected in synthesized content.',
          });
        }
      }
    } else {
      // If provider call failed, attempt resilient markdown table fallback
      const tableFallback = extractChartDataFromMarkdownTable(contextForTableFallback, plannerOutput.task || query) ||
                            extractChartDataFromBulletPoints(contextForTableFallback, plannerOutput.task || query);
      if (tableFallback && Array.isArray(tableFallback.series) && tableFallback.series.length > 0) {
        chartData = tableFallback;
        console.log(`[JARVIS Data Analyst] Extracted chart from markdown table fallback after provider notice:`, chartData);
        console.groupEnd();

        updateStep({
          agentId: 'dataAnalyst',
          name: daCfg.name || 'Data Analyst',
          icon: daCfg.icon || '📊',
          status: 'completed',
          providerName: daRes.providerName || 'Local Table Parser',
          model: daRes.model || 'markdown-table-engine',
          durationMs: duration,
          summary: `Comparative chart parsed from specifications: "${chartData.title || 'Data Analysis'}" (${chartData.series?.length || 0} series, ${chartData.labels?.length || 0} points).`,
          outputPreview: JSON.stringify(chartData, null, 2),
          rawOutput: JSON.stringify(chartData, null, 2),
          usedFallback: true,
        });
      } else {
        console.warn(`[JARVIS Data Analyst] Provider call notice: ${daRes.error}`);
        console.groupEnd();

        updateStep({
          agentId: 'dataAnalyst',
          name: daCfg.name || 'Data Analyst',
          icon: daCfg.icon || '📊',
          status: 'skipped',
          providerName: daRes.providerName,
          model: daRes.model,
          durationMs: duration,
          summary: `Data analysis skipped (${daRes.error || 'Provider unavailable'}).`,
        });
      }
    }
  }

  // ==========================================
  // STEP 8: 🖼️ IMAGE FINDER (Real Photo Sourcing & AI Image Synthesis)
  // ==========================================
  let retrievedImages: JarvisImageResult[] = [];

  const hasImageIntent =
    !isPromptImageSlash &&
    (isImageSlash ||
      isImageAiSlash ||
      Boolean(plannerOutput.needsImage) ||
      /\b(iphone|galaxy|samsung|pixel|apple|google|phone|smartphone|laptop|macbook|gpu|cpu|camera|sensor|car|ev|tesla|vehicle|telescope|building|architecture|animal|space|galaxy|nebula|planet|star|device|hardware|product|look|photo|image|picture|what does|show me)\b/i.test(
        query,
      ) ||
      query.length > 20);

  const shouldImageFinder =
    !isPromptImageSlash &&
    (imageMode || isImageSlash || isImageAiSlash) &&
    hasImageIntent &&
    agentConfigs.imageFinder &&
    agentConfigs.imageFinder.enabled !== false;

  if (shouldImageFinder) {
    const ifCfg = agentConfigs.imageFinder;
    const provInfo = resolveProviderConfig(ifCfg);
    const start = Date.now();

    updateStep({
      agentId: 'imageFinder',
      name: ifCfg.name || 'Image Finder',
      icon: ifCfg.icon || '🖼️',
      status: 'running',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model,
    });

    let searchQuery = '';
    let ifRes: AgentResult = {
      ok: true,
      text: '',
      providerName: provInfo.provider?.name || 'Primary',
      model: provInfo.model,
    };

    if (isImageSlash) {
      searchQuery = stripImagePrefix(query).trim();
      ifRes = {
        ok: true,
        text: JSON.stringify({ searchQuery }),
        providerName: 'Internal Router',
        model: 'image-finder',
      };
    } else if (isImageAiSlash) {
      searchQuery = stripImageAiPrefix(query).trim();
      ifRes = {
        ok: true,
        text: JSON.stringify({ searchQuery }),
        providerName: 'Internal Router',
        model: 'image-ai-synthesis',
      };
    } else {
      const defaultPromptTemplate = DEFAULT_AGENT_SYSTEM_PROMPTS.imageFinder;
      const activePrompt = (ifCfg.systemPrompt || defaultPromptTemplate)
        .replace('{task}', plannerOutput.task || query);

      console.group(`[JARVIS Image Finder] Formulating Image Search Query for: "${query}"`);
      console.log(`[JARVIS Image Finder] Active Prompt:`, activePrompt);

      ifRes = await callAgent('imageFinder', [
        {
          role: 'system',
          content:
            'You are the JARVIS Image Finder agent. Output ONLY a valid JSON object with {"searchQuery": "short specific search query"}. Do not include markdown or explanations.',
        },
        { role: 'user', content: activePrompt },
      ]);

      console.log(`[JARVIS Image Finder] Raw Output (${ifRes.model || 'AI'}):`, ifRes.text || ifRes.error);

      if (ifRes.ok && ifRes.text) {
        searchQuery = extractImageQueryFromText(ifRes.text) || '';
      }
      if (!searchQuery) {
        // Fallback: clean the query of question/command phrases
        searchQuery = (plannerOutput.task || query)
          .replace(/^(what is|what does|show me|photos of|pictures of|images of|a photo of|an image of|compare)\s+/i, '')
          .replace(/\b(look like|look|specs|specifications)\b/i, '')
          .trim();
      }
    }

    const duration = Date.now() - start;

    console.log(`[JARVIS Image Finder] Executing image generation/retrieval (isImageAiSlash=${isImageAiSlash}, isImageSlash=${isImageSlash}) for: "${searchQuery}"`);
    try {
      if (isImageAiSlash) {
        // ONLY AI-generated image (skip Wikipedia search entirely)
        const aiImageResult = await Promise.resolve(generateJarvisAiImage(searchQuery)).catch((err) => {
          console.warn('[JARVIS Image Finder] AI image generation failed:', err);
          return null;
        });

        retrievedImages = [];
        if (aiImageResult) {
          retrievedImages.push(aiImageResult);
        }
      } else {
        // Dual behavior: real photo search via Wikipedia/Wikimedia AND AI generation via active Image AI provider in parallel
        const [realPhotosResult, aiImageResult] = await Promise.allSettled([
          fetchJarvisRealImages(searchQuery, 1),
          generateJarvisAiImage(searchQuery),
        ]);

        const realPhotos = realPhotosResult.status === 'fulfilled' ? realPhotosResult.value : [];
        const aiImage = aiImageResult.status === 'fulfilled' ? aiImageResult.value : null;

        const realPhoto = realPhotos[0]
          ? {
              ...realPhotos[0],
              imageType: 'real' as const,
              label: '📷 Real Photo (Wikipedia)',
              source: '📷 Real Photo (Wikipedia)',
            }
          : null;

        retrievedImages = [];
        if (realPhoto) {
          retrievedImages.push(realPhoto);
        }
        if (aiImage) {
          retrievedImages.push(aiImage);
        }
      }
    } catch (fetchErr) {
      console.warn('[JARVIS Image Finder] Image retrieval/generation failed:', fetchErr);
    }

    console.log(`[JARVIS Image Finder] Retrieved ${retrievedImages.length} image visual(s) (Real + AI).`);
    console.groupEnd();

    if (retrievedImages.length > 0) {
      const hasReal = retrievedImages.some((img) => img.imageType === 'real');
      const hasAi = retrievedImages.some((img) => img.imageType === 'ai');

      let stepSummary = `Retrieved visuals for "${searchQuery}".`;
      if (hasReal && hasAi) {
        stepSummary = `Retrieved Real Photo (Wikipedia) and synthesized AI Generated visual for "${searchQuery}".`;
      } else if (hasAi) {
        stepSummary = isImageAiSlash
          ? `Synthesized AI Generated visual for "${searchQuery}".`
          : `Synthesized AI Generated visual for "${searchQuery}" (no Wikipedia photo found).`;
      } else if (hasReal) {
        stepSummary = `Retrieved Real Photo (Wikipedia) for "${searchQuery}".`;
      }

      updateStep({
        agentId: 'imageFinder',
        name: ifCfg.name || 'Image Finder',
        icon: ifCfg.icon || '🖼️',
        status: 'completed',
        providerName: ifRes.providerName,
        model: ifRes.model,
        durationMs: duration,
        summary: stepSummary,
        outputPreview: JSON.stringify(
          retrievedImages.map((img) => ({
            label: img.label || img.source,
            title: img.title,
            domain: img.domain,
            url: img.url,
            imageType: img.imageType,
          })),
          null,
          2,
        ),
        rawOutput: JSON.stringify(
          retrievedImages.map((img) => ({
            label: img.label || img.source,
            title: img.title,
            domain: img.domain,
            url: img.url,
            imageType: img.imageType,
          })),
          null,
          2,
        ),
        usedFallback: ifRes.usedFallback,
      });
    } else {
      updateStep({
        agentId: 'imageFinder',
        name: ifCfg.name || 'Image Finder',
        icon: ifCfg.icon || '🖼️',
        status: 'skipped',
        providerName: ifRes.providerName,
        model: ifRes.model,
        durationMs: duration,
        summary: `No visual assets found or generated for "${searchQuery}".`,
      });
    }
  }

  let cleanedFinalAnswer = stripConversationalMetaText(finalAnswer).replace(/###\s*###\s*/g, '### ').replace(/(?:###\s*){2,}/g, '### ');

  // If Wikidata was requested (needsWikidata is true), guarantee the "=== WIKIDATA ===" section is visible in the report output
  if (!isSearchOverride && !isWebFetch && plannerOutput.needsWikidata) {
    const wdSection = wikidataReportSection || formatWikidataForReport(null);
    if (!cleanedFinalAnswer.includes('=== WIKIDATA ===')) {
      cleanedFinalAnswer = cleanedFinalAnswer.trim()
        ? `${cleanedFinalAnswer.trim()}\n\n${wdSection}`
        : wdSection;
    }
  }

  // Ensure no "=== WIKIPEDIA ===" section header or block is displayed in the final report output per user mandate
  cleanedFinalAnswer = cleanedFinalAnswer
    .replace(/(?:\r?\n)*={3,}\s*WIKIPEDIA\s*={3,}[\s\S]*?(?=(?:\r?\n={3,}|\r?\n#{1,3}\s|\r?\n\r?\n\r?\n|$))/gi, '')
    .trim();

  return {
    answer: cleanedFinalAnswer,
    steps,
    sources: isWebFetch ? [] : sourcesCollected,
    diagramSvg: isWebFetch ? undefined : diagramSvg,
    chartData: isWebFetch ? undefined : chartData,
    images: isWebFetch ? [] : retrievedImages,
    retrievedDocChunks: !isWebFetch && retrievedDocChunks && retrievedDocChunks.length > 0 ? retrievedDocChunks : undefined,
    promptImageVariations: isWebFetch ? undefined : promptImageVariationsResult,
    promptImageRoughIdea: isWebFetch ? undefined : promptImageRoughIdeaResult,
  };
}
