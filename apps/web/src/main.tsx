import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { APP, applyAppHead } from './app/appHead';
import './styles.css';

// Before anything renders, so even the sign-in page installs as the right app.
applyAppHead(APP);

const root = document.getElementById('root');
if (!root) throw new Error('The page has no #root element');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
