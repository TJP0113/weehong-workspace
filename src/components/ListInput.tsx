/* 用逗号输入一串选项。输入框保留打的原文，另外把拆好的清单交出去：
   不能用 value={list.join('，')}，那样刚打的逗号后面还没有字，就会被当成空项丢掉，逗号永远打不进去。 */
import { useEffect, useState, type InputHTMLAttributes } from 'react';

export const parseList = (s: string) => s.split(/[,，、]/).map((x) => x.trim()).filter(Boolean);

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string[]; onChange: (list: string[]) => void };

export function ListInput({ value, onChange, ...rest }: Props) {
  const [text, setText] = useState(value.join('，'));
  // 外面换了资料（例如改编辑另一个选项组）才更新输入框；自己打字造成的变化不动它
  useEffect(() => {
    if (parseList(text).join('\n') !== value.join('\n')) setText(value.join('，'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return <input {...rest} value={text} onChange={(e) => { setText(e.target.value); onChange(parseList(e.target.value)); }} />;
}
