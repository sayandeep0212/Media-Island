import crypto from "crypto";
import { EventEmitter } from "events";
import fs from "fs";
import path from "path";

export interface NoteEntry {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export class NotesStore extends EventEmitter {
  private filePath: string;
  private notes: NoteEntry[] = [];

  constructor(userDataDir: string) {
    super();
    this.filePath = path.join(userDataDir, "notes.json");
    this.notes = this.load();
  }

  private load(): NoteEntry[] {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.notes, null, 2), "utf8");
    } catch {
      // ignore
    }
  }

  list(): NoteEntry[] {
    return [...this.notes].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
  }

  create(title = "", body = ""): NoteEntry {
    const now = Date.now();
    const note: NoteEntry = {
      id: crypto.randomUUID(),
      title: title.slice(0, 120),
      body,
      pinned: false,
      createdAt: now,
      updatedAt: now,
    };
    this.notes.unshift(note);
    this.save();
    this.emit("change", this.list());
    return note;
  }

  update(id: string, patch: { title?: string; body?: string; pinned?: boolean }): NoteEntry | null {
    const idx = this.notes.findIndex((n) => n.id === id);
    if (idx === -1) return null;
    const updated: NoteEntry = {
      ...this.notes[idx],
      ...(patch.title !== undefined ? { title: patch.title.slice(0, 120) } : {}),
      ...(patch.body !== undefined ? { body: patch.body } : {}),
      ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
      updatedAt: Date.now(),
    };
    this.notes[idx] = updated;
    this.save();
    this.emit("change", this.list());
    return updated;
  }

  remove(id: string): NoteEntry[] {
    this.notes = this.notes.filter((n) => n.id !== id);
    this.save();
    this.emit("change", this.list());
    return this.list();
  }
}
