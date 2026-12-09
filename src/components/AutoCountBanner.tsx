/* AutoCount connection status (machines and customers come from AutoCount). */
import { DEMO } from '../lib/firebase';
import { useDoc } from '../lib/store';
import { fmtTime } from '../lib/utils';
import { Banner } from './ui';

export function useAutoCountStatus() {
  const s = useDoc<{ autocount?: { configured?: boolean; lastRun?: string; lastSuccess?: string; lastError?: string; counts?: Record<string, number> } }>('settings/integrations');
  return s?.autocount;
}

export function AutoCountBanner() {
  const ac = useAutoCountStatus();
  if (!ac || DEMO) return null;
  // 没有订阅 AOTG：用「从 Excel 导入」更新机械和顾客，不用提示
  if (!ac.configured) return null;
  if (ac.lastError && (!ac.lastSuccess || ac.lastRun! > ac.lastSuccess)) return <Banner tone="amber" title="AutoCount 同步失败">最后成功同步是 {ac.lastSuccess ? fmtTime(ac.lastSuccess) : '从未'}，机械资料可能不是最新。装有 AutoCount 的电脑可能关机了。（{ac.lastError}）</Banner>;
  return null;
}

