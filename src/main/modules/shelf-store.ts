import crypto from "crypto";
import { EventEmitter } from "events";
import fs from "fs";
import path from "path";

export interface ShelfFileItem {
  id: string;
  name: string;
  storedPath: string;
  originalPath: string;
  sizeBytes: number;
  isCopy: boolean;
  addedAt: number;
}

export interface FileShelf {
  id: string;
  name: string;
  mode: "reference" | "copy";
  items: ShelfFileItem[];
  createdAt: number;
}

export class ShelfStore extends EventEmitter {
  private filePath: string;
  private copiesDir: string;
  private shelves: FileShelf[] = [];

  constructor(userDataDir: string) {
    super();
    this.filePath = path.join(userDataDir, "shelves.json");
    this.copiesDir = path.join(userDataDir, "shelf-copies");
    this.shelves = this.load();
  }

  private load(): FileShelf[] {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return [
      {
        id: "desk",
        name: "Desk",
        mode: "reference",
        items: [],
        createdAt: Date.now(),
      },
    ];
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.shelves, null, 2), "utf8");
    } catch {
      // ignore
    }
  }

  list(): FileShelf[] {
    return this.shelves;
  }

  createShelf(name: string, mode: "reference" | "copy" = "reference"): FileShelf {
    const shelf: FileShelf = {
      id: crypto.randomUUID(),
      name: name.trim().slice(0, 40) || "Shelf",
      mode,
      items: [],
      createdAt: Date.now(),
    };
    this.shelves.push(shelf);
    this.save();
    this.emit("change", this.shelves);
    return shelf;
  }

  setShelfMode(shelfId: string, mode: "reference" | "copy"): FileShelf[] {
    this.shelves = this.shelves.map((s) => (s.id === shelfId ? { ...s, mode } : s));
    this.save();
    this.emit("change", this.shelves);
    return this.shelves;
  }

  addFiles(shelfId: string, filePaths: string[]): FileShelf[] {
    const shelf = this.shelves.find((s) => s.id === shelfId) ?? this.shelves[0];
    if (!shelf) return this.shelves;

    for (const srcPath of filePaths) {
      if (!srcPath || !fs.existsSync(srcPath)) continue;
      let stat: fs.Stats;
      try {
        stat = fs.statSync(srcPath);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;

      const baseName = path.basename(srcPath);
      let storedPath = srcPath;
      let isCopy = false;

      if (shelf.mode === "copy") {
        const shelfDir = path.join(this.copiesDir, shelf.id);
        fs.mkdirSync(shelfDir, { recursive: true });
        storedPath = path.join(shelfDir, `${Date.now()}-${baseName}`);
        try {
          fs.copyFileSync(srcPath, storedPath);
          isCopy = true;
        } catch {
          storedPath = srcPath;
        }
      }

      if (shelf.items.some((i) => i.storedPath === storedPath)) continue;

      shelf.items.unshift({
        id: crypto.randomUUID(),
        name: baseName,
        storedPath,
        originalPath: srcPath,
        sizeBytes: stat.size,
        isCopy,
        addedAt: Date.now(),
      });
    }

    this.save();
    this.emit("change", this.shelves);
    return this.shelves;
  }

  removeItem(shelfId: string, itemId: string): FileShelf[] {
    const shelf = this.shelves.find((s) => s.id === shelfId);
    if (!shelf) return this.shelves;
    const victim = shelf.items.find((i) => i.id === itemId);
    if (victim?.isCopy && victim.storedPath.startsWith(this.copiesDir)) {
      try {
        fs.unlinkSync(victim.storedPath);
      } catch {
        // ignore
      }
    }
    shelf.items = shelf.items.filter((i) => i.id !== itemId);
    this.save();
    this.emit("change", this.shelves);
    return this.shelves;
  }

  clearShelf(shelfId: string): FileShelf[] {
    const shelf = this.shelves.find((s) => s.id === shelfId);
    if (!shelf) return this.shelves;
    for (const item of shelf.items) {
      if (item.isCopy && item.storedPath.startsWith(this.copiesDir)) {
        try {
          fs.unlinkSync(item.storedPath);
        } catch {
          // ignore
        }
      }
    }
    shelf.items = [];
    this.save();
    this.emit("change", this.shelves);
    return this.shelves;
  }

  deleteShelf(shelfId: string): FileShelf[] {
    if (this.shelves.length <= 1) return this.shelves;
    this.clearShelf(shelfId);
    this.shelves = this.shelves.filter((s) => s.id !== shelfId);
    this.save();
    this.emit("change", this.shelves);
    return this.shelves;
  }
}
