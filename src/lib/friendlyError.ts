/* 把系统或数据库的错误换成员工看得懂的一句话：发生了什么、可以怎么做 */
export function friendlyError(e: any): string {
  const code = String(e?.code || '').replace(/^firestore\//, '').replace(/^storage\//, '');
  const msg = String(e?.message || e || '');
  if (!navigator.onLine) return '现在没有网络，这个操作没有完成。连上网后再试一次。';
  switch (code) {
    case 'permission-denied': case 'unauthorized': return '你的角色不能做这个操作。需要的话请管理员帮忙。';
    case 'unauthenticated': return '登录已过期，请重新登录后再试。';
    case 'not-found': case 'object-not-found': return '这笔资料已经不在了，可能被别人删除。请重新整理页面。';
    case 'unavailable': case 'deadline-exceeded': case 'retry-limit-exceeded': return '连不上服务器，这个操作没有完成。请检查网络后再试。';
    case 'resource-exhausted': case 'quota-exceeded': return '系统今天的用量已满，这个操作没有完成。请告诉管理员。';
    case 'failed-precondition': return '数据库设定还没完成，这个操作没有完成。请告诉管理员。';
    case 'already-exists': return '这笔资料已经存在，不能重复建立。';
    case 'canceled': case 'cancelled': return '操作已取消。';
  }
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return '连不上服务器，这个操作没有完成。请检查网络后再试。';
  // 我们自己写的中文提示直接显示
  if (/[一-鿿]/.test(msg)) return msg;
  return `操作没有完成，请再试一次。一直失败请告诉管理员（${msg.slice(0, 80)}）`;
}
