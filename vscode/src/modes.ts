// The interactive runs' modes and the setup's switches for each (azure-setup.ps1 -Ui). No vscode import.

export type Mode =
  | 'DryRun'
  | 'Check'
  | 'Start'
  | 'Remove'
  | 'AddResource'
  | 'RemoveResource'
  | 'Init'
  | 'Deploy'
  | 'NewGroup'
  | 'EditGroup'
  | 'MoveApp'
  | 'RemoveGroup';

export const LABELS: Record<Mode, string> = {
  DryRun: 'Dry run',
  Check: 'Check',
  Start: 'Start (each change asked)',
  Remove: 'Remove all',
  AddResource: 'Add resource',
  RemoveResource: 'Remove resource',
  Init: 'New project',
  Deploy: 'Deploy',
  NewGroup: 'New deploy group',
  EditGroup: 'Edit deploy group',
  MoveApp: 'Move an app',
  RemoveGroup: 'Remove deploy group',
};

// The setup's switches of a mode. Start: -Interactive, so every question and every change is asked even when the
// saved answers are complete (without it they would be one plan and one confirmation: that is Show plan's start).
export function modeArgs(mode: Mode, env: string | undefined, extra: string[] = []): string[] {
  return ['-Ui', `-${mode}`, ...(mode === 'Start' ? ['-Interactive'] : []), ...(env ? ['-Environment', env] : []), ...extra];
}
