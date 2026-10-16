import { Game } from '../types';

export interface StorageBadgeInfo {
  label: string;
  shortLabel: string;
  isSd: boolean;
  letter: string;
}

/**
 * Derives storage medium telemetry (Internal NVMe SSD vs MicroSD / External)
 * from the game's installation path or executable path.
 */
export function getStorageBadge(game: Game | null | undefined): StorageBadgeInfo | null {
  if (!game) return null;

  const rawPath = game.installDir || game.executablePath || game.romPath || '';
  if (!rawPath) return null;

  const match = rawPath.match(/^([a-zA-Z]):/);
  if (!match) return null;

  const letter = match[1].toUpperCase();
  const isC = letter === 'C';

  return {
    label: isC ? 'NVMe C:' : `MicroSD ${letter}:`,
    shortLabel: `${letter}:`,
    isSd: !isC,
    letter,
  };
}
