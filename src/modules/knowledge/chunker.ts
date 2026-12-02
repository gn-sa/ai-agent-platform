const DEFAULT_MAX_CHUNK_SIZE = 800;
const DEFAULT_OVERLAP = 100;

const STOPWORDS = new Set([
  "a",
  "ao",
  "aos",
  "as",
  "com",
  "como",
  "da",
  "das",
  "de",
  "do",
  "dos",
  "e",
  "em",
  "entre",
  "essa",
  "esse",
  "esta",
  "este",
  "foi",
  "for",
  "isso",
  "isto",
  "mas",
  "na",
  "nao",
  "nas",
  "no",
  "nos",
  "o",
  "os",
  "ou",
  "para",
  "pela",
  "pelo",
  "por",
  "qual",
  "quais",
  "quando",
  "que",
  "quem",
  "se",
  "sem",
  "ser",
  "sim",
  "sobre",
  "sua",
  "suas",
  "seu",
  "seus",
  "tem",
  "uma",
  "umas",
  "uns",
  "the",
  "and",
  "with",
  "that",
  "this",
  "what",
  "where",
  "when",
  "how"
]);

function splitLongSegment(
  segment: string,
  maxSize: number,
  overlap: number
): string[] {
  const sentences = segment.split(/(?<=[.!?])\s+/).filter((s) => s.length > 0);
  const parts: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    if (sentence.length > maxSize) {
      if (current.length > 0) {
        parts.push(current.trim());
        current = "";
      }
      let start = 0;
      while (start < sentence.length) {
        let end = Math.min(start + maxSize, sentence.length);
        if (end < sentence.length) {
          const lastSpace = sentence.lastIndexOf(" ", end);
          if (lastSpace > start + Math.floor(maxSize / 2)) {
            end = lastSpace;
          }
        }
        parts.push(sentence.slice(start, end).trim());
        if (end >= sentence.length) {
          break;
        }
        start = Math.max(end - overlap, start + 1);
      }
      continue;
    }

    const candidate = current.length > 0 ? `${current} ${sentence}` : sentence;
    if (candidate.length <= maxSize) {
      current = candidate;
    } else {
      parts.push(current.trim());
      const tail = current.slice(-overlap).trim();
      current =
        tail.length > 0 && tail.length + 1 + sentence.length <= maxSize
          ? `${tail} ${sentence}`
          : sentence;
    }
  }

  if (current.trim().length > 0) {
    parts.push(current.trim());
  }

  return parts;
}

export function chunkKnowledgeText(
  rawText: string,
  maxChunkSize = DEFAULT_MAX_CHUNK_SIZE,
  overlap = DEFAULT_OVERLAP
): string[] {
  const normalized = rawText.replace(/\r\n?/g, "\n").trim();
  if (normalized.length === 0) {
    return [];
  }

  if (normalized.length <= maxChunkSize) {
    return [normalized];
  }

  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const chunks: string[] = [];
  let current = "";

  for (const paragraph of paragraphs) {
    if (paragraph.length > maxChunkSize) {
      if (current.length > 0) {
        chunks.push(current.trim());
        current = "";
      }
      const subParts = splitLongSegment(paragraph, maxChunkSize, overlap);
      chunks.push(...subParts);
      continue;
    }

    const candidate = current.length > 0 ? `${current}\n\n${paragraph}` : paragraph;
    if (candidate.length <= maxChunkSize) {
      current = candidate;
    } else {
      chunks.push(current.trim());
      const tail = current.slice(-overlap).trim();
      current =
        tail.length > 0 && tail.length + 2 + paragraph.length <= maxChunkSize
          ? `${tail}\n\n${paragraph}`
          : paragraph;
    }
  }

  if (current.trim().length > 0) {
    chunks.push(current.trim());
  }

  return chunks.length > 0 ? chunks : [normalized];
}

export function normalizeSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function extractSearchTerms(query: string): string[] {
  const normalized = normalizeSearchText(query);
  const tokens = normalized.match(/[a-z0-9]+/g) ?? [];
  const unique = new Set<string>();

  for (const token of tokens) {
    if (token.length >= 3 && !STOPWORDS.has(token)) {
      unique.add(token);
    }
  }

  return Array.from(unique);
}

export function scoreChunkRelevance(
  queryTerms: string[],
  documentTitle: string,
  chunkContent: string
): number {
  if (queryTerms.length === 0) {
    return 0;
  }

  const normalizedTitle = normalizeSearchText(documentTitle);
  const normalizedContent = normalizeSearchText(chunkContent);

  let score = 0;
  for (const term of queryTerms) {
    let matched = false;
    if (normalizedContent.includes(term)) {
      matched = true;
      // Pontuação extra por frequência moderada no trecho
      const occurrences = normalizedContent.split(term).length - 1;
      score += 2 + Math.min(occurrences - 1, 3) * 0.5;
    }
    if (normalizedTitle.includes(term)) {
      matched = true;
      score += 1.5;
    }
    if (matched) {
      score += 1;
    }
  }

  return score;
}
