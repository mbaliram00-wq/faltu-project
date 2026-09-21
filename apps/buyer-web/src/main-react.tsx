import { createRoot } from 'react-dom/client';
import { App } from './App';

import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import './style.css';

createRoot(document.getElementById('app')!).render(<App />);
