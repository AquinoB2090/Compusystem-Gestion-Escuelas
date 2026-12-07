'use client';

import { useEffect, useState } from 'react';

type Alarm = { id: number; text: string; kind: 'success' | 'error' };

export default function ActionAlarm() {
  const [alarms, setAlarms] = useState<Alarm[]>([]);
  useEffect(() => {
    let id = 0;
    const announce = (element: Element) => {
      const text = element.textContent?.trim();
      if (!text) return;
      const alarm = { id: ++id, text, kind: element.getAttribute('role') === 'alert' ? 'error' as const : 'success' as const };
      setAlarms((current) => [...current.slice(-2), alarm]);
      window.setTimeout(() => setAlarms((current) => current.filter((item) => item.id !== alarm.id)), 5500);
    };
    const observer = new MutationObserver((changes) => {
      for (const change of changes) {
        if (change.type === 'childList') change.addedNodes.forEach((node) => {
          if (node instanceof Element) {
            if (node.matches('[role="status"], [role="alert"]')) announce(node);
            node.querySelectorAll('[role="status"], [role="alert"]').forEach(announce);
          }
        });
        if (change.type === 'attributes' && change.target instanceof Element && change.target.matches('[role="status"], [role="alert"]')) announce(change.target);
        if (change.type === 'characterData' && change.target.parentElement?.closest('[role="status"], [role="alert"]')) announce(change.target.parentElement.closest('[role="status"], [role="alert"]')!);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['role'] });
    return () => observer.disconnect();
  }, []);
  return <div className="installation-alarm-stack" aria-live="polite" aria-label="Avisos de acciones">{alarms.map((alarm) => <div className={`installation-alarm installation-alarm-${alarm.kind}`} key={alarm.id}><span aria-hidden="true">{alarm.kind === 'error' ? '!' : '✓'}</span><p>{alarm.text}</p><button type="button" onClick={() => setAlarms((current) => current.filter((item) => item.id !== alarm.id))} aria-label="Cerrar aviso">×</button></div>)}</div>;
}
