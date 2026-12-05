import crypto from "crypto";
import { EventEmitter } from "events";
import fs from "fs";
import path from "path";
import {
  classifyClipboardText,
  isImageWithinLimit,
  looksLikeSensitiveSecret,
  pruneClipboardHistory,
  type ClipboardItem,
} from "../../shared/clipboard-filter";
import type { ClipboardEventPayload } from "../sidecar";
import type { SettingsStore } from "../settings";

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export class ClipboardStore extends EventEmitter {
  private filePath: string;
  private items: ClipboardItem[] = [];
  private paused = false;

  constructor(
    userDataDir: string,
    private readonly settingsStore: SettingsStore,
    private readonly safeStorage?: SafeStorageLike
  ) {
    super();
    this.filePath = path.join(userDataDir, "clipboard.dat");
    this.items = this.load();
  }

  private load(): ClipboardItem[] {
    try {
      if (!fs.existsSync(this.filePath)) return [];
      const raw = fs.readFileSync(this.filePath);
      const text =
        this.safeStorage?.isEncryptionAvailable() && !raw.toString("utf8").trimStart().startsWith("[")
          ? this.safeStorage.decryptString(raw)
          : raw.toString("utf8");
      const arr = JSON.parse(text);
      if (Array.isArray(arr)) {
        const s = this.settingsStore.get();
        return pruneClipboardHistory(arr, s.clipboardMaxItems, s.clipboardRetentionDays);
      }
    } catch {
      // corrupted or different machine key -> start fresh
    }
    return [];
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const json = JSON.stringify(this.items);
      if (this.safeStorage?.isEncryptionAvailable()) {
        const encrypted = this.safeStorage.encryptString(json);
        fs.writeFileSync(this.filePath, encrypted);
      } else {
        fs.writeFileSync(this.filePath, json, "utf8");
      }
    } catch {
      // ignore
    }
  }

  isEncryptedAtRest(): boolean {
    return Boolean(this.safeStorage?.isEncryptionAvailable());
  }

  isPaused(): boolean {
    return this.paused || !this.settingsStore.get().clipboardEnabled;
  }

  setPaused(paused: boolean): boolean {
    this.paused = paused;
    this.emit("change", this.getState());
    return this.isPaused();
  }

  ingestEvent(ev: ClipboardEventPayload): ClipboardItem | null {
    if (this.isPaused()) return null;

    let item: ClipboardItem | null = null;
    const now = Date.now();

    if ((ev.kind === "text" || ev.kind === "link") && ev.text) {
      if (looksLikeSensitiveSecret(ev.text)) return null;
      const text = ev.text;
      // Avoid immediate duplicate at top of unpinned history
      if (this.items[0]?.text === text) return null;
      const kind = classifyClipboardText(text);
      item = {
        id: crypto.randomUUID(),
        kind,
        text,
        preview: text.replace(/\s+/g, " ").trim().slice(0, 140),
        pinned: false,
        createdAt: now,
        byteSize: Buffer.byteLength(text, "utf8"),
      };
    } else if (ev.kind === "files" && Array.isArray(ev.files) && ev.files.length > 0) {
      const preview =
        ev.files.length === 1
          ? path.basename(ev.files[0])
          : `${path.basename(ev.files[0])} +${ev.files.length - 1} more`;
      if (
        this.items[0]?.kind === "files" &&
        JSON.stringify(this.items[0].files) === JSON.stringify(ev.files)
      ) {
        return null;
      }
      item = {
        id: crypto.randomUUID(),
        kind: "files",
        files: ev.files.slice(0, 40),
        preview,
        pinned: false,
        createdAt: now,
        byteSize: ev.files.join("").length,
      };
    } else if (ev.kind === "image" && ev.imageBase64) {
      if (!isImageWithinLimit(ev.imageBase64)) return null;
      if (this.items[0]?.kind === "image" && this.items[0]?.imageBase64 === ev.imageBase64) {
        return null;
      }
      item = {
        id: crypto.randomUUID(),
        kind: "image",
        imageBase64: ev.imageBase64,
        width: ev.width,
        height: ev.height,
        preview: `Image ${ev.width || "?"}×${ev.height || "?"}`,
        pinned: false,
        createdAt: now,
        byteSize: Math.ceil((ev.imageBase64.length * 3) / 4),
      };
    }

    if (!item) return null;

    const s = this.settingsStore.get();
    this.items = pruneClipboardHistory(
      [item, ...this.items],
      s.clipboardMaxItems,
      s.clipboardRetentionDays
    );
    this.save();
    this.emit("change", this.getState());
    return item;
  }

  togglePin(id: string): ClipboardItem[] {
    this.items = this.items.map((item) =>
      item.id === id ? { ...item, pinned: !item.pinned } : item
    );
    const s = this.settingsStore.get();
    this.items = pruneClipboardHistory(this.items, s.clipboardMaxItems, s.clipboardRetentionDays);
    this.save();
    this.emit("change", this.getState());
    return this.items;
  }

  deleteItem(id: string): ClipboardItem[] {
    this.items = this.items.filter((i) => i.id !== id);
    this.save();
    this.emit("change", this.getState());
    return this.items;
  }

  clearUnpinned(): ClipboardItem[] {
    this.items = this.items.filter((i) => i.pinned);
    this.save();
    this.emit("change", this.getState());
    return this.items;
  }

  clearAll(): ClipboardItem[] {
    this.items = [];
    this.save();
    this.emit("change", this.getState());
    return this.items;
  }

  getItem(id: string): ClipboardItem | undefined {
    return this.items.find((i) => i.id === id);
  }

  getState(): { items: ClipboardItem[]; paused: boolean; encrypted: boolean } {
    return {
      items: this.items,
      paused: this.isPaused(),
      encrypted: this.isEncryptedAtRest(),
    };
  }
}
