import { spawn } from 'child_process';

export function openFolderDialogAsync(): Promise<string | null> {
  return new Promise((resolve) => {
    // TopMost native Windows folder browser dialog that brings itself to the front
    const script = `
Add-Type -AssemblyName System.Windows.Forms
$form = New-Object System.Windows.Forms.Form
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.WindowState = [System.Windows.Forms.FormWindowState]::Minimized

$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = "Select a Game or ROM Folder to Scan"
$dialog.ShowNewFolderButton = $true

$res = $dialog.ShowDialog($form)
$form.Dispose()

if ($res -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::Out.WriteLine($dialog.SelectedPath)
} else {
    [Console]::Out.WriteLine("")
}
`;

    const ps = spawn('powershell', ['-Sta', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });

    let output = '';
    const timer = setTimeout(() => {
      try {
        ps.kill();
      } catch {}
      resolve(null);
    }, 120000); // 2 minutes for user to select folder

    ps.stdout?.on('data', (chunk) => {
      output += chunk.toString('utf-8');
    });

    ps.on('close', () => {
      clearTimeout(timer);
      const selected = output.trim();
      resolve(selected || null);
    });

    ps.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
  });
}

export function openFileDialogAsync(title = "Select Game Executable"): Promise<string | null> {
  return new Promise((resolve) => {
    const script = `
Add-Type -AssemblyName System.Windows.Forms
$form = New-Object System.Windows.Forms.Form
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.WindowState = [System.Windows.Forms.FormWindowState]::Minimized

$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Title = "${title}"
$dialog.Filter = "Game Executables (*.exe;*.lnk;*.bat;*.cmd;*.iso)|*.exe;*.lnk;*.bat;*.cmd;*.iso|All Files (*.*)|*.*"
$dialog.CheckFileExists = $true

$res = $dialog.ShowDialog($form)
$form.Dispose()

if ($res -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::Out.WriteLine($dialog.FileName)
} else {
    [Console]::Out.WriteLine("")
}
`;

    const ps = spawn('powershell', ['-Sta', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });

    let output = '';
    const timer = setTimeout(() => {
      try {
        ps.kill();
      } catch {}
      resolve(null);
    }, 120000);

    ps.stdout?.on('data', (chunk) => {
      output += chunk.toString('utf-8');
    });

    ps.on('close', () => {
      clearTimeout(timer);
      const selected = output.trim();
      resolve(selected || null);
    });

    ps.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
  });
}
