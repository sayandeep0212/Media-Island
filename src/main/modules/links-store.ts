import crypto from "crypto";
import { EventEmitter } from "events";
import fs from "fs";
import path from "path";

export interface SearchEngineItem {
  id: string;
  name: string;
  urlTemplate: string; // includes {q}
  builtin?: boolean;
}

export interface SavedLinkItem {
  id: string;
  title: string;
  url: string;
  createdAt: number;
}

export interface LinksSnapshot {
  engines: SearchEngineItem[];
  activeEngineId: string;
  savedLinks: SavedLinkItem[];
}

const DEFAULT_ENGINES: SearchEngineItem[] = [
  { id: "google", name: "Google", urlTemplate: "https://www.google.com/search?q={q}", builtin: true },
  { id: "ddg", name: "DuckDuckGo", urlTemplate: "https://duckduckgo.com/?q={q}", builtin: true },
  { id: "github", name: "GitHub", urlTemplate: "https://github.com/search?q={q}", builtin: true },
  { id: "youtube", name: "YouTube", urlTemplate: "https://www.youtube.com/results?search_query={q}", builtin: true },
  { id: "mdn", name: "MDN", urlTemplate: "https://developer.mozilla.org/en-US/search?q={q}", builtin: true },
];

export class LinksStore extends EventEmitter {
  private filePath: string;
  private state: LinksSnapshot;

  constructor(userDataDir: string) {
    super();
    this.filePath = path.join(userDataDir, "links.json");
    this.state = this.load();
  }

  private load(): LinksSnapshot {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8")) as Partial<LinksSnapshot>;
        return {
          engines: parsed.engines?.length ? parsed.engines : DEFAULT_ENGINES,
          activeEngineId: parsed.activeEngineId || "google",
          savedLinks: Array.isArray(parsed.savedLinks) ? parsed.savedLinks : [],
        };
      }
    } catch {
      // ignore
    }
    return {
      engines: DEFAULT_ENGINES,
      activeEngineId: "google",
      savedLinks: [],
    };
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), "utf8");
    } catch {
      // ignore
    }
  }

  get(): LinksSnapshot {
    return this.state;
  }

  setActiveEngine(engineId: string): LinksSnapshot {
    if (this.state.engines.some((e) => e.id === engineId)) {
      this.state.activeEngineId = engineId;
      this.save();
      this.emit("change", this.state);
    }
    return this.state;
  }

  addCustomEngine(name: string, urlTemplate: string): LinksSnapshot {
    const cleanTemplate = urlTemplate.includes("{q}") ? urlTemplate : `${urlTemplate}{q}`;
    if (!/^https?:\/\//i.test(cleanTemplate)) return this.state;
    const engine: SearchEngineItem = {
      id: crypto.randomUUID(),
      name: name.trim().slice(0, 32) || "Custom",
      urlTemplate: cleanTemplate,
      builtin: false,
    };
    this.state.engines.push(engine);
    this.state.activeEngineId = engine.id;
    this.save();
    this.emit("change", this.state);
    return this.state;
  }

  addSavedLink(url: string, title?: string): LinksSnapshot {
    const trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed)) return this.state;
    if (this.state.savedLinks.some((l) => l.url === trimmed)) return this.state;
    let label = (title || "").trim();
    if (!label) {
      try {
        label = new URL(trimmed).hostname.replace(/^www\./, "");
      } catch {
        label = trimmed.slice(0, 40);
      }
    }
    this.state.savedLinks.unshift({
      id: crypto.randomUUID(),
      title: label.slice(0, 80),
      url: trimmed,
      createdAt: Date.now(),
    });
    this.save();
    this.emit("change", this.state);
    return this.state;
  }

  removeSavedLink(id: string): LinksSnapshot {
    this.state.savedLinks = this.state.savedLinks.filter((l) => l.id !== id);
    this.save();
    this.emit("change", this.state);
    return this.state;
  }
}
