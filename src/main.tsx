import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { prepareDesktopDatabase } from './store';

const root=ReactDOM.createRoot(document.getElementById('root')!);
void prepareDesktopDatabase().then(()=>root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)).catch(err=>root.render(<main className="p-8"><h1>No se pudo abrir la base administrativa</h1><p>{String(err instanceof Error ? err.message : err)}</p><p>No se han reemplazado los datos anteriores. Conserva la carpeta de datos y consulta la guía de recuperación.</p></main>));
