// Runs the project's own kit scripts, as lazybicep does: powershell -NoProfile -ExecutionPolicy Bypass -File.
// No vscode import: the caller gives the shell.
import { spawn } from 'node:child_process';

export interface KitRun {
  code: number;
  stdout: string;
  stderr: string;
}

export function defaultShell(): string {
  return process.platform === 'win32' ? 'powershell' : 'pwsh';
}

export function kitArgs(script: string, args: string[]): string[] {
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, ...args];
}

// One offline run (no questions: standard input is closed at once). Never used for a start.
export function runKit(root: string, shell: string, script: string, args: string[], timeoutMs = 300_000): Promise<KitRun> {
  return new Promise((resolve, reject) => {
    const child = spawn(shell, kitArgs(script, args), { cwd: root, windowsHide: true });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.stderr.on('data', (b: Buffer) => err.push(b));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
    child.stdin.end();
  });
}
