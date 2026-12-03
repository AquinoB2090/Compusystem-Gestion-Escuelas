'use client';

import { useCallback, useState } from 'react';
import { toast } from '../ui/Toaster';

/**
 * Mantiene el estado de avisos en pantalla y, además, dispara una notificación
 * flotante (toast) por cada acción. Los callbacks son estables para poder usarlos
 * dentro de los `useCallback` que cargan datos sin provocar renders en cadena.
 */
export function useLibraryFeedback() {
  const [error, setErrorState] = useState('');
  const [notice, setNoticeState] = useState('');

  const setError = useCallback((message: string) => {
    setErrorState(message);
    if (message) toast.error(message);
  }, []);

  const setNotice = useCallback((message: string) => {
    setNoticeState(message);
    if (message) toast.success(message);
  }, []);

  return { error, notice, setError, setNotice };
}
