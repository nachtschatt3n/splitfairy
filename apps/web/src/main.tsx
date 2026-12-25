// Before everything else, so that an error while the rest is loading is seen too.
import {refusals} from './crash-watch.js';
import React from 'react';
import {createRoot} from 'react-dom/client';
import {App} from './ui.js';
import {ApiError} from './api.js';
import {ErrorBoundary,FeedbackHost} from './recovery.js';
import {LocalError} from './i18n/errors.js';
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/600.css';
import '@fontsource/dm-sans/700.css';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import '@fontsource/outfit/700.css';
import './style.css';
refusals(error=>error instanceof ApiError||error instanceof LocalError);
// Beside the app, not in it: the form also opens above the crash screen, and a fault in it takes nothing else away.
createRoot(document.getElementById('root')!).render(<React.StrictMode><ErrorBoundary><App/></ErrorBoundary><FeedbackHost/></React.StrictMode>);
