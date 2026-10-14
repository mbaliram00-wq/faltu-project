import React from 'react';
import { Ionicons } from '@expo/vector-icons';

type GlyphProps = { name: string; size?: number; color?: string; style?: unknown };

/**
 * @expo/vector-icons types its font sets via createIconSet.d.ts as
 * `new (props) => React.Component<...>`, which @types/react 18.3 rejects as a
 * JSX component ("Property 'refs' is missing"). The shim previously hid this
 * by shadowing the whole module. Cast once here instead; props are narrowed
 * to exactly what this app uses.
 */
export const Icon = Ionicons as unknown as React.FC<GlyphProps>;
