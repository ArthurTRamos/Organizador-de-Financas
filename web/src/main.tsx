/**
 * Propósito: Carrega fontes e estilos e monta a aplicação React.
 * Fluxo: Na entrada do frontend, conecta o contêiner HTML às rotas da aplicação.
 */

import '@fontsource/dm-sans/latin-400.css';
import '@fontsource/dm-sans/latin-500.css';
import '@fontsource/dm-sans/latin-700.css';
import '@fontsource/instrument-serif/latin-400.css';
import './styles.css';

import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.js';

createRoot(document.getElementById('root')!).render(<BrowserRouter><App /></BrowserRouter>);
