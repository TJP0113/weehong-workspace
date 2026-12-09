/* 断网时一直显示在顶部：让员工知道现在能做什么、不能做什么，网络恢复时提示一次 */
import { useEffect, useState } from 'react';
import { DEMO } from '../lib/firebase';
import { Icon } from './Icon';
import { useUi } from './ui';

export function OfflineBar() {
  const [off, setOff] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);
  const { toast } = useUi();
  useEffect(() => {
    const down = () => setOff(true);
    const up = () => { setOff(false); toast('网络已恢复，刚才的改动会自动保存'); };
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => { window.removeEventListener('offline', down); window.removeEventListener('online', up); };
  }, [toast]);
  if (!off) return null;
  return (
    <div className="offbar" role="status" aria-live="polite">
      <span className="offbar-icon" aria-hidden="true"><Icon name="wifi" size={18} /></span>
      <div className="col" style={{ gap: 2, flex: 1, minWidth: 0 }}>
        <b>现在没有网络</b>
        <span className="small">{DEMO ? '示范模式不受影响。' : '可以继续查看和填写，连上网后会自动保存。上传照片和打印要等有网络。'}</span>
      </div>
    </div>
  );
}
