import React, { useState, useEffect } from 'react';
import { 
  Folder, X, HardDrive, ChevronRight, Search, 
  FolderOpen, CornerLeftUp 
} from 'lucide-react';
import { SystemDrive } from '../types';
import { ControllerBadge } from './ControllerBadge';
import { isAppInputActive } from '../hooks/inputGate';

interface FolderPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectFolder: (path: string) => void;
  availableDrives: SystemDrive[];
}

export const FolderPickerModal: React.FC<FolderPickerModalProps> = ({
  isOpen,
  onClose,
  onSelectFolder,
  availableDrives,
}) => {
  const defaultDrive =
    availableDrives.find((d) => d.driveLetter.toUpperCase() !== 'C')?.root ||
    availableDrives[0]?.root ||
    'C:\\';
  const [currentPath, setCurrentPath] = useState<string>(defaultDrive);
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [directories, setDirectories] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [focusedIndex, setFocusedIndex] = useState<number>(0);

  const prevIsOpenRef = React.useRef(false);

  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      const initialDrive = availableDrives.find(d => d.root.toUpperCase().startsWith('D'))?.root || availableDrives[0]?.root || 'C:\\';
      loadDirectory(initialDrive);
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen]);

  const toAbsolutePath = (targetPath: string) => {
    if (!targetPath) return currentPath;
    if (/^[A-Za-z]:[\\/]/.test(targetPath) || targetPath.startsWith('\\\\')) {
      return targetPath;
    }
    const base = currentPath.replace(/[\\/]+$/, '');
    return `${base}\\${targetPath}`;
  };

  const loadDirectory = async (targetPath: string) => {
    setIsLoading(true);
    try {
      const absolute = toAbsolutePath(targetPath);
      const res = await fetch(`/api/explore?path=${encodeURIComponent(absolute)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setCurrentPath(data.currentPath);
          setParentPath(data.parentPath);
          setDirectories(data.directories || []);
          setSearchQuery('');
          setFocusedIndex(0);
        }
      }
    } catch (e) {
      console.error('Failed to explore directory', e);
    } finally {
      setIsLoading(false);
    }
  };

  const filteredDirs = directories.filter(d => 
    d.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const focusedIndexRef = React.useRef(0);
  const filteredDirsRef = React.useRef<string[]>(filteredDirs);
  const parentPathRef = React.useRef<string | null>(parentPath);
  const currentPathRef = React.useRef(currentPath);
  const loadDirectoryRef = React.useRef(loadDirectory);
  const onCloseRef = React.useRef(onClose);
  const onSelectFolderRef = React.useRef(onSelectFolder);

  useEffect(() => {
    focusedIndexRef.current = focusedIndex;
  }, [focusedIndex]);

  useEffect(() => {
    filteredDirsRef.current = filteredDirs;
  }, [filteredDirs]);

  useEffect(() => {
    parentPathRef.current = parentPath;
    currentPathRef.current = currentPath;
  }, [parentPath, currentPath]);

  useEffect(() => {
    loadDirectoryRef.current = loadDirectory;
    onCloseRef.current = onClose;
    onSelectFolderRef.current = onSelectFolder;
  });

  useEffect(() => {
    if (!isOpen) return;
    const el = document.querySelector(`[data-folder-row="${focusedIndex}"]`);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [isOpen, focusedIndex]);

  // Stable gamepad loop — do not restart on every focus change (that caused skipping)
  useEffect(() => {
    if (!isOpen) return;

    let animId = 0;
    let lastNav = 0;
    let prevButtons: boolean[] = [];

    const poll = () => {
      const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = gamepads.find((g) => g && g.connected);
      const now = Date.now();

      if (!isAppInputActive()) {
        if (gp) prevButtons = gp.buttons.map(() => true);
        lastNav = now;
        animId = requestAnimationFrame(poll);
        return;
      }

      if (gp) {
        const dirs = filteredDirsRef.current;
        const idx = focusedIndexRef.current;
        const dUp = gp.buttons[12]?.pressed || gp.axes[1] < -0.5;
        const dDown = gp.buttons[13]?.pressed || gp.axes[1] > 0.5;
        const bA = gp.buttons[0]?.pressed;
        const bB = gp.buttons[1]?.pressed;
        const bX = gp.buttons[2]?.pressed;

        if (now - lastNav > 200) {
          if (dUp) {
            setFocusedIndex((prev) => Math.max(0, prev - 1));
            lastNav = now;
          } else if (dDown) {
            setFocusedIndex((prev) => Math.min(Math.max(0, dirs.length - 1), prev + 1));
            lastNav = now;
          }
        }

        if (bA && !prevButtons[0]) {
          if (dirs[idx]) {
            loadDirectoryRef.current(dirs[idx]);
          }
        }

        if (bX && !prevButtons[2]) {
          onSelectFolderRef.current(currentPathRef.current);
          onCloseRef.current();
        }

        if (bB && !prevButtons[1]) {
          if (parentPathRef.current) {
            loadDirectoryRef.current(parentPathRef.current);
          } else {
            onCloseRef.current();
          }
        }

        prevButtons = gp.buttons.map((b) => b.pressed);
      }

      animId = requestAnimationFrame(poll);
    };

    animId = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(animId);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelectCurrent = () => {
    onSelectFolder(currentPath);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/80 backdrop-blur-md animate-fade-in select-none">
      <div className="relative w-full max-w-2xl max-h-[85vh] bg-[#08090c] border border-white/[0.08] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-white/[0.06] border border-white/[0.1] flex items-center justify-center text-white">
              <FolderOpen className="w-4 h-4 text-white/85" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-white tracking-tight">Select game or ROM directory</h3>
              <p className="text-xs text-white/50">Browse local drives and folders</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] active:scale-95 flex items-center justify-center text-white/75 hover:text-white transition-all cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Drive Selector */}
        <div className="px-5 py-2.5 bg-white/[0.02] border-b border-white/[0.08] flex items-center gap-2 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
          <span className="text-xs font-medium text-white/45 mr-1">Drives:</span>
          {availableDrives.map(d => {
            const isActive = currentPath.toUpperCase().startsWith(d.root.toUpperCase());
            return (
              <button
                key={d.root}
                onClick={() => loadDirectory(d.root)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold font-mono transition-all flex items-center gap-1.5 cursor-pointer ${
                  isActive 
                    ? 'bg-white/[0.14] text-white border border-white/20 shadow-sm' 
                    : 'bg-white/[0.03] border border-white/[0.08] text-white/65 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <HardDrive className="w-3.5 h-3.5" />
                <span>{d.root}</span>
              </button>
            );
          })}
        </div>

        {/* Current Path Bar & Quick Up Button */}
        <div className="p-4 bg-white/[0.02] border-b border-white/[0.08] flex items-center gap-2">
          <button
            onClick={() => parentPath && loadDirectory(parentPath)}
            disabled={!parentPath}
            className={`p-2 rounded-xl border flex items-center justify-center transition-all ${
              parentPath 
                ? 'bg-white/[0.06] border-white/[0.12] text-white hover:bg-white/[0.12] cursor-pointer' 
                : 'bg-white/[0.02] border-white/[0.05] text-white/25 cursor-not-allowed'
            }`}
            title="Go up one directory"
          >
            <CornerLeftUp className="w-4 h-4" />
          </button>

          <div className="flex-1 px-3.5 py-2 rounded-xl bg-black/45 border border-white/[0.1] font-mono text-xs text-white/90 truncate">
            {currentPath}
          </div>

          <button
            onClick={handleSelectCurrent}
            className="console-btn-primary py-2 px-4 text-xs shrink-0 flex items-center gap-1.5 cursor-pointer"
          >
            <ControllerBadge button="X" size="sm" />
            <span>Select folder</span>
          </button>
        </div>

        {/* Search / Filter Folder Input */}
        <div className="p-3 border-b border-white/[0.06]">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.08] text-xs">
            <Search className="w-3.5 h-3.5 text-white/40" />
            <input
              type="text"
              placeholder="Filter folder names..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-transparent text-white placeholder-white/40 focus:outline-none select-text"
            />
          </div>
        </div>

        {/* Subdirectories List */}
        <div className="p-4 overflow-y-auto flex-1 space-y-1.5" style={{ scrollbarWidth: 'none' }}>
          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center text-white/50 text-xs">
              <span>Reading folder contents...</span>
            </div>
          ) : filteredDirs.length > 0 ? (
            filteredDirs.map((dir, index) => {
              const name = dir.split('\\').filter(Boolean).pop() || dir;
              const isFocused = index === focusedIndex;
              return (
                <div
                  key={dir}
                  data-folder-row={index}
                  onClick={() => {
                    setFocusedIndex(index);
                    loadDirectory(dir);
                  }}
                  className={`w-full p-2.5 rounded-xl border flex items-center justify-between text-xs transition-all cursor-pointer ${
                    isFocused
                      ? 'bg-white/[0.12] text-white border-white/30 ring-2 ring-white/40'
                      : 'bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.07] hover:border-white/[0.15] text-white/90'
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <Folder className={`w-4 h-4 shrink-0 ${isFocused ? 'text-white' : 'text-white/55'}`} />
                    <span className="font-medium truncate">{name}</span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-white/40 shrink-0" />
                </div>
              );
            })
          ) : (
            <div className="py-12 text-center text-white/40 text-xs">
              No subdirectories found in this folder.
            </div>
          )}
        </div>

        {/* Footer Controller Navigation Bar */}
        <div className="px-5 py-3 bg-white/[0.02] border-t border-white/[0.08] flex items-center justify-between text-xs text-white/55">
          <div className="flex items-center gap-5">
            <span className="flex items-center gap-1.5">
              <ControllerBadge button="A" size="sm" />
              <span>Open folder</span>
            </span>
            <span className="flex items-center gap-1.5">
              <ControllerBadge button="X" size="sm" />
              <span>Select current</span>
            </span>
            <span className="flex items-center gap-1.5">
              <ControllerBadge button="B" size="sm" />
              <span>Back</span>
            </span>
          </div>

          <button
            onClick={onClose}
            className="console-btn-secondary px-4 py-1.5 rounded-lg text-xs cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
