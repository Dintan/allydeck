import { useEffect, useRef } from 'react';
import { soundEngine } from '../services/sound/soundEngine';
import { isAppInputActive } from './inputGate';

export interface GamepadNavCallbacks {
  onNavigateLeft: () => void;
  onNavigateRight: () => void;
  onNavigateUp: () => void;
  onNavigateDown: () => void;
  onButtonA: () => void;      // Confirm / Launch / Select
  onButtonB: () => void;      // Back / Cancel / Close
  onButtonX: () => void;      // Details / Edit Artwork
  onButtonY: () => void;      // Favorite / Like Toggle
  onLB: () => void;           // Prev Category Tab
  onRB: () => void;           // Next Category Tab
  onLT?: () => void;          // Fast Jump Left (5 cards)
  onRT?: () => void;          // Fast Jump Right (5 cards)
  onSelect?: () => void;      // Search / Virtual Keyboard (View / Select)
  onStart?: () => void;       // Settings Modal (Menu / Start)
  onQuickMenu: () => void;    // Quick Access Drawer (ROG / Guide / L3)
  onOpenSettings?: () => void; // AllyDeck config
  onToggleFullscreen?: () => void; // L3 + R3 Fullscreen Toggle
  onR3?: () => void;          // Right Stick Click (e.g. Sort Library)
}

export function useGamepadNav(callbacks: GamepadNavCallbacks, enabled: boolean = true) {
  const lastNavTime = useRef<number>(0);
  const prevButtonStates = useRef<boolean[]>([]);
  const callbacksRef = useRef(callbacks);
  const enabledRef = useRef(enabled);
  callbacksRef.current = callbacks;
  enabledRef.current = enabled;

  useEffect(() => {
    let animationFrameId: number;

    const pollGamepad = () => {
      const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = gamepads.find(g => g && g.connected);

      const now = Date.now();

      // Ignore sticks/buttons while alt-tabbed or when modal/drawer overlay is active
      if (!isAppInputActive() || !enabledRef.current) {
        if (gp) {
          // Require a fresh press after returning to AllyDeck main view
          prevButtonStates.current = gp.buttons.map(() => true);
        }
        lastNavTime.current = now;
        animationFrameId = requestAnimationFrame(pollGamepad);
        return;
      }

      if (gp) {
        // Standard W3C / XInput layout:
        // Buttons: 0=A, 1=B, 2=X, 3=Y, 4=LB, 5=RB, 6=LT, 7=RT, 8=Select/Back, 9=Start, 10=L3, 11=R3, 12=D-Up, 13=D-Down, 14=D-Left, 15=D-Right, 16=Guide/ROG
        const bA = Boolean(gp.buttons[0]?.pressed);
        const bB = Boolean(gp.buttons[1]?.pressed);
        const bX = Boolean(gp.buttons[2]?.pressed);
        const bY = Boolean(gp.buttons[3]?.pressed);
        const bLB = Boolean(gp.buttons[4]?.pressed);
        const bRB = Boolean(gp.buttons[5]?.pressed);
        const bLT = Boolean(gp.buttons[6]?.pressed || (gp.buttons[6]?.value ?? 0) > 0.5);
        const bRT = Boolean(gp.buttons[7]?.pressed || (gp.buttons[7]?.value ?? 0) > 0.5);
        const bSelect = Boolean(gp.buttons[8]?.pressed);
        const bStart = Boolean(gp.buttons[9]?.pressed);
        const bL3 = Boolean(gp.buttons[10]?.pressed);
        const bR3 = Boolean(gp.buttons[11]?.pressed);
        const bGuide = Boolean(gp.buttons[16]?.pressed);

        const axisX = gp.axes[0] ?? 0;
        const axisY = gp.axes[1] ?? 0;
        const horizDominant = Math.abs(axisX) >= Math.abs(axisY);

        const dUp = Boolean(gp.buttons[12]?.pressed || (!horizDominant && axisY < -0.55));
        const dDown = Boolean(gp.buttons[13]?.pressed || (!horizDominant && axisY > 0.55));
        const dLeft = Boolean(gp.buttons[14]?.pressed || (horizDominant && axisX < -0.5));
        const dRight = Boolean(gp.buttons[15]?.pressed || (horizDominant && axisX > 0.5));

        // Directional Navigation with repeat threshold
        if (now - lastNavTime.current > 175) {
          if (dLeft) {
            soundEngine.playNavMove();
            callbacksRef.current.onNavigateLeft();
            lastNavTime.current = now;
          } else if (dRight) {
            soundEngine.playNavMove();
            callbacksRef.current.onNavigateRight();
            lastNavTime.current = now;
          } else if (dUp) {
            soundEngine.playNavMove();
            callbacksRef.current.onNavigateUp();
            lastNavTime.current = now;
          } else if (dDown) {
            soundEngine.playNavMove();
            callbacksRef.current.onNavigateDown();
            lastNavTime.current = now;
          }
        }

        // Action Buttons (Trigger on Press Down only)
        const prev = prevButtonStates.current;

        if (bA && !prev[0]) {
          soundEngine.playSelect();
          callbacksRef.current.onButtonA();
        }
        if (bB && !prev[1]) {
          soundEngine.playBack();
          callbacksRef.current.onButtonB();
        }
        if (bX && !prev[2]) {
          soundEngine.playSelect();
          callbacksRef.current.onButtonX();
        }
        if (bY && !prev[3]) {
          soundEngine.playSelect();
          callbacksRef.current.onButtonY();
        }
        if (bLB && !prev[4]) {
          soundEngine.playNavMove();
          callbacksRef.current.onLB();
        }
        if (bRB && !prev[5]) {
          soundEngine.playNavMove();
          callbacksRef.current.onRB();
        }
        if (bLT && !prev[6]) {
          soundEngine.playNavMove();
          callbacksRef.current.onLT?.();
        }
        if (bRT && !prev[7]) {
          soundEngine.playNavMove();
          callbacksRef.current.onRT?.();
        }

        // L3 + R3 combo for Fullscreen Exclusive toggle
        if (bL3 && bR3 && (!prev[10] || !prev[11])) {
          soundEngine.playSelect();
          callbacksRef.current.onToggleFullscreen?.();
        } else if (bR3 && !bL3 && !prev[11]) {
          // Single R3 click (Sort library cycle)
          soundEngine.playNavMove();
          callbacksRef.current.onR3?.();
        }

        if (bGuide && !prev[16]) {
          soundEngine.playDrawer();
          callbacksRef.current.onQuickMenu();
        }

        // View / Select (Top Left Button) → AllyDeck Settings
        if (bSelect && !prev[8]) {
          soundEngine.playDrawer();
          if (callbacksRef.current.onOpenSettings) {
            callbacksRef.current.onOpenSettings();
          } else if (callbacksRef.current.onStart) {
            callbacksRef.current.onStart();
          } else {
            callbacksRef.current.onQuickMenu();
          }
        }

        // Menu / Start (Top Right Button) → Performance & Hardware Drawer
        if (bStart && !prev[9]) {
          soundEngine.playDrawer();
          callbacksRef.current.onQuickMenu();
        }

        // Update previous state cache using computed states so triggers never re-fire while held
        const nextStates = gp.buttons.map(b => Boolean(b?.pressed));
        nextStates[6] = bLT;
        nextStates[7] = bRT;
        prevButtonStates.current = nextStates;
      }

      animationFrameId = requestAnimationFrame(pollGamepad);
    };

    animationFrameId = requestAnimationFrame(pollGamepad);

    // Keyboard Fallback for Desktop Navigation & Testing
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!enabledRef.current) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const activeEl = document.activeElement as HTMLElement | null;
      const tag = activeEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || activeEl?.isContentEditable) {
        if (e.key === 'Escape') {
          activeEl?.blur();
          callbacksRef.current.onButtonB();
        }
        return;
      }

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          soundEngine.playNavMove();
          callbacksRef.current.onNavigateLeft();
          break;
        case 'ArrowRight':
          e.preventDefault();
          soundEngine.playNavMove();
          callbacksRef.current.onNavigateRight();
          break;
        case 'ArrowUp':
          e.preventDefault();
          soundEngine.playNavMove();
          callbacksRef.current.onNavigateUp();
          break;
        case 'ArrowDown':
          e.preventDefault();
          soundEngine.playNavMove();
          callbacksRef.current.onNavigateDown();
          break;
        case 'Enter':
        case ' ':
          if (tag !== 'BUTTON') {
            e.preventDefault();
            soundEngine.playSelect();
            callbacksRef.current.onButtonA();
          }
          break;
        case 'Escape':
        case 'Backspace':
          soundEngine.playBack();
          callbacksRef.current.onButtonB();
          break;
        case 'x':
        case 'X':
          soundEngine.playSelect();
          callbacksRef.current.onButtonX();
          break;
        case 'y':
        case 'Y':
          soundEngine.playSelect();
          callbacksRef.current.onButtonY();
          break;
        case 'q':
        case 'PageUp':
          soundEngine.playNavMove();
          callbacksRef.current.onLB();
          break;
        case 'e':
        case 'PageDown':
          soundEngine.playNavMove();
          callbacksRef.current.onRB();
          break;
        case 'm':
        case 'Tab':
          e.preventDefault();
          soundEngine.playDrawer();
          callbacksRef.current.onQuickMenu();
          break;
        case ',':
        case 's':
        case 'S':
          e.preventDefault();
          soundEngine.playDrawer();
          callbacksRef.current.onOpenSettings?.();
          break;
        case 'r':
        case 'R':
          callbacksRef.current.onR3?.();
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);
}
