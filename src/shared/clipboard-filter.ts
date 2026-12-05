export type ClipboardKind = "text" | "link" | "image" | "files";

export interface ClipboardItem {
  id: string;
  kind: ClipboardKind;
  text?: string;
  preview: string;
  files?: string[];
  imageBase64?: string;
  width?: number;
  height?: number;
  pinned: boolean;
  createdAt: number;
  byteSize: number;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const URL_REGEX = /^https?:\/\/\S+$/i;

export function classifyClipboardText(text: string): "link" | "text" {
  const trimmed = text.trim();
  return URL_REGEX.test(trimmed) ? "link" : "text";
}

export function looksLikeSensitiveSecret(text: string): boolean {
  const trimmed = text.trim();
  // Skip empty or massive blobs > 512 KB
  if (!trimmed || trimmed.length > 512 * 1024) return true;
  return false;
}

export function isImageWithinLimit(base64Payload: string): boolean {
  const approxBytes = Math.ceil((base64Payload.length * 3) / 4);
  return approxBytes > 0 && approxBytes <= MAX_IMAGE_BYTES;
}

export function pruneClipboardHistory(
  items: ClipboardItem[],
  maxItems: number,
  retentionDays: number,
  nowMs: number = Date.now()
): ClipboardItem[] {
  const cutoffMs = nowMs - retentionDays * 86_400_000;
  const kept = items.filter((item) => item.pinned || item.createdAt >= cutoffMs);
  const pinned = kept.filter((i) => i.pinned);
  const unpinned = kept.filter((i) => !i.pinned);
  const allowedUnpinned = Math.max(0, maxItems - pinned.length);
  return [...pinned, ...unpinned.slice(0, allowedUnpinned)].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.createdAt - a.createdAt;
  });
}
