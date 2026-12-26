"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Capabilities, fetchCapabilities } from "@/lib/api";

export type Theme = "light" | "dark";

type AppContextValue = {
  theme: Theme;
  toggleTheme: () => void;
  recentTools: string[];
  recordRecentTool: (slug: string) => void;
  setPendingFile: (file: File | null) => void;
  consumePendingFile: () => File | null;
  capabilities: Capabilities | null;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  sidebarCollapsed: boolean;
  toggleSidebarCollapsed: () => void;
};

const AppContext = createContext<AppContextValue | null>(null);

const THEME_KEY = "pdf-toolkit-theme";
const RECENT_KEY = "pdf-toolkit-recent";
const SIDEBAR_KEY = "pdf-toolkit-sidebar-collapsed";

export default function Providers({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>("light");
  const [recentTools, setRecentTools] = useState<string[]>([]);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const pendingFileRef = useRef<File | null>(null);

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem(THEME_KEY);
      if (savedTheme === "dark" || savedTheme === "light") {
        setTheme(savedTheme);
        document.documentElement.dataset.theme = savedTheme;
      } else if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
        setTheme("dark");
        document.documentElement.dataset.theme = "dark";
      }
      const savedRecent = localStorage.getItem(RECENT_KEY);
      if (savedRecent) {
        const parsed = JSON.parse(savedRecent);
        if (Array.isArray(parsed)) setRecentTools(parsed.filter((s) => typeof s === "string").slice(0, 6));
      }
      const savedCollapsed = localStorage.getItem(SIDEBAR_KEY);
      if (savedCollapsed === "1") setSidebarCollapsed(true);
    } catch {
      // ignore storage errors
    }

    const controller = new AbortController();
    fetchCapabilities(controller.signal).then((caps) => {
      if (caps) setCapabilities(caps);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: Theme = prev === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const recordRecentTool = useCallback((slug: string) => {
    setRecentTools((prev) => {
      const next = [slug, ...prev.filter((item) => item !== slug)].slice(0, 6);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const setPendingFile = useCallback((file: File | null) => {
    pendingFileRef.current = file;
  }, []);

  const consumePendingFile = useCallback(() => {
    const file = pendingFileRef.current;
    pendingFileRef.current = null;
    return file;
  }, []);

  return (
    <AppContext.Provider
      value={{
        theme,
        toggleTheme,
        recentTools,
        recordRecentTool,
        setPendingFile,
        consumePendingFile,
        capabilities,
        commandOpen,
        setCommandOpen,
        sidebarOpen,
        setSidebarOpen,
        sidebarCollapsed,
        toggleSidebarCollapsed,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside Providers");
  return ctx;
}
