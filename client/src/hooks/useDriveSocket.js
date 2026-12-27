import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';

export function useDriveSocket({ driveId, displayKey = '', handlers = {} }) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const socket = io();
    socket.emit('joinDrive', displayKey ? { driveId, displayKey } : driveId);

    const events = [
      'authError',
      'queueUpdated',
      'studentAdded',
      'studentUpdated',
      'studentRemoved',
      'queueReset',
      'companyUpdated',
      'playChime'
    ];

    const listeners = events.map((eventName) => {
      const fn = (payload) => {
        const h = handlersRef.current[eventName];
        if (h) h(payload);
      };
      socket.on(eventName, fn);
      return [eventName, fn];
    });

    return () => {
      listeners.forEach(([eventName, fn]) => socket.off(eventName, fn));
      socket.disconnect();
    };
  }, [driveId, displayKey]);
}