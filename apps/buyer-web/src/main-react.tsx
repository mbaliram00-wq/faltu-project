import { createRoot } from 'react-dom/client';
import { App } from './App';

import '@faltu/web-tokens/tokens.css';
import '@faltu/web-tokens/components.css';
import './style.css';

createRoot(document.getElementById('app')!).render(<App />);
