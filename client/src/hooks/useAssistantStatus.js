import { useCallback, useEffect, useRef, useState } from 'react';
import { assistantApi } from '../services/index.js';

export function notifyAssistantChange(disabled = false) {
  window.dispatchEvent(new CustomEvent('assistant:change', { detail: { disabled } }));
}

export function useAssistantStatus(enabled = true) {
  const [state, setState] = useState({ data: null, loading: enabled, error: '' });
  const sequence = useRef(0);
  const reload = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const data = await assistantApi.status();
      if (sequence.current === current) setState({ data, loading: false, error: '' });
      return data;
    } catch (error) {
      if (sequence.current === current) setState((prev) => ({ ...prev, loading: false, error: error.message }));
      throw error;
    }
  }, []);
  useEffect(() => {
    if (!enabled) return undefined;
    reload().catch(() => {});
    const timer = setInterval(() => reload().catch(() => {}), 3000);
    const onChange = () => reload().catch(() => {});
    window.addEventListener('assistant:change', onChange);
    return () => { sequence.current += 1; clearInterval(timer); window.removeEventListener('assistant:change', onChange); };
  }, [enabled, reload]);
  return { ...state, reload };
}
