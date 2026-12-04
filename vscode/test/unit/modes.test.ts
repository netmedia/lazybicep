import { describe, expect, it } from 'vitest';
import { modeArgs } from '../../src/modes';

describe('the switches of a run', () => {
  it('Start (each change asked) is -Interactive: every question and change asked even with complete answers', () => {
    expect(modeArgs('Start', 'test')).toEqual(['-Ui', '-Start', '-Interactive', '-Environment', 'test']);
  });

  it("Start with the deployment tokens set again (lazybicep's t): the same Start, -RefreshToken after", () => {
    expect(modeArgs('Start', 'test', ['-RefreshToken'])).toEqual(['-Ui', '-Start', '-Interactive', '-Environment', 'test', '-RefreshToken']);
  });

  it('the other modes as the setup has them, the environment and the extras after', () => {
    expect(modeArgs('DryRun', 'test')).toEqual(['-Ui', '-DryRun', '-Environment', 'test']);
    expect(modeArgs('Remove', 'prod')).toEqual(['-Ui', '-Remove', '-Environment', 'prod']);
    expect(modeArgs('RemoveResource', undefined, ['-Key', 'bus'])).toEqual(['-Ui', '-RemoveResource', '-Key', 'bus']);
    expect(modeArgs('Init', undefined, ['-ImportBicep', 'C:\\p\\main.bicep'])).toEqual(['-Ui', '-Init', '-ImportBicep', 'C:\\p\\main.bicep']);
  });

  it('deploy groups: the group modes with the group, a deploy of one group with -Group after the environment', () => {
    expect(modeArgs('EditGroup', undefined, ['-Group', 'backend'])).toEqual(['-Ui', '-EditGroup', '-Group', 'backend']);
    expect(modeArgs('MoveApp', undefined, ['-Key', 'web', '-Group', 'clientapps'])).toEqual(['-Ui', '-MoveApp', '-Key', 'web', '-Group', 'clientapps']);
    expect(modeArgs('RemoveGroup', undefined, ['-Group', 'clientapps'])).toEqual(['-Ui', '-RemoveGroup', '-Group', 'clientapps']);
    expect(modeArgs('NewGroup', undefined)).toEqual(['-Ui', '-NewGroup']);
    expect(modeArgs('Deploy', 'test', ['-Group', 'backend'])).toEqual(['-Ui', '-Deploy', '-Environment', 'test', '-Group', 'backend']);
  });

  it("never a prepared start from here (-Confirm, -PlanHash, -SummaryOnly belong to the plan page)", () => {
    for (const m of ['DryRun', 'Check', 'Start', 'Remove', 'AddResource', 'RemoveResource', 'Init', 'Deploy', 'NewGroup', 'EditGroup', 'MoveApp', 'RemoveGroup'] as const) {
      const a = modeArgs(m, 'test');
      expect(a).not.toContain('-Confirm');
      expect(a).not.toContain('-PlanHash');
      expect(a).not.toContain('-SummaryOnly');
    }
  });
});
