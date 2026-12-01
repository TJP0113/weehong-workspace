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
  if (!ac.configured) return <Banner tone="blue" title="AutoCount 还没连接">机械和顾客资料要从 AutoCount 同步。请按部署说明设定 AutoCount 连接。</Banner>;
  if (ac.lastError && (!ac.lastSuccess || ac.lastRun! > ac.lastSuccess)) return <Banner tone="amber" title="AutoCount 同步失败">最后成功同步是 {ac.lastSuccess ? fmtTime(ac.lastSuccess) : '从未'}，机械资料可能不是最新。装有 AutoCount 的电脑可能关机了。（{ac.lastError}）</Banner>;
  return null;
}

