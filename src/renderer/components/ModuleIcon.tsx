import React from "react";
import {
  Activity,
  ArrowLeftRight,
  Bot,
  ClipboardList,
  Clock3,
  CloudSun,
  Cpu,
  FolderInput,
  Globe,
  LayoutGrid,
  Link2,
  Music2,
  Send,
  Sparkles,
  StickyNote,
  Timer,
  Zap,
} from "lucide-react";

const ICON_MAP: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  LayoutGrid,
  Music2,
  Cpu,
  StickyNote,
  Timer,
  ClipboardList,
  FolderInput,
  CloudSun,
  Clock3,
  ArrowLeftRight,
  Globe,
  Link2,
  Zap,
  Activity,
  Send,
  Sparkles,
  Bot,
};

export const ModuleIcon: React.FC<{
  name: string;
  size?: number;
  className?: string;
}> = ({ name, size = 15, className }) => {
  const Icon = ICON_MAP[name] || LayoutGrid;
  return <Icon size={size} className={className} />;
};
