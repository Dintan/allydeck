import React, { useState, useEffect } from 'react';
import { Search, X, Delete, CornerDownLeft } from 'lucide-react';
import { ControllerBadge } from './ControllerBadge';
import { isAppInputActive } from '../hooks/inputGate';
import { soundEngine } from '../services/sound/soundEngine';

interface VirtualKeyboardProps {
  isOpen: boolean;
  onClose: () => void;
  query: string;
  onChangeQuery: (newQuery: string) => void;
  onSearchSubmit: () => void;
}

const KEY_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M'],
];

export const VirtualKeyboard: React.FC<VirtualKeyboardProps> = ({
  isOpen,
  onClose,
  query,
  onChangeQuery,
  onSearchSubmit,
}) => {
  const [selectedRow, setSelectedRow] = useState<number>(1);
  const [selectedCol, setSelectedCol] = useState<number>(0);
  const selectedRowRef = React.useRef(selectedRow);
  const selectedColRef = React.useRef(selectedCol);
  const queryRef = React.useRef(query);
  const keyboardActionsRef = React.useRef({ onChangeQuery, onSearchSubmit, onClose });

  useEffect(() => {
    selectedRowRef.current = selectedRow;
    selectedColRef.current = selectedCol;
    queryRef.current = query;
    keyboardActionsRef.current = { onChangeQuery, onSearchSubmit, onClose };
  });

  useEffect(() => {
    const maxCols = KEY_ROWS[selectedRow]?.length || 10;
    if (selectedCol >= maxCols) {
      setSelectedCol(maxCols - 1);
    }
  }, [selectedRow, selectedCol]);

  // Stable gamepad loop — do not restart on every key focus / query change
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
        const dUp = gp.buttons[12]?.pressed || gp.axes[1] < -0.5;
        const dDown = gp.buttons[13]?.pressed || gp.axes[1] > 0.5;
        const dLeft = gp.buttons[14]?.pressed || gp.axes[0] < -0.5;
        const dRight = gp.buttons[15]?.pressed || gp.axes[0] > 0.5;

        const bA = gp.buttons[0]?.pressed;
        const bB = gp.buttons[1]?.pressed;
        const bX = gp.buttons[2]?.pressed;
        const bY = gp.buttons[3]?.pressed;
        const bStart = gp.buttons[9]?.pressed;

        const row = selectedRowRef.current;
        const col = selectedColRef.current;
        const actions = keyboardActionsRef.current;

        if (now - lastNav > 200) {
          if (dUp) {
            setSelectedRow((r) => Math.max(0, r - 1));
            lastNav = now;
          } else if (dDown) {
            setSelectedRow((r) => Math.min(KEY_ROWS.length - 1, r + 1));
            lastNav = now;
          } else if (dLeft) {
            setSelectedCol((c) => Math.max(0, c - 1));
            lastNav = now;
          } else if (dRight) {
            setSelectedCol((c) => {
              const maxCols = KEY_ROWS[selectedRowRef.current]?.length || 10;
              return Math.min(maxCols - 1, c + 1);
            });
            lastNav = now;
          }
        }

        if (bA && !prevButtons[0]) {
          const char = KEY_ROWS[row]?.[col];
          if (char) {
            soundEngine.playNavMove();
            actions.onChangeQuery(queryRef.current + char);
          }
        }
        if (bX && !prevButtons[2]) {
          soundEngine.playNavMove();
          actions.onChangeQuery(queryRef.current.slice(0, -1));
        }
        if (bY && !prevButtons[3]) {
          soundEngine.playNavMove();
          actions.onChangeQuery(queryRef.current + ' ');
        }
        if (bB && !prevButtons[1]) {
          soundEngine.playBack();
          actions.onClose();
        }
        if (bStart && !prevButtons[9]) {
          soundEngine.playSelect();
          actions.onSearchSubmit();
          actions.onClose();
        }

        prevButtons = gp.buttons.map((b) => b.pressed);
      }

      animId = requestAnimationFrame(poll);
    };

    animId = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(animId);
  }, [isOpen]);

  // Keyboard-only users keep an escape hatch inside the keyboard surface
  // (the global pipeline is disabled while this is open).
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        soundEngine.playBack();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const handleKeyPress = (char: string) => {
    soundEngine.playNavMove();
    onChangeQuery(query + char);
  };

  const handleBackspace = () => {
    soundEngine.playNavMove();
    onChangeQuery(query.slice(0, -1));
  };

  const handleClear = () => {
    soundEngine.playBack();
    onChangeQuery('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:p-6 bg-black/70 backdrop-blur-sm animate-launch-fade select-none">
      <div className="w-full max-w-2xl bg-[#090a0f]/98 border border-white/[0.08] rounded-2xl shadow-2xl p-5 space-y-3.5">
        {/* Search Input Display */}
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
          <Search className="w-4 h-4 text-white/60" />
          <input
            type="text"
            placeholder="Type title name..."
            value={query}
            onChange={(e) => onChangeQuery(e.target.value)}
            autoFocus
            className="w-full bg-transparent text-white placeholder-white/40 text-sm font-medium focus:outline-none"
          />
          {query && (
            <button
              onClick={handleClear}
              className="p-1 rounded-full text-white/40 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* On-Screen Keyboard Rows */}
        <div className="space-y-1.5 select-none">
          {KEY_ROWS.map((row, rIdx) => (
            <div key={rIdx} className="flex justify-center gap-1">
              {row.map((k, cIdx) => {
                const isFocused = selectedRow === rIdx && selectedCol === cIdx;
                return (
                  <button
                    key={k}
                    onClick={() => {
                      setSelectedRow(rIdx);
                      setSelectedCol(cIdx);
                      handleKeyPress(k);
                    }}
                    className={`w-10 h-10 sm:w-11 sm:h-11 rounded-lg border font-bold text-xs transition-all flex items-center justify-center cursor-pointer ${
                      isFocused
                        ? 'bg-white text-black border-white shadow-xl scale-110 z-10 ring-2 ring-white/60 font-black'
                        : 'bg-white/[0.04] hover:bg-white/[0.08] active:bg-white/20 border-white/[0.08] text-white/90'
                    }`}
                  >
                    {k}
                  </button>
                );
              })}
            </div>
          ))}

          {/* Bottom Action Row (Space, Backspace, Enter) */}
          <div className="flex justify-center gap-1.5 pt-1">
            <button
              onClick={() => handleKeyPress(' ')}
              className="px-6 h-9 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] active:bg-white/[0.12] border border-white/[0.08] font-bold text-xs text-white/80 transition-all cursor-pointer flex items-center gap-1.5"
            >
              <ControllerBadge button="Y" size="sm" />
              <span>SPACE</span>
            </button>
            <button
              onClick={handleBackspace}
              className="px-4 h-9 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] active:bg-white/[0.12] border border-white/[0.08] font-bold text-xs text-white/80 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <ControllerBadge button="X" size="sm" />
              <Delete className="w-3.5 h-3.5" />
              <span>DEL</span>
            </button>
            <button
              onClick={() => {
                soundEngine.playSelect();
                onSearchSubmit();
                onClose();
              }}
              className="px-5 h-9 rounded-lg console-btn-primary active:scale-95 text-white font-bold text-xs transition-all flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <ControllerBadge button="Menu" size="sm" />
              <CornerDownLeft className="w-3.5 h-3.5" />
              <span>DONE</span>
            </button>
          </div>

          {/* Gamepad Prompt Hint */}
          <div className="flex items-center justify-center gap-4 pt-2 border-t border-white/[0.06] text-[10px] text-white/40">
            <span className="flex items-center gap-1">
              <ControllerBadge button="A" size="sm" />
              <span>Type</span>
            </span>
            <span className="flex items-center gap-1">
              <ControllerBadge button="X" size="sm" />
              <span>Delete</span>
            </span>
            <span className="flex items-center gap-1">
              <ControllerBadge button="Y" size="sm" />
              <span>Space</span>
            </span>
            <span className="flex items-center gap-1">
              <ControllerBadge button="B" size="sm" />
              <span>Close</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
