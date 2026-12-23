import { Buffer } from 'buffer';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

const globalScope = globalThis as typeof globalThis & {
  Buffer?: typeof Buffer;
  global?: typeof globalThis;
  process?: { env: Record<string, string> };
};

if (!globalScope.Buffer) globalScope.Buffer = Buffer;
if (!globalScope.global) globalScope.global = globalThis;
if (!globalScope.process) globalScope.process = { env: {} };

ReactDOM.createRoot(document.getElementById('root')!).render(<App />);
