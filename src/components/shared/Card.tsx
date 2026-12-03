import type { CSSProperties, ReactNode } from 'react';
import { Radius, type Theme } from '../../theme';

export function Card({
  theme,
  children,
  style,
}: {
  theme: Theme;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        backgroundColor: theme.surface,
        borderRadius: Radius.card,
        border: `1px solid ${theme.border}`,
        padding: 16,
        boxShadow: `0 1px 4px ${theme.cardShadow}`,
        transition: 'background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease',
        ...style,
      }}
    >
      {children}
    </div>
  );
}
