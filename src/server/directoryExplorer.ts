import fs from 'fs';
import path from 'path';

export interface DirectoryInfo {
  currentPath: string;
  parentPath: string | null;
  directories: string[];
}

function isDriveRoot(resolvedPath: string): boolean {
  const parsed = path.parse(resolvedPath);
  return resolvedPath.toLowerCase() === parsed.root.toLowerCase();
}

export function listSubdirectories(targetPath?: string): DirectoryInfo {
  let resolvedPath = targetPath ? path.resolve(targetPath) : 'C:\\';

  try {
    if (!fs.existsSync(resolvedPath)) {
      const parsed = path.parse(resolvedPath);
      resolvedPath = fs.existsSync(parsed.root) ? parsed.root : 'C:\\';
    }

    const stat = fs.statSync(resolvedPath);
    if (!stat.isDirectory()) {
      resolvedPath = path.dirname(resolvedPath);
    }
  } catch {
    resolvedPath = 'C:\\';
  }

  const parentPath = isDriveRoot(resolvedPath) ? null : path.dirname(resolvedPath);
  const directories: string[] = [];

  try {
    const entries = fs.readdirSync(resolvedPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() || entry.isSymbolicLink()) {
        const name = entry.name;
        if (
          name.startsWith('$') ||
          name.startsWith('.') ||
          name === 'System Volume Information' ||
          name === 'Recovery'
        ) {
          continue;
        }
        directories.push(path.join(resolvedPath, name));
      }
    }
  } catch (e) {
    console.warn(`Could not read directory ${resolvedPath}:`, e);
  }

  directories.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

  return {
    currentPath: resolvedPath,
    parentPath,
    directories,
  };
}
